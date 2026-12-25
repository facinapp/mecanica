import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { addDaysISO, definirRelogioParaTestes, hojeOficina, weekdayIndex } from "../shared/calendario.ts";
import { classificarUso } from "./lib/plano.ts";
import { PLANO_MECANICA } from "./lib/plano-config.ts";

const SUPORTE = "segredo-do-suporte-teste";

/** O plano pago vem do suporte (ou do thelinkpays), nunca do dono. */
function viaSuporte(tenant: string) {
  return [`/api/suporte/plano?tenant=${tenant}`, { "x-facin-suporte": SUPORTE }] as const;
}

function ctx() {
  const { db } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never, FACIN_SUPORTE_TOKEN: SUPORTE };
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const res = await app.request(path, {
      ...init,
      headers: { "content-type": "application/json", ...(headers ?? {}) },
    }, env);
    const text = await res.text();
    let body: Record<string, any> = {};
    try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text.slice(0, 200) }; }
    return { res, body, text };
  };
  return { req };
}

async function oficina(req: ReturnType<typeof ctx>["req"]) {
  const dono = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({
      email: `plg-${Math.random().toString(36).slice(2, 8)}@oficina.test`,
      senha: "senha123",
      nome: "Oficina PLG",
    }),
  });
  assert.equal(dono.res.status, 201, JSON.stringify(dono.body));
  const servicos = await req(`/api/public/servicos?slug=${dono.body.slug}`);
  const servico = servicos.body.servicos[0];
  let dia = addDaysISO(hojeOficina(), 6);
  while (weekdayIndex(dia) === 0) dia = addDaysISO(dia, 1);
  const auth = { authorization: `Bearer ${dono.body.token}` };
  // OS aberta pelo dono no painel: conta na hora. A da agenda pública só
  // conta quando o dono a aceita (teste em seguranca.test.ts).
  const abrir = (i: number) => req("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      slug: dono.body.slug,
      nome: "Cliente PLG",
      telefone: "(81) 98888-1234",
      placa: "PLC1A23",
      servico_ids: [servico.id],
      data: dia,
      horario: `${String(8 + Math.floor(i / 4)).padStart(2, "0")}:00`,
    }),
  }, auth);
  return { dono, auth, abrir, dia, servico };
}

test("classificar: teto abre carência sem bloquear; depois da carência bloqueia", () => {
  const agora = new Date("2026-06-10T15:00:00.000Z");
  const teto = PLANO_MECANICA.tetoOsCriadasMesGratis;
  const antes = classificarUso({
    plano: "gratis", uso: teto - 1, teto, carenciaMes: "", carenciaAte: "", mes: "2026-06", now: agora,
  });
  assert.equal(antes.bloqueiaNovaOs, false);
  assert.equal(antes.estado, "aviso");
  const noTeto = classificarUso({
    plano: "gratis", uso: teto, teto,
    carenciaMes: "2026-06",
    carenciaAte: new Date(agora.getTime() + 72 * 3600 * 1000).toISOString(),
    mes: "2026-06", now: agora,
  });
  assert.equal(noTeto.estado, "carencia");
  assert.equal(noTeto.bloqueiaNovaOs, false);
  const fim = classificarUso({
    plano: "gratis", uso: teto, teto,
    carenciaMes: "2026-06",
    carenciaAte: new Date(agora.getTime() - 1000).toISOString(),
    mes: "2026-06", now: agora,
  });
  assert.equal(fim.estado, "limite");
  assert.equal(fim.bloqueiaNovaOs, true);
  const pago = classificarUso({
    plano: "pago", uso: teto + 40, teto, carenciaMes: "2026-06",
    carenciaAte: new Date(agora.getTime() - 1000).toISOString(), mes: "2026-06", now: agora,
  });
  assert.equal(pago.estado, "pago");
  assert.equal(pago.bloqueiaNovaOs, false);
});

test("contador sobe na ordem criada, uma vez, e a entrega não soma de novo", async () => {
  definirRelogioParaTestes(() => new Date("2026-03-04T15:00:00.000Z"));
  try {
    const { req } = ctx();
    const { auth, abrir } = await oficina(req);
    const primeira = await abrir(0);
    assert.equal(primeira.res.status, 201, JSON.stringify(primeira.body));
    const plano = await req("/api/owner/plano", undefined, auth);
    assert.equal(plano.body.uso, 1);
    assert.equal(plano.body.mes, "2026-03");
    const id = primeira.body.order.id as number;
    for (const status of ["em_execucao", "pronto"]) {
      const passo = await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }, auth);
      assert.equal(passo.res.status, 200, JSON.stringify(passo.body));
    }
    const entrega = await req(`/api/orders/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status: "entregue", forma_pagamento: "pix" }),
    }, auth);
    assert.equal(entrega.res.status, 200);
    const depois = await req("/api/owner/plano", undefined, auth);
    assert.equal(depois.body.uso, 1);
    const segunda = await abrir(4);
    assert.equal(segunda.res.status, 201, JSON.stringify(segunda.body));
    const duas = await req("/api/owner/plano", undefined, auth);
    assert.equal(duas.body.uso, 2);
  } finally {
    definirRelogioParaTestes(null);
  }
});

test("virada de mês zera a contagem", async () => {
  let agora = new Date("2026-01-15T15:00:00.000Z");
  definirRelogioParaTestes(() => agora);
  try {
    const { req } = ctx();
    const { auth, abrir } = await oficina(req);
    assert.equal((await abrir(0)).res.status, 201);
    const jan = await req("/api/owner/plano", undefined, auth);
    assert.equal(jan.body.mes, "2026-01");
    assert.equal(jan.body.uso, 1);
    agora = new Date("2026-02-15T15:00:00.000Z");
    const fev = await req("/api/owner/plano", undefined, auth);
    assert.equal(fev.body.mes, "2026-02");
    assert.equal(fev.body.uso, 0);
    assert.equal(fev.body.bloqueia_nova_os, false);
  } finally {
    definirRelogioParaTestes(null);
  }
});

test("teto abre carência sem bloquear; fim da carência bloqueia só ordem nova", async () => {
  let agora = new Date("2026-04-08T15:00:00.000Z");
  definirRelogioParaTestes(() => agora);
  try {
    const { req } = ctx();
    const { auth, abrir } = await oficina(req);
    const teto = PLANO_MECANICA.tetoOsCriadasMesGratis;
    for (let i = 0; i < teto; i++) {
      const r = await abrir(i);
      assert.equal(r.res.status, 201, `${i} ${JSON.stringify(r.body)}`);
    }
    const noTeto = await req("/api/owner/plano", undefined, auth);
    assert.equal(noTeto.body.uso, teto);
    assert.equal(noTeto.body.estado, "carencia");
    assert.equal(noTeto.body.bloqueia_nova_os, false);
    const durante = await abrir(teto);
    assert.equal(durante.res.status, 201, JSON.stringify(durante.body));
    const id = durante.body.order.id as number;
    agora = new Date(agora.getTime() + (PLANO_MECANICA.carenciaHoras + 1) * 3600 * 1000);
    const bloqueada = await abrir(teto + 4);
    assert.equal(bloqueada.res.status, 403);
    assert.match(String(bloqueada.body.error), /ordem nova/i);
    const segue = await req(`/api/orders/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status: "em_execucao" }),
    }, auth);
    assert.equal(segue.res.status, 200);
    const leitura = await req("/api/orders", undefined, auth);
    assert.equal(leitura.res.status, 200);
    const caixa = await req("/api/owner/caixa", undefined, auth);
    assert.equal(caixa.res.status, 200);
    const veiculos = await req("/api/vehicles", undefined, auth);
    assert.equal(veiculos.res.status, 200);
  } finally {
    definirRelogioParaTestes(null);
  }
});

test("plano pago não bloqueia e libera relatório; grátis não vê o relatório", async () => {
  definirRelogioParaTestes(() => new Date("2026-05-06T15:00:00.000Z"));
  try {
    const { req } = ctx();
    const { dono, auth, abrir } = await oficina(req);
    const trava = await req("/api/owner/relatorios", undefined, auth);
    assert.equal(trava.res.status, 403);
    const doDono = await req("/api/owner/plano", { method: "POST", body: JSON.stringify({ acao: "pago" }) }, auth);
    assert.equal(doDono.res.status, 403, "o dono não se coloca no pago");
    const [rota, headers] = viaSuporte(String(dono.body.tenant));
    const pago = await req(rota, { method: "POST", body: JSON.stringify({ acao: "pago" }) }, headers);
    assert.equal(pago.res.status, 200, pago.text);
    assert.equal(pago.body.plano, "pago");
    for (let i = 0; i < PLANO_MECANICA.tetoOsCriadasMesGratis + 3; i++) {
      const r = await abrir(i);
      assert.equal(r.res.status, 201, `${i} ${JSON.stringify(r.body)}`);
    }
    const estado = await req("/api/owner/plano", undefined, auth);
    assert.equal(estado.body.bloqueia_nova_os, false);
    assert.equal(estado.body.estado, "pago");
    const relatorio = await req("/api/owner/relatorios", undefined, auth);
    assert.equal(relatorio.res.status, 200);
  } finally {
    definirRelogioParaTestes(null);
  }
});

test("tenant A não altera o uso do tenant B", async () => {
  definirRelogioParaTestes(() => new Date("2026-07-08T15:00:00.000Z"));
  try {
    const { req } = ctx();
    const a = await oficina(req);
    const b = await oficina(req);
    assert.equal((await a.abrir(0)).res.status, 201);
    const planoA = await req("/api/owner/plano", undefined, a.auth);
    const planoB = await req("/api/owner/plano", undefined, b.auth);
    assert.equal(planoA.body.uso, 1);
    assert.equal(planoB.body.uso, 0);
    assert.notEqual(planoA.body.tenant ?? a.dono.body.tenant, b.dono.body.tenant);
  } finally {
    definirRelogioParaTestes(null);
  }
});

test("marca aparece no grátis e some no pago", async () => {
  const { req } = ctx();
  const { dono } = await oficina(req);
  const slug = dono.body.slug as string;
  const gratis = await req(`/api/public/oficina/${slug}`);
  assert.equal(gratis.body.mostrar_marca, true);
  assert.equal(gratis.body.marca_linha, "Horário marcado pelo facin.app");
  assert.equal(gratis.body.uso, undefined);
  const [rota, headers] = viaSuporte(String(dono.body.tenant));
  await req(rota, { method: "POST", body: JSON.stringify({ acao: "pago" }) }, headers);
  const pago = await req(`/api/public/oficina/${slug}`);
  assert.equal(pago.body.mostrar_marca, false);
  assert.equal(pago.body.marca_linha, "");
});
