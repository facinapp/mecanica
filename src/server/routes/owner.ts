/**
 * Rotas do dono. Exigem o token da conta (e-mail/senha ou PIN).
 * Sem token, 401. O tenant do token precisa ser o tenant do pedido.
 *
 * GET  /api/owner/resumo?data=     Hoje: total do dia, próximas OS, caixa
 * GET  /api/owner/caixa?data=      OS entregues do dia por forma de pagamento
 * GET  /api/orders?data=&status=   lista com cliente, placa, mecânico, serviços
 * GET  /api/orders/:id             detalhe com serviços + peças
 * POST /api/orders                 OS criada pelo dono (mesma regra da pública)
 * PATCH /api/orders/:id/status     { status, forma_pagamento? } — transição
 *      validada; `entregue` exige forma de pagamento e trava a comissão;
 *      `cancelado` devolve as peças ao estoque.
 * PATCH /api/orders/:id            { mechanic_id?, notes? }
 * POST /api/orders/:id/pecas       { part_id, quantity } — baixa de estoque
 * DELETE /api/orders/:id/pecas/:part_id — devolve ao estoque
 * CRUD /api/clients, /api/vehicles, /api/parts, /api/services, /api/mechanics
 */
import { Hono } from "hono";
import { get, query, run } from "../db.ts";
import { tenantId } from "../lib/tenancy.ts";
import { createOrder } from "../lib/create-order.ts";
import { aceitarOsPendente, osPendente, podeAbrirOs } from "../lib/plano.ts";
import {
  canTransition, isCompletion, isValidFormaPagamento, orderStatusLabel,
  applyStockDecrement, summarizeCaixa,
} from "../lib/orders.ts";
import { digitsOnly } from "../../shared/format.ts";
import { hojeOficina } from "../../shared/calendario.ts";
import { DIAS_SEMANA, getSettings, saveSettings, type SettingsPatch } from "../lib/settings.ts";

type Env = {
  Bindings: {
    DB: D1Database;
    FACIN_TENANT_ID?: string;
    FACIN_SHOP_NAME?: string;
  };
};

function todayISO(): string {
  return hojeOficina();
}

async function orderDetail(tenant: string, id: number) {
  const order = await get<Record<string, unknown>>(
    `SELECT o.*, c.name as client_name, c.phone as client_phone,
            v.plate, v.brand as vehicle_brand, v.model as vehicle_model, v.year as vehicle_year,
            m.name as mechanic_name
     FROM orders o
     LEFT JOIN clients c ON c.id = o.client_id AND c.tenant_id = o.tenant_id
     LEFT JOIN vehicles v ON v.id = o.vehicle_id AND v.tenant_id = o.tenant_id
     LEFT JOIN mechanics m ON m.id = o.mechanic_id AND m.tenant_id = o.tenant_id
     WHERE o.id = ? AND o.tenant_id = ?`,
    [id, tenant],
  );
  if (!order) return null;
  const services = await query(
    `SELECT os.id, os.service_id, s.name, os.price, os.duration
     FROM order_services os JOIN services s ON s.id = os.service_id AND s.tenant_id = os.tenant_id
     WHERE os.tenant_id = ? AND os.order_id = ?`,
    [tenant, id],
  );
  const parts = await query(
    `SELECT op.id, op.part_id, p.name, op.quantity, op.price
     FROM order_parts op JOIN parts p ON p.id = op.part_id AND p.tenant_id = op.tenant_id
     WHERE op.tenant_id = ? AND op.order_id = ?`,
    [tenant, id],
  );
  return { ...order, status_label: orderStatusLabel(String(order.status)), services, parts };
}

async function listOrders(tenant: string, date?: string, status?: string) {
  const where = ["o.tenant_id = ?"];
  const params: unknown[] = [tenant];
  if (date) { where.push("o.scheduled_date = ?"); params.push(date); }
  if (status) { where.push("o.status = ?"); params.push(status); }
  const rows = await query<Record<string, unknown>>(
    `SELECT o.*, c.name as client_name, c.phone as client_phone,
            v.plate, v.brand as vehicle_brand, v.model as vehicle_model,
            m.name as mechanic_name,
            (SELECT GROUP_CONCAT(s.name, ', ') FROM order_services os JOIN services s ON s.id = os.service_id AND s.tenant_id = os.tenant_id WHERE os.order_id = o.id AND os.tenant_id = o.tenant_id) as service_names
     FROM orders o
     LEFT JOIN clients c ON c.id = o.client_id AND c.tenant_id = o.tenant_id
     LEFT JOIN vehicles v ON v.id = o.vehicle_id AND v.tenant_id = o.tenant_id
     LEFT JOIN mechanics m ON m.id = o.mechanic_id AND m.tenant_id = o.tenant_id
     WHERE ${where.join(" AND ")}
     ORDER BY o.scheduled_date DESC, o.start_time ASC`,
    params,
  );
  return rows.map((r) => ({ ...r, status_label: orderStatusLabel(String(r.status)) }));
}

/** Atualiza campos de uma tabela com whitelist — nunca muda tenant_id. */
async function patchRow(
  table: string,
  id: number,
  tenant: string,
  body: Record<string, unknown>,
  allowed: string[],
): Promise<boolean> {
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const key of allowed) {
    if (body[key] !== undefined) { sets.push(`${key} = ?`); params.push(body[key]); }
  }
  if (sets.length === 0) return false;
  sets.push("updated_at = datetime('now')");
  await run(`UPDATE ${table} SET ${sets.join(", ")} WHERE id = ? AND tenant_id = ?`, [...params, id, tenant]);
  return true;
}

/**
 * Um id que veio do body só é gravado se a linha for deste tenant. Sem
 * isso, o dono de uma oficina gravaria o mecânico (ou o cliente) de
 * outra e depois leria o nome dele pelos JOINs.
 */
async function doTenant(table: "mechanics" | "clients", id: unknown, tenant: string): Promise<boolean> {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return false;
  return !!(await get(`SELECT id FROM ${table} WHERE id = ? AND tenant_id = ?`, [n, tenant]));
}

export function registerOwnerRoutes(app: Hono<Env>): void {
  app.get("/api/owner/resumo", async (c) => {
    const tenant = tenantId(c);
    const date = c.req.query("data") || todayISO();
    const orders = await listOrders(tenant, date);
    const abertas = orders.filter((o) => ["agendado", "em_execucao", "aguardando_peca"].includes(String(o.status)));
    const totalDia = orders
      .filter((o) => String(o.status) !== "cancelado")
      .reduce((acc, o) => acc + Number(o.total_price ?? 0), 0);
    const entregues = await query<{ forma_pagamento: string; total_price: number; comissao_valor: number; mechanic_name: string | null }>(
      `SELECT o.forma_pagamento, o.total_price, o.comissao_valor, m.name as mechanic_name
       FROM orders o LEFT JOIN mechanics m ON m.id = o.mechanic_id AND m.tenant_id = o.tenant_id
       WHERE o.tenant_id = ? AND o.scheduled_date = ? AND o.status = 'entregue'`,
      [tenant, date],
    );
    return c.json({
      data: date,
      total_dia: totalDia,
      abertas: abertas.length,
      proximas: abertas.slice(0, 10),
      caixa: summarizeCaixa(entregues),
    });
  });

  app.get("/api/owner/caixa", async (c) => {
    const tenant = tenantId(c);
    const date = c.req.query("data") || todayISO();
    const rows = await query<{ forma_pagamento: string; total_price: number; comissao_valor: number; mechanic_name: string | null }>(
      `SELECT o.forma_pagamento, o.total_price, o.comissao_valor, m.name as mechanic_name
       FROM orders o LEFT JOIN mechanics m ON m.id = o.mechanic_id AND m.tenant_id = o.tenant_id
       WHERE o.tenant_id = ? AND o.scheduled_date = ? AND o.status = 'entregue'`,
      [tenant, date],
    );
    const orders = await listOrders(tenant, date, "entregue");
    const fechamento = await get<{ total: number; fechado_em: string }>(
      "SELECT total, fechado_em FROM caixa_fechamentos WHERE tenant_id = ? AND data = ?",
      [tenant, date],
    );
    return c.json({
      data: date,
      caixa: summarizeCaixa(rows),
      orders,
      fechado: !!fechamento,
      fechado_em: fechamento?.fechado_em ?? "",
    });
  });

  app.post("/api/owner/caixa/fechar", async (c) => {
    const tenant = tenantId(c);
    let body: Record<string, unknown> = {};
    try { body = await c.req.json(); } catch { body = {}; }
    const date = typeof body.data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.data) ? body.data : todayISO();
    const rows = await query<{ forma_pagamento: string; total_price: number; comissao_valor: number; mechanic_name: string | null }>(
      `SELECT o.forma_pagamento, o.total_price, o.comissao_valor, m.name as mechanic_name
       FROM orders o LEFT JOIN mechanics m ON m.id = o.mechanic_id AND m.tenant_id = o.tenant_id
       WHERE o.tenant_id = ? AND o.scheduled_date = ? AND o.status = 'entregue'`,
      [tenant, date],
    );
    const caixa = summarizeCaixa(rows);
    await run(
      `INSERT INTO caixa_fechamentos (tenant_id, data, total, fechado_em) VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(tenant_id, data) DO UPDATE SET total = excluded.total, fechado_em = datetime('now')`,
      [tenant, date, caixa.total],
    );
    const fechamento = await get<{ fechado_em: string }>(
      "SELECT fechado_em FROM caixa_fechamentos WHERE tenant_id = ? AND data = ?",
      [tenant, date],
    );
    return c.json({ ok: true, data: date, total: caixa.total, fechado: true, fechado_em: fechamento?.fechado_em ?? "" });
  });

  app.get("/api/owner/configuracoes", async (c) => {
    const tenant = tenantId(c);
    const settings = await getSettings(tenant);
    const oficina = await get<{ slug: string; nome: string }>("SELECT slug, nome FROM tenants WHERE tenant_id = ?", [tenant]);
    const conta = await get<{ email: string }>("SELECT email FROM tenant_contas WHERE tenant_id = ? LIMIT 1", [tenant]);
    return c.json({
      configuracoes: settings,
      slug: oficina?.slug ?? "",
      email: conta?.email ?? "",
      dias_semana: DIAS_SEMANA,
    });
  });

  app.put("/api/owner/configuracoes", async (c) => {
    const tenant = tenantId(c);
    let body: SettingsPatch;
    try { body = await c.req.json(); } catch { return c.json({ error: "Dados inválidos. Tente de novo." }, 400); }
    const saved = await saveSettings(tenant, body);
    if (!saved.ok) return c.json({ error: saved.error }, 400);
    return c.json({ configuracoes: saved.settings });
  });

  app.get("/api/orders", async (c) => {
    const rows = await listOrders(tenantId(c), c.req.query("data") || undefined, c.req.query("status") || undefined);
    return c.json({ orders: rows });
  });

  app.get("/api/orders/:id", async (c) => {
    const detail = await orderDetail(tenantId(c), Number(c.req.param("id")));
    if (!detail) return c.json({ error: "Ordem de serviço não encontrada." }, 404);
    return c.json({ order: detail });
  });

  app.post("/api/orders", async (c) => {
    const tenant = tenantId(c);
    let body: Record<string, unknown>;
    try { body = await c.req.json(); } catch { return c.json({ error: "Dados inválidos. Tente de novo." }, 400); }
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
    if (!result.ok) return c.json({ error: result.error, conflicts: result.conflicts ?? [] }, result.status);
    return c.json({ order: result.order }, 201);
  });

  app.patch("/api/orders/:id/status", async (c) => {
    const tenant = tenantId(c);
    const id = Number(c.req.param("id"));
    let body: Record<string, unknown>;
    try { body = await c.req.json(); } catch { return c.json({ error: "Dados inválidos. Tente de novo." }, 400); }
    const to = String(body.status ?? "");
    const order = await get<{ status: string; total_price: number; mechanic_id: number | null; forma_pagamento: string }>(
      "SELECT status, total_price, mechanic_id, forma_pagamento FROM orders WHERE id = ? AND tenant_id = ?",
      [id, tenant],
    );
    if (!order) return c.json({ error: "Ordem de serviço não encontrada." }, 404);
    if (!canTransition(order.status, to)) {
      return c.json({ error: `Não dá para mudar de "${orderStatusLabel(order.status)}" para "${orderStatusLabel(to)}".` }, 400);
    }
    // OS da agenda pública ainda não aceita: aceitar é abrir uma OS, então
    // respeita o limite do plano como a OS criada no painel. Cancelar, não.
    const pendente = to !== "cancelado" && await osPendente(tenant, id);
    if (pendente) {
      const liberado = await podeAbrirOs(tenant);
      if (!liberado.ok) return c.json({ error: liberado.error }, liberado.status);
    }
    // Toda mudança é condicional ao status lido (`AND status = ?`): dois
    // cliques ao mesmo tempo (cancelar duas vezes, por exemplo) mudam uma
    // vez só, e o estoque das peças volta uma vez só.
    const MUDOU = "Esta OS acabou de mudar em outro aparelho. Atualize a tela.";
    if (isCompletion(to)) {
      const forma = String(body.forma_pagamento ?? order.forma_pagamento ?? "");
      if (!isValidFormaPagamento(forma)) {
        return c.json({ error: "Para concluir, informe a forma de pagamento." }, 400);
      }
      let comissao = 0;
      if (order.mechanic_id) {
        const mech = await get<{ comissao_percent: number }>(
          "SELECT comissao_percent FROM mechanics WHERE id = ? AND tenant_id = ?",
          [order.mechanic_id, tenant],
        );
        comissao = (Number(order.total_price) * Number(mech?.comissao_percent ?? 0)) / 100;
      }
      const r = await run(
        "UPDATE orders SET status = ?, forma_pagamento = ?, comissao_valor = ?, updated_at = datetime('now') WHERE id = ? AND tenant_id = ? AND status = ?",
        [to, forma, comissao, id, tenant, order.status],
      );
      if (Number(r.changes ?? 0) === 0) return c.json({ error: MUDOU }, 409);
    } else {
      const r = await run(
        "UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ? AND tenant_id = ? AND status = ?",
        [to, id, tenant, order.status],
      );
      if (Number(r.changes ?? 0) === 0) return c.json({ error: MUDOU }, 409);
      if (to === "cancelado") {
        // Devolve ao estoque as peças da OS cancelada (soma no banco).
        const parts = await query<{ part_id: number; quantity: number }>(
          "SELECT part_id, quantity FROM order_parts WHERE tenant_id = ? AND order_id = ?",
          [tenant, id],
        );
        for (const p of parts) {
          await run("UPDATE parts SET stock = stock + ? WHERE id = ? AND tenant_id = ?", [p.quantity, p.part_id, tenant]);
        }
      }
    }
    // OS que veio da agenda pública entra na conta do mês quando o dono a
    // aceita (qualquer status que não seja cancelar), uma vez só. A OS do
    // próprio dono já contou ao nascer; a OS antiga, sem registro, não conta.
    if (pendente) await aceitarOsPendente(tenant, id);
    const detail = await orderDetail(tenant, id);
    return c.json({ order: detail });
  });

  app.patch("/api/orders/:id", async (c) => {
    const tenant = tenantId(c);
    const id = Number(c.req.param("id"));
    let body: Record<string, unknown>;
    try { body = await c.req.json(); } catch { return c.json({ error: "Dados inválidos. Tente de novo." }, 400); }
    if (body.mechanic_id !== undefined && body.mechanic_id !== null && !(await doTenant("mechanics", body.mechanic_id, tenant))) {
      return c.json({ error: "Mecânico não encontrado." }, 400);
    }
    const ok = await patchRow("orders", id, tenant, body, ["mechanic_id", "notes"]);
    if (!ok) return c.json({ error: "Nada para atualizar." }, 400);
    return c.json({ order: await orderDetail(tenant, id) });
  });

  app.post("/api/orders/:id/pecas", async (c) => {
    const tenant = tenantId(c);
    const id = Number(c.req.param("id"));
    let body: Record<string, unknown>;
    try { body = await c.req.json(); } catch { return c.json({ error: "Dados inválidos. Tente de novo." }, 400); }
    const partId = Number(body.part_id);
    const quantity = Number(body.quantity);
    const order = await get<{ total_price: number }>("SELECT total_price FROM orders WHERE id = ? AND tenant_id = ?", [id, tenant]);
    if (!order) return c.json({ error: "Ordem de serviço não encontrada." }, 404);
    const part = await get<{ stock: number; price: number }>(
      "SELECT stock, price FROM parts WHERE id = ? AND tenant_id = ?",
      [partId, tenant],
    );
    if (!part) return c.json({ error: "Peça não encontrada." }, 404);
    if (applyStockDecrement(part.stock, quantity) === null) {
      return c.json({ error: `Estoque insuficiente: só há ${part.stock} em estoque.` }, 409);
    }
    // Baixa condicional numa instrução só: dois pedidos ao mesmo tempo não
    // deixam o estoque negativo.
    const baixa = await get<{ stock: number }>(
      "UPDATE parts SET stock = stock - ? WHERE id = ? AND tenant_id = ? AND stock >= ? RETURNING stock",
      [quantity, partId, tenant, quantity],
    );
    if (!baixa) {
      const agoraTem = await get<{ stock: number }>("SELECT stock FROM parts WHERE id = ? AND tenant_id = ?", [partId, tenant]);
      return c.json({ error: `Estoque insuficiente: só há ${agoraTem?.stock ?? 0} em estoque.` }, 409);
    }
    const nova = await run(
      `INSERT INTO order_parts (tenant_id, order_id, part_id, quantity, price)
       SELECT ?, ?, ?, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM order_parts WHERE tenant_id = ? AND order_id = ? AND part_id = ?)`,
      [tenant, id, partId, quantity, part.price, tenant, id, partId],
    );
    if (Number(nova.changes ?? 0) === 0) {
      await run(
        "UPDATE order_parts SET quantity = quantity + ? WHERE tenant_id = ? AND order_id = ? AND part_id = ?",
        [quantity, tenant, id, partId],
      );
    }
    await run(
      "UPDATE orders SET total_price = total_price + ?, updated_at = datetime('now') WHERE id = ? AND tenant_id = ?",
      [part.price * quantity, id, tenant],
    );
    return c.json({ order: await orderDetail(tenant, id) });
  });

  app.delete("/api/orders/:id/pecas/:part_id", async (c) => {
    const tenant = tenantId(c);
    const id = Number(c.req.param("id"));
    const partId = Number(c.req.param("part_id"));
    // Apaga primeiro (RETURNING): só quem apagou a linha devolve o estoque,
    // então dois cliques ao mesmo tempo devolvem uma vez só.
    const rows = await query<{ quantity: number; price: number }>(
      "DELETE FROM order_parts WHERE tenant_id = ? AND order_id = ? AND part_id = ? RETURNING quantity, price",
      [tenant, id, partId],
    );
    if (rows.length === 0) return c.json({ error: "Peça não está nesta ordem." }, 404);
    for (const row of rows) {
      await run("UPDATE parts SET stock = stock + ? WHERE id = ? AND tenant_id = ?", [row.quantity, partId, tenant]);
      await run(
        "UPDATE orders SET total_price = MAX(0, total_price - ?) WHERE id = ? AND tenant_id = ?",
        [row.price * row.quantity, id, tenant],
      );
    }
    return c.json({ order: await orderDetail(tenant, id) });
  });

  // ── CRUD genérico do dono (clientes, veículos, peças, serviços, mecânicos)
  const resources: { path: string; table: string; cols: string[]; required: string[] }[] = [
    { path: "clients", table: "clients", cols: ["name", "email", "phone", "notes"], required: ["name"] },
    { path: "vehicles", table: "vehicles", cols: ["client_id", "brand", "model", "year", "plate"], required: ["client_id", "plate"] },
    { path: "parts", table: "parts", cols: ["name", "brand", "sku", "price", "cost", "stock", "low_stock_alert"], required: ["name"] },
    { path: "services", table: "services", cols: ["name", "description", "duration", "price", "category", "active"], required: ["name"] },
    { path: "mechanics", table: "mechanics", cols: ["name", "email", "phone", "title", "color", "active", "comissao_percent"], required: ["name"] },
  ];
  for (const r of resources) {
    app.get(`/api/${r.path}`, async (c) => {
      const tenant = tenantId(c);
      let sql = `SELECT * FROM ${r.table} WHERE tenant_id = ?`;
      const params: unknown[] = [tenant];
      if (r.path === "vehicles" && c.req.query("client_id")) {
        sql += " AND client_id = ?";
        params.push(Number(c.req.query("client_id")));
      }
      sql += " ORDER BY id ASC";
      return c.json({ [r.path]: await query(sql, params) });
    });
    app.post(`/api/${r.path}`, async (c) => {
      const tenant = tenantId(c);
      let body: Record<string, unknown>;
      try { body = await c.req.json(); } catch { return c.json({ error: "Dados inválidos. Tente de novo." }, 400); }
      for (const req of r.required) {
        if (body[req] === undefined || body[req] === "") return c.json({ error: `Campo obrigatório: ${req}.` }, 400);
      }
      if (r.path === "vehicles") {
        body.plate = String(body.plate ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (!(await doTenant("clients", body.client_id, tenant))) return c.json({ error: "Cliente não encontrado." }, 400);
      }
      if (r.path === "clients" && typeof body.phone === "string") {
        body.phone = body.phone.trim();
      }
      const cols = ["tenant_id", ...r.cols.filter((col) => body[col] !== undefined)];
      const vals = [tenant, ...r.cols.filter((col) => body[col] !== undefined).map((col) => body[col])];
      try {
        const inserted = await run(
          `INSERT INTO ${r.table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
          vals,
        );
        const row = await get(`SELECT * FROM ${r.table} WHERE id = ? AND tenant_id = ?`, [Number(inserted.lastInsertRowid), tenant]);
        return c.json({ [r.path.slice(0, -1)]: row }, 201);
      } catch (e) {
        const msg = String((e as Error)?.message ?? "");
        if (msg.includes("UNIQUE")) return c.json({ error: "Já existe um registro com esse valor único (ex.: placa)." }, 409);
        throw e;
      }
    });
    app.patch(`/api/${r.path}/:id`, async (c) => {
      const tenant = tenantId(c);
      let body: Record<string, unknown>;
      try { body = await c.req.json(); } catch { return c.json({ error: "Dados inválidos. Tente de novo." }, 400); }
      if (r.path === "vehicles" && typeof body.plate === "string") {
        body.plate = body.plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
      }
      if (r.path === "vehicles" && body.client_id !== undefined && !(await doTenant("clients", body.client_id, tenant))) {
        return c.json({ error: "Cliente não encontrado." }, 400);
      }
      const ok = await patchRow(r.table, Number(c.req.param("id")), tenant, body, r.cols);
      if (!ok) return c.json({ error: "Nada para atualizar." }, 400);
      const row = await get(`SELECT * FROM ${r.table} WHERE id = ? AND tenant_id = ?`, [Number(c.req.param("id")), tenant]);
      return c.json({ [r.path.slice(0, -1)]: row });
    });
    app.delete(`/api/${r.path}/:id`, async (c) => {
      await run(`DELETE FROM ${r.table} WHERE id = ? AND tenant_id = ?`, [Number(c.req.param("id")), tenantId(c)]);
      return c.json({ ok: true });
    });
  }

  // Busca de cliente por telefone (o painel digita o WhatsApp e acha o cliente).
  app.get("/api/clients/by-phone", async (c) => {
    const tenant = tenantId(c);
    const digits = digitsOnly(c.req.query("telefone") ?? "");
    if (!digits) return c.json({ error: "Informe o telefone." }, 400);
    const clients = await query<{ id: number; phone: string }>("SELECT * FROM clients WHERE tenant_id = ?", [tenant]);
    const found = clients.find((cl) => digitsOnly(cl.phone) === digits);
    if (!found) return c.json({ error: "Cliente não encontrado." }, 404);
    const vehicles = await query("SELECT * FROM vehicles WHERE tenant_id = ? AND client_id = ?", [tenant, found.id]);
    return c.json({ client: found, vehicles });
  });
}
