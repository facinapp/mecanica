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
 *      obrigatórios.
 *
 * Preço nunca é inventado: vem do cadastro do serviço feito pelo dono.
 * Pix só aparece com `FACIN_PIX_CHAVE` configurada; WhatsApp só aparece
 * com `FACIN_WHATSAPP` (número da oficina) configurado.
 */
import { Hono } from "hono";
import { query } from "../db.ts";
import { addMinutes, findConflicts, toMinutes, type Busy } from "../scheduling.ts";
import { tenantId } from "../lib/tenancy.ts";
import { buildPixPayload } from "../lib/pix.ts";
import { buildWhatsAppLink, confirmMessage } from "../lib/whatsapp.ts";
import { digitsOnly } from "../../shared/format.ts";
import { defaultSettings, horarioDoDia } from "../lib/settings.ts";
import { createOrder } from "../lib/create-order.ts";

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

function shopName(c: { env?: Record<string, unknown> }): string {
  return (c.env?.FACIN_SHOP_NAME as string) || "Oficina";
}

function shopWhatsApp(c: { env?: Record<string, unknown> }): string {
  return digitsOnly((c.env?.FACIN_WHATSAPP as string) || "");
}

function isPastDate(dateISO: string): boolean {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return dateISO < today;
}

export function registerPublicRoutes(app: Hono<Env>): void {
  app.get("/api/public/servicos", async (c) => {
    const rows = await query(
      "SELECT id, name, description, duration, price, category FROM services WHERE tenant_id = ? AND active = 1 ORDER BY id ASC",
      [tenantId(c)],
    );
    return c.json({ servicos: rows });
  });

  app.get("/api/public/mecanicos", async (c) => {
    const rows = await query(
      "SELECT id, name, title FROM mechanics WHERE tenant_id = ? AND active = 1 ORDER BY id ASC",
      [tenantId(c)],
    );
    return c.json({ mecanicos: rows });
  });

  app.get("/api/public/disponibilidade", async (c) => {
    const tenant = tenantId(c);
    const date = c.req.query("data") ?? "";
    const servicoIds = (c.req.query("servico_ids") ?? "")
      .split(",")
      .map((s) => Number(s))
      .filter((n) => Number.isInteger(n) && n > 0);
    const mecanicoId = Number(c.req.query("mecanico_id") ?? "0") || 0;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isPastDate(date)) {
      return c.json({ error: "Escolha uma data válida, de hoje em diante." }, 400);
    }
    const settings = defaultSettings();
    const dia = horarioDoDia(settings, date);
    if (!dia.aberto) return c.json({ horarios: [], fechado: true });

    let duration = 60;
    if (servicoIds.length > 0) {
      const rows = await query<{ duration: number }>(
        `SELECT duration FROM services WHERE tenant_id = ? AND active = 1 AND id IN (${servicoIds.map(() => "?").join(",")})`,
        [tenant, ...servicoIds],
      );
      if (rows.length !== servicoIds.length) {
        return c.json({ error: "Um dos serviços escolhidos não existe." }, 400);
      }
      duration = rows.reduce((acc, r) => acc + r.duration, 0);
    }

    const mechanics = await query<{ id: number; name: string }>(
      "SELECT id, name FROM mechanics WHERE tenant_id = ? AND active = 1 ORDER BY id ASC",
      [tenant],
    );
    const targets = mecanicoId ? mechanics.filter((m) => m.id === mecanicoId) : mechanics;
    if (targets.length === 0) return c.json({ horarios: [] });

    const busyByMechanic = new Map<number, Busy[]>();
    for (const m of targets) {
      const rows = await query<{ start_time: string; end_time: string; client_name: string | null }>(
        `SELECT o.start_time, o.end_time, cl.name as client_name
         FROM orders o LEFT JOIN clients cl ON cl.id = o.client_id
         WHERE o.tenant_id = ? AND o.mechanic_id = ? AND o.scheduled_date = ? AND o.status != 'cancelado'`,
        [tenant, m.id, date],
      );
      busyByMechanic.set(
        m.id,
        rows.map((r): Busy => ({ kind: "order", start_time: r.start_time, end_time: r.end_time, label: r.client_name || "outro agendamento" })),
      );
    }

    const openMin = toMinutes(dia.inicio)!;
    const closeMin = toMinutes(dia.fim)!;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const minStartToday = date === today ? now.getHours() * 60 + now.getMinutes() + settings.antecedencia_minima_min : 0;

    const horarios: string[] = [];
    for (let start = openMin; start + duration <= closeMin; start += settings.intervalo_min) {
      if (start < minStartToday) continue;
      const hh = `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`;
      const end = addMinutes(hh, duration);
      const free = targets.some((m) => findConflicts(hh, end, busyByMechanic.get(m.id) ?? []).length === 0);
      if (free) horarios.push(hh);
    }
    return c.json({ horarios, fechado: false });
  });

  app.post("/api/public/agendamentos", async (c) => {
    const tenant = tenantId(c);
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Corpo inválido (JSON esperado)." }, 400);
    }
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
    });
    if (!result.ok) {
      return c.json({ error: result.error, conflicts: result.conflicts ?? [] }, result.status as 400 | 409);
    }
    const order = result.order as Record<string, unknown>;
    const services = await query<{ name: string }>(
      `SELECT s.name FROM order_services os JOIN services s ON s.id = os.service_id
       WHERE os.tenant_id = ? AND os.order_id = ?`,
      [tenant, order.id],
    );
    const serviceName = services.map((s) => s.name).join(", ");

    // Pix: só com chave configurada (Fase 1: ausente — nenhum código é gerado).
    const pixChave = (c.env?.FACIN_PIX_CHAVE as string) || "";
    const pix = pixChave
      ? buildPixPayload({
          chave: pixChave,
          nome: (c.env?.FACIN_PIX_NOME as string) || shopName(c),
          cidade: (c.env?.FACIN_PIX_CIDADE as string) || undefined,
          valor: Number(order.total_price ?? 0),
          txid: String(order.identifier ?? "FACIN"),
        })
      : null;

    // WhatsApp: link de confirmação para o número da oficina, só com ele configurado.
    const wa = shopWhatsApp(c);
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

    return c.json({ order, pix, whatsapp, shop: shopName(c) }, 201);
  });
}
