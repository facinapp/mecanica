/**
 * Rotas públicas — a agenda que o cliente vê, sem conta e sem login.
 *
 * GET  /api/public/servicos        serviços ativos do tenant
 * GET  /api/public/mecanicos       mecânicos ativos do tenant
 * GET  /api/public/disponibilidade?data=&servico_ids=&mecanico_id=
 *      Horários do dia segundo o expediente (seg–sáb 08:00–18:00,
 *      domingo fechado, intervalo 30 min, antecedência mínima 60 min)
 *      e os agendamentos do mecânico. mecanico_id=0 (ou ausente) =
 *      "Qualquer mecânico": o horário vale se ALGUM mecânico livre existir.
 * POST /api/public/agendamentos    cria cliente + veículo (placa) + OS
 *      com status `agendado`; nome + telefone (com DDD) + placa
 *      obrigatórios. Limite do núcleo (LIMITE_PUBLICO) por IP em cada oficina. A OS
 *      da agenda pública só entra na conta do grátis quando o dono a
 *      põe em andamento (ver lib/plano.ts): de fora, ninguém gasta a cota.
 *      Oficina que não existe responde 404 e nada é gravado.
 *
 * Preço nunca é inventado: vem do cadastro do serviço feito pelo dono.
 * Pix, WhatsApp e nome vêm das configurações de CADA oficina. As variáveis
 * do Worker (FACIN_PIX_*, FACIN_WHATSAPP, FACIN_SHOP_NAME) só valem para o
 * tenant piloto `default`: uma oficina sem Pix cadastrado não recebe o Pix
 * de outra.
 */
import { Hono } from "hono";
import { get, query } from "../db.ts";
import { type Busy } from "../scheduling.ts";
import { tenantId, DEFAULT_TENANT } from "../lib/tenancy.ts";
import { buildPixPayload } from "../core/pix.ts";
import { buildWhatsAppLink, confirmMessage } from "../lib/whatsapp.ts";
import { digitsOnly } from "../../shared/format.ts";
import { agora, hojeOficina, proximosDiasAbertos } from "../../shared/calendario.ts";
import { getSettings, resumoHorario, type Settings } from "../lib/settings.ts";
import { buildHorarios } from "../lib/availability.ts";
import { createOrder } from "../lib/create-order.ts";
import { lerPlano } from "../lib/plano.ts";
import { LIMITE_PUBLICO, ipDoPedido, mensagemBloqueio, tentar } from "../core/limite.ts";

type Env = {
  Bindings: {
    DB: D1Database;
    FACIN_TENANT_ID?: string;
    FACIN_SHOP_NAME?: string;
    FACIN_PIX_CHAVE?: string;
    FACIN_PIX_NOME?: string;
    FACIN_PIX_CIDADE?: string;
    FACIN_WHATSAPP?: string;
  };
};

function isPastDate(dateISO: string, now = agora()): boolean {
  return dateISO < hojeOficina(now);
}

async function tenantDoSlug(slug: string): Promise<string | null> {
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(slug)) return null;
  const row = await get<{ tenant_id: string }>("SELECT tenant_id FROM tenants WHERE slug = ?", [slug]);
  return row?.tenant_id ?? null;
}

/** A oficina existe (linha em `tenants`) ou é o piloto `default`. */
async function oficinaExiste(tenant: string): Promise<boolean> {
  if (tenant === DEFAULT_TENANT) return true;
  return !!(await get("SELECT tenant_id FROM tenants WHERE tenant_id = ?", [tenant]));
}

const NAO_ENCONTRADA = "Não encontramos essa oficina.";
const AGENDA_FECHADA = "A agenda online desta oficina não está aceitando pedidos agora. Fale com a oficina pelo WhatsApp ou telefone.";

/**
 * slug na query escolhe a oficina da página pública. Sem slug, vale o
 * tenant do pedido, que tem de existir: um `?tenant=` inventado responde
 * 404 antes de ler plano ou gravar qualquer linha.
 */
async function tenantPublico(c: { req: { query: (name: string) => string | undefined }; env?: Record<string, unknown>; get?: (key: string) => unknown }): Promise<{ tenant: string } | { error: string }> {
  const slug = c.req.query("slug") ?? "";
  if (slug) {
    const tenant = await tenantDoSlug(slug);
    if (!tenant) return { error: NAO_ENCONTRADA };
    return { tenant };
  }
  const tenant = tenantId(c as never);
  if (!(await oficinaExiste(tenant))) return { error: NAO_ENCONTRADA };
  return { tenant };
}

function whatsappLink(numero: string): string {
  const d = digitsOnly(numero);
  if (d.length < 10) return "";
  const comPais = d.startsWith("55") && d.length >= 12 ? d : `55${d}`;
  return `https://wa.me/${comPais}`;
}

async function fichaOficina(tenant: string, env?: Record<string, unknown>) {
  const settings = await getSettings(tenant);
  // Variáveis do Worker só completam o tenant piloto. Qualquer outra
  // oficina usa apenas o que cadastrou em Ajustes.
  const doPiloto = tenant === DEFAULT_TENANT;
  const nomeEnv = doPiloto ? (env?.FACIN_SHOP_NAME as string) || "" : "";
  if (doPiloto) {
    const waEnv = digitsOnly((env?.FACIN_WHATSAPP as string) || "");
    const pixEnv = (env?.FACIN_PIX_CHAVE as string) || "";
    if (!settings.nome && nomeEnv) settings.nome = nomeEnv;
    if (!settings.whatsapp && waEnv) settings.whatsapp = waEnv;
    if (!settings.pix_chave && pixEnv) {
      settings.pix_chave = pixEnv;
      settings.pix_nome = settings.pix_nome || (env?.FACIN_PIX_NOME as string) || "";
      settings.pix_cidade = settings.pix_cidade || (env?.FACIN_PIX_CIDADE as string) || "";
    }
  }
  const slugRow = await get<{ slug: string; nome: string }>("SELECT slug, nome FROM tenants WHERE tenant_id = ?", [tenant]);
  const servicos = await query(
    "SELECT id, name, description, duration, price, category FROM services WHERE tenant_id = ? AND active = 1 ORDER BY id ASC",
    [tenant],
  );
  const mecanicos = await query(
    "SELECT id, name, title FROM mechanics WHERE tenant_id = ? AND active = 1 ORDER BY id ASC",
    [tenant],
  );
  const whatsapp = digitsOnly(settings.whatsapp || settings.telefone);
  const plano = await lerPlano(tenant);
  return {
    encontrada: true,
    tenant,
    slug: slugRow?.slug ?? "",
    nome: settings.nome || slugRow?.nome || nomeEnv || "Oficina",
    endereco: settings.endereco,
    telefone: settings.telefone,
    whatsapp,
    whatsapp_link: whatsappLink(whatsapp),
    horarios: settings.horarios,
    horario_resumo: resumoHorario(settings),
    dias: proximosDiasAbertos(settings.horarios, 12),
    servicos,
    mecanicos,
    mostrar_marca: plano.mostrar_marca,
    marca_linha: plano.marca_linha,
    settings,
  };
}

function semSegredo(ficha: Awaited<ReturnType<typeof fichaOficina>>) {
  const { settings: _settings, tenant: _tenant, ...publico } = ficha;
  return publico;
}

export function registerPublicRoutes(app: Hono<Env>): void {
  app.get("/api/public/oficina", async (c) => {
    const alvo = await tenantPublico(c);
    if ("error" in alvo) return c.json({ encontrada: false, error: alvo.error }, 404);
    return c.json(semSegredo(await fichaOficina(alvo.tenant, c.env)));
  });

  app.get("/api/public/oficina/:slug", async (c) => {
    const tenant = await tenantDoSlug(c.req.param("slug"));
    if (!tenant) return c.json({ encontrada: false, error: "Não encontramos essa oficina." }, 404);
    return c.json(semSegredo(await fichaOficina(tenant, c.env)));
  });

  app.get("/api/public/servicos", async (c) => {
    const alvo = await tenantPublico(c);
    if ("error" in alvo) return c.json({ error: alvo.error }, 404);
    const rows = await query(
      "SELECT id, name, description, duration, price, category FROM services WHERE tenant_id = ? AND active = 1 ORDER BY id ASC",
      [alvo.tenant],
    );
    return c.json({ servicos: rows });
  });

  app.get("/api/public/mecanicos", async (c) => {
    const alvo = await tenantPublico(c);
    if ("error" in alvo) return c.json({ error: alvo.error }, 404);
    const rows = await query(
      "SELECT id, name, title FROM mechanics WHERE tenant_id = ? AND active = 1 ORDER BY id ASC",
      [alvo.tenant],
    );
    return c.json({ mecanicos: rows });
  });

  app.get("/api/public/disponibilidade", async (c) => {
    const alvo = await tenantPublico(c);
    if ("error" in alvo) return c.json({ error: alvo.error }, 404);
    const tenant = alvo.tenant;
    const date = c.req.query("data") ?? "";
    const servicoIds = (c.req.query("servico_ids") ?? "")
      .split(",")
      .map((s) => Number(s))
      .filter((n) => Number.isInteger(n) && n > 0);
    const mecanicoId = Number(c.req.query("mecanico_id") ?? "0") || 0;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isPastDate(date)) {
      return c.json({ error: "Escolha uma data válida, de hoje em diante." }, 400);
    }
    const settings = await getSettings(tenant);
    let duration = 60;
    if (servicoIds.length > 0) {
      const rows = await query<{ duration: number }>(
        `SELECT duration FROM services WHERE tenant_id = ? AND active = 1 AND id IN (${servicoIds.map(() => "?").join(",")})`,
        [tenant, ...servicoIds],
      );
      if (rows.length !== servicoIds.length) {
        return c.json({ error: "Um dos serviços escolhidos não existe." }, 400);
      }
      duration = rows.reduce((acc, r) => acc + Number(r.duration), 0);
    }

    const mechanics = await query<{ id: number; name: string }>(
      "SELECT id, name FROM mechanics WHERE tenant_id = ? AND active = 1 ORDER BY id ASC",
      [tenant],
    );
    const targets = mecanicoId ? mechanics.filter((m) => m.id === mecanicoId) : mechanics;
    if (targets.length === 0) {
      return c.json({ horarios: [], fechado: false, aviso: "Nenhum mecânico na equipe. A oficina precisa incluir alguém antes de abrir a agenda." });
    }

    const busy: Busy[][] = [];
    for (const m of targets) {
      // Rota pública: só o horário ocupado, nunca o nome de outro cliente.
      const rows = await query<{ start_time: string; end_time: string }>(
        `SELECT o.start_time, o.end_time
         FROM orders o
         WHERE o.tenant_id = ? AND o.mechanic_id = ? AND o.scheduled_date = ? AND o.status != 'cancelado'`,
        [tenant, m.id, date],
      );
      busy.push(rows.map((r): Busy => ({
        kind: "order",
        start_time: String(r.start_time).slice(0, 5),
        end_time: String(r.end_time).slice(0, 5),
        label: "outro agendamento",
      })));
    }

    const resultado = buildHorarios({ dateISO: date, durationMin: duration, settings, busy, now: agora() });
    return c.json(resultado);
  });

  app.post("/api/public/agendamentos", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Dados inválidos. Tente de novo." }, 400);
    }
    const slug = typeof body.slug === "string" ? body.slug : (c.req.query("slug") ?? "");
    let tenant: string;
    if (slug) {
      const achou = await tenantDoSlug(slug);
      if (!achou) return c.json({ error: NAO_ENCONTRADA }, 404);
      tenant = achou;
    } else {
      tenant = tenantId(c);
      if (!(await oficinaExiste(tenant))) return c.json({ error: NAO_ENCONTRADA }, 404);
    }
    // Limite por IP em cada oficina (core/limite.ts), contado só depois de
    // validar o pedido e conferir o horário (`antesDeGravar`): erro de
    // formulário ou horário ocupado não gastam a vez de quem divide o IP.
    // Sem teto global por oficina: ele deixaria qualquer um de fora travar
    // a agenda de uma oficina.
    const chaveLimite = `pub:${tenant}:${ipDoPedido(c)}`;
    const antesDeGravar = async () => {
      const espera = await tentar([[chaveLimite, LIMITE_PUBLICO]]);
      return espera > 0 ? { status: 429 as const, error: mensagemBloqueio(espera) } : null;
    };
    const result = await createOrder(tenant, {
      nome: String(body.nome ?? ""),
      telefone: String(body.telefone ?? ""),
      email: typeof body.email === "string" ? body.email : undefined,
      placa: String(body.placa ?? ""),
      marca: typeof body.marca === "string" ? body.marca : undefined,
      modelo: typeof body.modelo === "string" ? body.modelo : undefined,
      ano: typeof body.ano === "number" ? body.ano : undefined,
      servico_ids: Array.isArray(body.servico_ids) ? body.servico_ids : [],
      mecanico_id: typeof body.mecanico_id === "number" ? body.mecanico_id : null,
      data: String(body.data ?? ""),
      horario: String(body.horario ?? ""),
      notes: typeof body.notes === "string" ? body.notes : undefined,
    }, { publico: true, antesDeGravar });
    if (!result.ok) {
      // Oficina travada pelo plano: o cliente não precisa ler a regra do
      // plano da oficina, só saber que a agenda online está fechada.
      if (result.status === 403) return c.json({ error: AGENDA_FECHADA }, 403);
      // Conflito na agenda pública não diz quem está no horário (LGPD):
      // createOrder com `publico` troca o nome do cliente por "outro
      // agendamento", e aqui só volta o intervalo ocupado.
      const conflicts = (result.conflicts ?? []).map((b) => ({ start_time: b.start_time, end_time: b.end_time }));
      return c.json({ error: result.error, conflicts }, result.status);
    }
    const order = result.order as Record<string, unknown>;
    const services = await query<{ name: string }>(
      `SELECT s.name FROM order_services os JOIN services s ON s.id = os.service_id AND s.tenant_id = os.tenant_id
       WHERE os.tenant_id = ? AND os.order_id = ?`,
      [tenant, order.id],
    );
    const serviceName = services.map((s) => s.name).join(", ");

    const ficha = await fichaOficina(tenant, c.env);
    const cfg: Settings = ficha.settings;
    const pixChave = cfg.pix_chave || "";
    const pix = pixChave
      ? buildPixPayload({
          chave: pixChave,
          nome: cfg.pix_nome || ficha.nome,
          cidade: cfg.pix_cidade || undefined,
          valor: Number(order.total_price ?? 0),
          txid: String(order.identifier ?? "FACIN"),
        })
      : null;

    const wa = digitsOnly(cfg.whatsapp || cfg.telefone);
    const whatsapp = wa
      ? buildWhatsAppLink(
          wa,
          confirmMessage({
            clientName: String(body.nome ?? ""),
            serviceName,
            staffName: String(order.mechanic_name ?? "a oficina"),
            date: String(order.scheduled_date ?? ""),
            startTime: String(order.start_time ?? ""),
            plate: String(body.placa ?? "").toUpperCase(),
          }),
        )
      : "";

    return c.json({ order, pix, whatsapp, shop: ficha.nome }, 201);
  });
}
