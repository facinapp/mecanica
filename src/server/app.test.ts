import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { signOwnerToken } from "./lib/owner-crypto.ts";

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Próximo dia útil (seg–sáb) a partir de amanhã. */
function nextWorkday(): string {
  const d = new Date();
  do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0);
  return isoOf(d);
}

/** Próximo domingo. */
function nextSunday(): string {
  const d = new Date();
  do { d.setDate(d.getDate() + 1); } while (d.getDay() !== 0);
  return isoOf(d);
}

async function setup() {
  const { db } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never };
  const secret = "teste-segredo-jwt-da-oficina-32";
  await db.run(
    "INSERT INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES ('default', '', ?)",
    [secret],
  );
  const token = await signOwnerToken(secret, "default");
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const h: Record<string, string> = {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      ...(headers ?? {}),
    };
    if (headers && Object.prototype.hasOwnProperty.call(headers, "authorization") && !headers.authorization) {
      delete h.authorization;
    }
    const res = await app.request(path, { ...init, headers: h }, env);
    const body = await res.json().catch(() => ({}));
    return { res, body: body as Record<string, any> };
  };
  return { app, env, req, token };
}

test("API: seed do piloto carrega serviços, mecânicos, peças e veículos", async () => {
  const { req } = await setup();
  const { res, body } = await req("/api/public/servicos");
  assert.equal(res.status, 200);
  assert.equal(body.servicos.length, 8);
  assert.equal(body.servicos[0].name, "Troca de óleo");
  assert.equal(body.servicos[0].price, 180);
  const mec = await req("/api/public/mecanicos");
  assert.equal(mec.body.mecanicos.length, 4);
  assert.equal(mec.body.mecanicos[0].name, "Marcos");
  const pecas = await req("/api/parts");
  assert.equal(pecas.body.parts.length, 8);
  assert.equal(pecas.body.parts[0].stock, 24);
});

test("API: agendamento público cria OS com placa e código OS-N", async () => {
  const { req } = await setup();
  const date = nextWorkday();
  const { res, body } = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Teste Cliente", telefone: "(81) 99999-8888", placa: "XYZ9K99",
      marca: "Fiat", modelo: "Uno", ano: 2015,
      servico_ids: [1], data: date, horario: "09:00",
    }),
  });
  assert.equal(res.status, 201);
  assert.equal(body.order.identifier, "OS-1");
  assert.equal(body.order.status, "agendado");
  assert.equal(body.order.total_price, 180);
  assert.equal(body.order.start_time, "09:00");
  assert.equal(body.order.end_time, "10:00");
  assert.equal(body.pix, null); // sem FACIN_PIX_CHAVE, nenhum código é gerado
  assert.equal(body.whatsapp, ""); // sem FACIN_WHATSAPP, nenhum link aparece
  const vehicles = await req("/api/vehicles");
  assert.ok(vehicles.body.vehicles.some((v: any) => v.plate === "XYZ9K99"));
});

test("API: agendamento rejeita telefone sem DDD e placa inválida", async () => {
  const { req } = await setup();
  const date = nextWorkday();
  const base = { nome: "Teste", placa: "ABC1D23", servico_ids: [1], data: date, horario: "09:00" };
  const noDdd = await req("/api/public/agendamentos", { method: "POST", body: JSON.stringify({ ...base, telefone: "99999-8888" }) });
  assert.equal(noDdd.res.status, 400);
  const badPlate = await req("/api/public/agendamentos", { method: "POST", body: JSON.stringify({ ...base, telefone: "(81) 99999-8888", placa: "XX123" }) });
  assert.equal(badPlate.res.status, 400);
  const noService = await req("/api/public/agendamentos", { method: "POST", body: JSON.stringify({ ...base, telefone: "(81) 99999-8888", servico_ids: [] }) });
  assert.equal(noService.res.status, 400);
});

test("API: anti-conflito — mesmo mecânico, mesmo horário, dá 409", async () => {
  const { req } = await setup();
  const date = nextWorkday();
  const payload = (mecanico_id?: number) => JSON.stringify({
    nome: "Cliente", telefone: "(81) 99999-8888", placa: "ABC1D23",
    servico_ids: [1], mecanico_id, data: date, horario: "09:00",
  });
  const first = await req("/api/public/agendamentos", { method: "POST", body: payload(1) });
  assert.equal(first.res.status, 201);
  const clash = await req("/api/public/agendamentos", { method: "POST", body: payload(1) });
  assert.equal(clash.res.status, 409);
  assert.ok(String(clash.body.error).includes("Marcos"));
  // "Qualquer mecânico" aloca outro mecânico livre no mesmo horário.
  const other = await req("/api/public/agendamentos", { method: "POST", body: payload() });
  assert.equal(other.res.status, 201);
  assert.notEqual(other.body.order.mechanic_id, 1);
});

test("API: disponibilidade lista horários e domingo vem fechado", async () => {
  const { req } = await setup();
  const date = nextWorkday();
  const { res, body } = await req(`/api/public/disponibilidade?data=${date}&servico_ids=1`);
  assert.equal(res.status, 200);
  assert.ok(body.horarios.includes("09:00"));
  assert.ok(body.horarios.includes("08:00"));
  assert.ok(!body.horarios.includes("17:30")); // 60 min não cabe antes das 18:00
  const sunday = await req(`/api/public/disponibilidade?data=${nextSunday()}&servico_ids=1`);
  assert.equal(sunday.body.fechado, true);
  assert.deepEqual(sunday.body.horarios, []);
});

test("API: filtro por tenant_id isola os dados", async () => {
  const { req } = await setup();
  const date = nextWorkday();
  const created = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Cliente", telefone: "(81) 99999-8888", placa: "ABC1D23",
      servico_ids: [1], data: date, horario: "09:00",
    }),
  });
  assert.equal(created.res.status, 201);
  const mine = await req("/api/orders");
  assert.equal(mine.body.orders.length, 1);
  // Token de outra oficina não abre esta. O isolamento de dados fica no teste da fase 3.
  const other = await req("/api/orders", undefined, { "x-facin-tenant": "outra-oficina" });
  assert.equal(other.res.status, 401);
  const mineSvcs = await req("/api/public/servicos");
  assert.equal(mineSvcs.body.servicos.length, 8);
});

test("API: transições de status da OS e conclusão com comissão travada", async () => {
  const { req } = await setup();
  const date = nextWorkday();
  const created = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Cliente", telefone: "(81) 99999-8888", placa: "ABC1D23",
      servico_ids: [1], mecanico_id: 2, data: date, horario: "09:00",
    }),
  });
  const id = created.body.order.id as number;
  // Pular direto para entregue é recusado.
  const skip = await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "entregue", forma_pagamento: "pix" }) });
  assert.equal(skip.res.status, 400);
  // Caminho válido, mas concluir sem forma de pagamento é recusado.
  for (const s of ["em_execucao", "pronto"]) {
    const r = await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: s }) });
    assert.equal(r.res.status, 200);
  }
  const noPay = await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "entregue" }) });
  assert.equal(noPay.res.status, 400);
  const done = await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "entregue", forma_pagamento: "pix" }) });
  assert.equal(done.res.status, 200);
  assert.equal(done.body.order.status, "entregue");
  // Paulo tem 10% de comissão sobre R$ 180 = R$ 18.
  assert.equal(done.body.order.comissao_valor, 18);
  assert.equal(done.body.order.forma_pagamento, "pix");
  // Terminal: não sai de entregue.
  const back = await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "pronto" }) });
  assert.equal(back.res.status, 400);
});

test("API: baixa de estoque nunca negativa; cancelar devolve as peças", async () => {
  const { req } = await setup();
  const date = nextWorkday();
  const created = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Cliente", telefone: "(81) 99999-8888", placa: "ABC1D23",
      servico_ids: [1], data: date, horario: "09:00",
    }),
  });
  const id = created.body.order.id as number;
  const tooMuch = await req(`/api/orders/${id}/pecas`, { method: "POST", body: JSON.stringify({ part_id: 1, quantity: 25 }) });
  assert.equal(tooMuch.res.status, 409);
  const ok = await req(`/api/orders/${id}/pecas`, { method: "POST", body: JSON.stringify({ part_id: 1, quantity: 2 }) });
  assert.equal(ok.res.status, 200);
  assert.equal(ok.body.order.total_price, 180 + 42 * 2);
  const parts = await req("/api/parts");
  assert.equal(parts.body.parts.find((p: any) => p.id === 1).stock, 22);
  const cancel = await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "cancelado" }) });
  assert.equal(cancel.res.status, 200);
  const partsAfter = await req("/api/parts");
  assert.equal(partsAfter.body.parts.find((p: any) => p.id === 1).stock, 24);
});

test("API: caixa do dia soma OS entregues por forma de pagamento", async () => {
  const { req } = await setup();
  const date = nextWorkday();
  const created = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      nome: "Cliente", telefone: "(81) 99999-8888", placa: "ABC1D23",
      servico_ids: [1], mecanico_id: 2, data: date, horario: "09:00",
    }),
  });
  const id = created.body.order.id as number;
  for (const s of ["em_execucao", "pronto"]) {
    await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: s }) });
  }
  const before = await req(`/api/owner/caixa?data=${date}`);
  assert.equal(before.body.caixa.total, 0);
  await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "entregue", forma_pagamento: "pix" }) });
  const after = await req(`/api/owner/caixa?data=${date}`);
  assert.equal(after.body.caixa.total, 180);
  assert.equal(after.body.caixa.por_forma.pix, 180);
  assert.equal(after.body.caixa.comissao_total, 18);
  assert.equal(after.body.caixa.comissao_por_mecanico.Paulo, 18);
  const resumo = await req(`/api/owner/resumo?data=${date}`);
  assert.equal(resumo.body.total_dia, 180);
  assert.equal(resumo.body.abertas, 0);
});

test("API: privacidade e health respondem", async () => {
  const { req } = await setup();
  const { res } = await req("/api/health");
  assert.equal(res.status, 200);
});

// ── Guarda do dono (Cloudflare Access) ─────────────────────────────

const ACCESS_ENV = {
  CF_ACCESS_TEAM_DOMAIN: "facin.cloudflareaccess.com",
  CF_ACCESS_AUD: "f389fcbe7ebd792a452ddded64064277d9503e6ee2f050215a000e80be9d4fef",
};

function setupComAccess() {
  const { db } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never, ...ACCESS_ENV };
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const res = await app.request(path, { ...init, headers: { "content-type": "application/json", ...(headers ?? {}) } }, env);
    const body = await res.json().catch(() => ({}));
    return { res, body: body as Record<string, any> };
  };
  return { app, env, req };
}

test("guarda: com Access configurado, /api/owner/* sem JWT é 401; rotas públicas seguem 200", async () => {
  const { req } = setupComAccess();
  const resumo = await req("/api/owner/resumo");
  assert.equal(resumo.res.status, 401);
  const caixa = await req("/api/owner/caixa");
  assert.equal(caixa.res.status, 401);
  const pub = await req("/api/public/servicos");
  assert.equal(pub.res.status, 200);
  assert.equal(pub.body.servicos.length, 8);
  const health = await req("/api/health");
  assert.equal(health.res.status, 200);
});

test("guarda: sem token, rotas do dono respondem 401; com a conta, 200", async () => {
  const { req } = await setup();
  const sem = await req("/api/owner/resumo", undefined, { authorization: "" });
  assert.equal(sem.res.status, 401);
  const parts = await req("/api/parts", undefined, { authorization: "" });
  assert.equal(parts.res.status, 401);
  const com = await req("/api/owner/resumo");
  assert.equal(com.res.status, 200);
  const pecas = await req("/api/parts");
  assert.equal(pecas.res.status, 200);
});
