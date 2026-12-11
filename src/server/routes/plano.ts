/**
 * Plano, uso do mês e os recursos que o pago destrava.
 * Ativação é registro manual. Não cobra e não chama gateway.
 */
import { Hono } from "hono";
import { get, query, run } from "../db.ts";
import { tenantId } from "../lib/tenancy.ts";
import { hashSecret } from "../lib/owner-crypto.ts";
import { hojeOficina, mesOficina } from "../../shared/calendario.ts";
import { confirmacaoDonoMessage, lembreteDonoMessage, primeiroNome, waMeLink } from "../../shared/mensagens.ts";
import { PLANO_MECANICA, propostasDoPlano } from "../lib/plano-config.ts";
import { lerPlano, podeNovoAcesso, registrarPlanoManual, ordensDoPeriodo, type PlanoEstado } from "../lib/plano.ts";

function negado() {
  return {
    error: "Isso fica no plano pago. É proposta, ainda sem cobrança. Ordem, caixa e histórico seguem no grátis.",
  };
}

async function exigirPago(tenant: string): Promise<PlanoEstado | null> {
  const estado = await lerPlano(tenant);
  return estado.plano === "pago" ? estado : null;
}

function periodo(c: { req: { query: (name: string) => string | undefined } }, agora = new Date()) {
  const mes = mesOficina(agora);
  const de = c.req.query("de") || `${mes}-01`;
  const hoje = hojeOficina(agora);
  const ate = c.req.query("ate") || hoje;
  return { de, ate };
}

export function registerPlanoRoutes(app: Hono): void {
  app.get("/api/owner/plano", async (c) => {
    const estado = await lerPlano(tenantId(c));
    return c.json({
      ...estado,
      carencia_horas: PLANO_MECANICA.carenciaHoras,
      aviso_a_partir: Math.ceil(estado.teto * PLANO_MECANICA.avisoFracao),
      proposta: propostasDoPlano(),
      aviso_preco: "Valores em estudo. Registrar o plano só anota. Não há cobrança automática.",
    });
  });

  app.post("/api/owner/plano", async (c) => {
    const body = await c.req.json().catch(() => null) as { acao?: string } | null;
    const acao = body?.acao;
    const validas = ["pago", "equipe", "avulso", "anual", "extra", "gratis"] as const;
    if (!acao || !validas.includes(acao as typeof validas[number])) {
      return c.json({ error: "Escolha o que registrar: pago, equipe, avulso, anual, extra ou grátis." }, 400);
    }
    const estado = await registrarPlanoManual(tenantId(c), acao as typeof validas[number]);
    return c.json({ ok: true, ...estado, proposta: propostasDoPlano(), aviso_preco: "Registro manual. Sem cobrança automática." });
  });

  app.get("/api/owner/relatorios", async (c) => {
    const tenant = tenantId(c);
    if (!(await exigirPago(tenant))) return c.json(negado(), 403);
    const { de, ate } = periodo(c);
    const porMecanico = await query(
      `SELECT COALESCE(m.name, 'Sem mecânico') as mecanico,
              COUNT(*) as ordens,
              SUM(o.total_price) as receita,
              SUM(o.comissao_valor) as comissao
       FROM orders o
       LEFT JOIN mechanics m ON m.id = o.mechanic_id AND m.tenant_id = o.tenant_id
       WHERE o.tenant_id = ? AND o.status = 'entregue' AND o.scheduled_date >= ? AND o.scheduled_date <= ?
       GROUP BY o.mechanic_id
       ORDER BY receita DESC`,
      [tenant, de, ate],
    );
    const porServico = await query(
      `SELECT s.name as servico,
              COUNT(DISTINCT o.id) as ordens,
              SUM(os.price) as receita,
              AVG(os.duration) as minutos_medios
       FROM orders o
       JOIN order_services os ON os.order_id = o.id AND os.tenant_id = o.tenant_id
       JOIN services s ON s.id = os.service_id AND s.tenant_id = o.tenant_id
       WHERE o.tenant_id = ? AND o.status = 'entregue' AND o.scheduled_date >= ? AND o.scheduled_date <= ?
       GROUP BY s.id
       ORDER BY receita DESC`,
      [tenant, de, ate],
    );
    const lancamentos = await ordensDoPeriodo(tenant, de, ate);
    const receita = lancamentos.reduce((acc, o) => acc + Number(o.total_price ?? 0), 0);
    return c.json({ de, ate, receita, por_mecanico: porMecanico, por_servico: porServico, lancamentos });
  });

  app.get("/api/owner/relatorios.csv", async (c) => {
    const tenant = tenantId(c);
    if (!(await exigirPago(tenant))) return c.json(negado(), 403);
    const { de, ate } = periodo(c);
    const linhas = await ordensDoPeriodo(tenant, de, ate);
    const cabeca = "codigo,data,cliente,placa,mecanico,forma,valor,comissao";
    const corpo = linhas.map((o) => [
      o.identifier, o.scheduled_date, o.client_name, o.plate, o.mechanic_name,
      o.forma_pagamento, o.total_price, o.comissao_valor,
    ].map((v) => `"${String(v ?? "").replace(/"/g, "''")}"`).join(","));
    return new Response([cabeca, ...corpo].join("\n"), {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="caixa-${de}-a-${ate}.csv"`,
      },
    });
  });

  app.get("/api/owner/recados", async (c) => {
    const tenant = tenantId(c);
    if (!(await exigirPago(tenant))) return c.json(negado(), 403);
    const oficina = await get<{ nome: string }>("SELECT nome FROM tenants WHERE tenant_id = ?", [tenant]);
    const shop = oficina?.nome || "a oficina";
    const hoje = hojeOficina();
    const rows = await query<{
      id: number; status: string; scheduled_date: string; start_time: string;
      client_name: string; phone: string; plate: string; mechanic_name: string | null; service_names: string | null;
    }>(
      `SELECT o.id, o.status, o.scheduled_date, o.start_time,
              c.name as client_name, c.phone, v.plate, m.name as mechanic_name,
              (SELECT GROUP_CONCAT(s.name, ', ') FROM order_services os JOIN services s ON s.id = os.service_id WHERE os.order_id = o.id AND os.tenant_id = o.tenant_id) as service_names
       FROM orders o
       LEFT JOIN clients c ON c.id = o.client_id AND c.tenant_id = o.tenant_id
       LEFT JOIN vehicles v ON v.id = o.vehicle_id AND v.tenant_id = o.tenant_id
       LEFT JOIN mechanics m ON m.id = o.mechanic_id AND m.tenant_id = o.tenant_id
       WHERE o.tenant_id = ? AND o.status IN ('agendado', 'pronto')
       ORDER BY o.scheduled_date, o.start_time`,
      [tenant],
    );
    const recados = rows.flatMap((o) => {
      const base = {
        shopName: shop,
        clientName: o.client_name || "cliente",
        serviceName: o.service_names || "serviço",
        staffName: o.mechanic_name || "a equipe",
        date: o.scheduled_date,
        startTime: o.start_time,
        plate: o.plate || "",
      };
      const itens: { tipo: string; titulo: string; texto: string; whatsapp: string; cliente: string; placa: string }[] = [];
      if (o.status === "agendado" && o.scheduled_date >= hoje) {
        const confirma = confirmacaoDonoMessage(base);
        const lembra = lembreteDonoMessage(base);
        itens.push({
          tipo: "confirmacao", titulo: "Confirmar horário", texto: confirma,
          whatsapp: waMeLink(o.phone || "", confirma), cliente: base.clientName, placa: base.plate,
        });
        itens.push({
          tipo: "lembrete", titulo: "Lembrete do dia", texto: lembra,
          whatsapp: waMeLink(o.phone || "", lembra), cliente: base.clientName, placa: base.plate,
        });
      }
      if (o.status === "pronto") {
        const texto = `Olá, ${primeiroNome(base.clientName)}! O ${base.plate || "carro"} está pronto na ${shop}. Pode vir buscar.`;
        itens.push({
          tipo: "pronto", titulo: "Carro pronto", texto,
          whatsapp: waMeLink(o.phone || "", texto), cliente: base.clientName, placa: base.plate,
        });
      }
      return itens;
    });
    return c.json({ recados, envio: "manual" });
  });

  app.get("/api/owner/estoque-periodo", async (c) => {
    const tenant = tenantId(c);
    if (!(await exigirPago(tenant))) return c.json(negado(), 403);
    const { de, ate } = periodo(c);
    const giro = await query<{ name: string; giro: number; stock: number; low_stock_alert: number }>(
      `SELECT p.name, SUM(op.quantity) as giro, p.stock, p.low_stock_alert
       FROM order_parts op
       JOIN orders o ON o.id = op.order_id AND o.tenant_id = op.tenant_id
       JOIN parts p ON p.id = op.part_id AND p.tenant_id = op.tenant_id
       WHERE op.tenant_id = ? AND o.status != 'cancelado' AND o.scheduled_date >= ? AND o.scheduled_date <= ?
       GROUP BY p.id
       ORDER BY giro DESC`,
      [tenant, de, ate],
    );
    const compra = giro
      .filter((p) => Number(p.stock) <= Number(p.low_stock_alert) || Number(p.stock) < Number(p.giro))
      .map((p) => ({
        name: p.name,
        stock: Number(p.stock),
        giro: Number(p.giro),
        sugerido: Math.max(Number(p.giro) - Number(p.stock), Number(p.low_stock_alert)),
      }));
    return c.json({ de, ate, giro, compra });
  });

  app.get("/api/owner/retornos", async (c) => {
    const tenant = tenantId(c);
    if (!(await exigirPago(tenant))) return c.json(negado(), 403);
    const limite = new Date(Date.now() - PLANO_MECANICA.diasRetorno * 24 * 3600 * 1000);
    const corte = limite.toISOString().slice(0, 10);
    const rows = await query<{ plate: string; brand: string; model: string; name: string; phone: string; ultima: string }>(
      `SELECT v.plate, v.brand, v.model, c.name, c.phone, MAX(o.scheduled_date) as ultima
       FROM vehicles v
       JOIN clients c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
       JOIN orders o ON o.vehicle_id = v.id AND o.tenant_id = v.tenant_id AND o.status != 'cancelado'
       WHERE v.tenant_id = ?
       GROUP BY v.id
       HAVING ultima <= ?`,
      [tenant, corte],
    );
    const oficina = await get<{ nome: string }>("SELECT nome FROM tenants WHERE tenant_id = ?", [tenant]);
    const shop = oficina?.nome || "a oficina";
    const lista = rows.map((r) => {
      const texto = `Olá, ${primeiroNome(r.name)}! Já faz um tempo da última visita do ${r.plate} na ${shop}. Quer marcar a revisão?`;
      return { ...r, texto, whatsapp: waMeLink(r.phone || "", texto) };
    });
    return c.json({ dias: PLANO_MECANICA.diasRetorno, lista });
  });

  app.get("/api/owner/acessos", async (c) => {
    const tenant = tenantId(c);
    const estado = await lerPlano(tenant);
    const acessos = await query<{ id: number; email: string; nome: string }>(
      "SELECT id, email, nome FROM tenant_contas WHERE tenant_id = ? ORDER BY id ASC",
      [tenant],
    );
    return c.json({
      usados: estado.usuarios_usados,
      limite: estado.usuarios_limite,
      extras: estado.usuarios_extras,
      acessos,
    });
  });

  app.post("/api/owner/acessos", async (c) => {
    const tenant = tenantId(c);
    const body = await c.req.json().catch(() => null) as { email?: string; senha?: string; nome?: string } | null;
    const email = String(body?.email ?? "").trim().toLowerCase();
    const senha = String(body?.senha ?? "");
    const nome = String(body?.nome ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return c.json({ error: "E-mail inválido." }, 400);
    if (senha.length < 6) return c.json({ error: "A senha precisa de pelo menos 6 caracteres." }, 400);
    if (nome.length < 2) return c.json({ error: "Informe o nome de quem vai entrar." }, 400);
    const vaga = await podeNovoAcesso(tenant);
    if (!vaga.ok) return c.json({ error: vaga.error }, 403);
    const dupe = await get("SELECT email FROM tenant_contas WHERE email = ?", [email]);
    if (dupe) return c.json({ error: "Este e-mail já tem conta." }, 409);
    await run(
      "INSERT INTO tenant_contas (tenant_id, email, nome, senha_hash) VALUES (?, ?, ?, ?)",
      [tenant, email, nome, await hashSecret(senha)],
    );
    return c.json({ ok: true }, 201);
  });
}
