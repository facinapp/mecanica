import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { addDaysISO, definirRelogioParaTestes, hojeOficina, weekdayIndex } from "../shared/calendario.ts";

function futuroAberto(): string {
  let dia = addDaysISO(hojeOficina(), 2);
  for (let i = 0; i < 8; i++) {
    if (weekdayIndex(dia) !== 0) return dia;
    dia = addDaysISO(dia, 1);
  }
  return dia;
}

function ctx() {
  const { db } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never };
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const res = await app.request(path, {
      ...init,
      headers: { "content-type": "application/json", ...(headers ?? {}) },
    }, env);
    const text = await res.text();
    let body: Record<string, any> = {};
    try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
    return { res, body };
  };
  return { req, env, app };
}

test("login de conta, sem token, token de outro tenant e sessão por PIN", async () => {
  const { req } = ctx();
  const cadastro = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "dono@oficina.test", senha: "senha123", nome: "Oficina do Zé" }),
  });
  assert.equal(cadastro.res.status, 201);
  const token = cadastro.body.token as string;
  assert.ok(token);

  const comConta = await req("/api/owner/resumo", undefined, { authorization: `Bearer ${token}` });
  assert.equal(comConta.res.status, 200);

  const sem = await req("/api/orders");
  assert.equal(sem.res.status, 401);
  const semPecas = await req("/api/parts");
  assert.equal(semPecas.res.status, 401);

  const outra = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "outra@oficina.test", senha: "senha123", nome: "Oficina da Rua" }),
  });
  assert.equal(outra.res.status, 201);
  const cruzado = await req("/api/owner/resumo", undefined, {
    authorization: `Bearer ${token}`,
    "x-facin-tenant": outra.body.tenant,
  });
  assert.ok(cruzado.res.status === 401 || cruzado.res.status === 403);

  const pin = await req("/api/auth/pin/criar", {
    method: "POST",
    body: JSON.stringify({ pin: "123456", senha_atual: "senha123" }),
  }, { authorization: `Bearer ${token}` });
  assert.equal(pin.res.status, 200);
  const tokenNovo = pin.body.token as string;

  const deNovo = await req("/api/auth/pin/criar", {
    method: "POST",
    body: JSON.stringify({ pin: "567890", senha_atual: "senha123" }),
  }, { authorization: `Bearer ${tokenNovo}` });
  assert.equal(deNovo.res.status, 409);

  const sessao = await req("/api/auth/pin", {
    method: "POST",
    body: JSON.stringify({ pin: "123456", email: "dono@oficina.test" }),
  });
  assert.equal(sessao.res.status, 200);
  const comPin = await req("/api/orders", undefined, { authorization: `Bearer ${sessao.body.token}` });
  assert.equal(comPin.res.status, 200);

  const login = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "dono@oficina.test", senha: "senha123" }),
  });
  assert.equal(login.res.status, 200);
  const depois = await req("/api/owner/caixa", undefined, { authorization: `Bearer ${login.body.token}` });
  assert.equal(depois.res.status, 200);
});

test("fluxo público: serviço, mecânico, data futura, horário livre, OS no painel", async () => {
  const { req } = ctx();
  const dono = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "agenda@oficina.test", senha: "senha123", nome: "Oficina Agenda", slug: "oficina-agenda" }),
  });
  assert.equal(dono.res.status, 201);
  const token = dono.body.token as string;
  const slug = dono.body.slug as string;

  const servicos = await req(`/api/public/servicos?slug=${slug}`);
  assert.equal(servicos.res.status, 200);
  const servico = servicos.body.servicos[0];
  assert.equal(servico.name, "Troca de óleo");

  const mecanicos = await req(`/api/public/mecanicos?slug=${slug}`);
  assert.equal(mecanicos.res.status, 200);
  const mecanico = mecanicos.body.mecanicos.find((m: { name: string }) => m.name === "Marcos");
  assert.ok(mecanico);

  const data = futuroAberto();
  const livre = await req(`/api/public/disponibilidade?slug=${slug}&data=${data}&servico_ids=${servico.id}&mecanico_id=${mecanico.id}`);
  assert.equal(livre.res.status, 200);
  assert.equal(livre.body.fechado, false);
  assert.ok(livre.body.horarios.includes("09:00"), JSON.stringify(livre.body));
  assert.ok(livre.body.horarios.includes("08:00"));

  const qualquer = await req(`/api/public/disponibilidade?slug=${slug}&data=${data}&servico_ids=${servico.id}&mecanico_id=0`);
  assert.ok(qualquer.body.horarios.length > 0);

  const horario = livre.body.horarios.find((h: string) => h === "10:00") ?? livre.body.horarios[0];
  const agenda = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      slug,
      nome: "Cliente da Agenda",
      telefone: "(81) 98888-7777",
      placa: "BRA2C26",
      marca: "Fiat",
      modelo: "Mobi",
      servico_ids: [servico.id],
      mecanico_id: mecanico.id,
      data,
      horario,
    }),
  });
  assert.equal(agenda.res.status, 201, JSON.stringify(agenda.body));
  assert.equal(agenda.body.order.status, "agendado");

  const painel = await req(`/api/orders?data=${data}`, undefined, { authorization: `Bearer ${token}` });
  assert.equal(painel.res.status, 200);
  assert.ok(painel.body.orders.some((o: { identifier: string; client_name: string }) =>
    o.identifier === agenda.body.order.identifier && o.client_name === "Cliente da Agenda"));
});

test("cadastro de oficina nova isola os dados", async () => {
  const { req } = ctx();
  const a = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "a@oficina.test", senha: "senha123", nome: "Oficina A", slug: "oficina-a" }),
  });
  const b = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "b@oficina.test", senha: "senha123", nome: "Oficina B", slug: "oficina-b" }),
  });
  assert.equal(a.res.status, 201);
  assert.equal(b.res.status, 201);
  assert.notEqual(a.body.tenant, b.body.tenant);

  const criada = await req("/api/services", {
    method: "POST",
    body: JSON.stringify({ name: "Retífica exclusiva", duration: 90, price: 500 }),
  }, { authorization: `Bearer ${a.body.token}` });
  assert.equal(criada.res.status, 201);

  const pubB = await req("/api/public/servicos?slug=oficina-b");
  assert.equal(pubB.body.servicos.some((s: { name: string }) => s.name === "Retífica exclusiva"), false);
  const painelB = await req("/api/services", undefined, { authorization: `Bearer ${b.body.token}` });
  assert.equal(painelB.body.services.some((s: { name: string }) => s.name === "Retífica exclusiva"), false);

  const data = futuroAberto();
  const servicoA = (await req("/api/public/servicos?slug=oficina-a")).body.servicos[0];
  const marca = await req("/api/public/agendamentos", {
    method: "POST",
    body: JSON.stringify({
      slug: "oficina-a",
      nome: "Só da Oficina A",
      telefone: "(11) 97777-6666",
      placa: "AAA1A11",
      servico_ids: [servicoA.id],
      data,
      horario: "09:00",
    }),
  });
  assert.equal(marca.res.status, 201, JSON.stringify(marca.body));
  const clientesB = await req("/api/clients", undefined, { authorization: `Bearer ${b.body.token}` });
  assert.equal(clientesB.body.clients.some((c: { name: string }) => c.name === "Só da Oficina A"), false);
  const ordensB = await req("/api/orders", undefined, { authorization: `Bearer ${b.body.token}` });
  assert.equal(ordensB.body.orders.length, 0);
});

test("tarde em São Paulo não esvazia a agenda mesmo com o Worker em UTC", async () => {
  definirRelogioParaTestes(() => new Date("2026-12-10T18:30:00.000Z"));
  try {
    const { req } = ctx();
    const livre = await req("/api/public/disponibilidade?data=2026-12-10&servico_ids=1&mecanico_id=1");
    assert.equal(livre.res.status, 200, JSON.stringify(livre.body));
    assert.equal(livre.body.fechado, false);
    assert.ok(livre.body.horarios.includes("16:30"), JSON.stringify(livre.body.horarios));
    assert.ok(livre.body.horarios.includes("17:00"));
    assert.equal(livre.body.horarios.includes("08:00"), false);
    const amanha = await req("/api/public/disponibilidade?data=2026-12-11&servico_ids=1");
    assert.ok(amanha.body.horarios.includes("08:00"));
    assert.ok(amanha.body.horarios.includes("09:00"));
  } finally {
    definirRelogioParaTestes(null);
  }
});

test("slug inexistente responde oficina não encontrada, sem erro cru", async () => {
  const { req } = ctx();
  const faltou = await req("/api/public/oficina/facin");
  assert.equal(faltou.res.status, 404);
  assert.equal(faltou.body.encontrada, false);
  assert.match(String(faltou.body.error), /oficina/i);
  assert.equal(String(faltou.body.error).includes("Failed"), false);
});

test("privacidade traz o contato do controlador gravado nas configurações", async () => {
  const { app, env, req } = ctx();
  const cadastro = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "lgpd@oficina.test", senha: "senha123", nome: "Oficina LGPD", slug: "oficina-lgpd" }),
  });
  assert.equal(cadastro.res.status, 201);
  const salvo = await req("/api/owner/configuracoes", {
    method: "PUT",
    body: JSON.stringify({
      nome: "Oficina LGPD",
      endereco: "Rua das Flores, 10",
      telefone: "(81) 3333-4444",
      email_controlador: "lgpd@oficina.test",
    }),
  }, { authorization: `Bearer ${cadastro.body.token}` });
  assert.equal(salvo.res.status, 200, JSON.stringify(salvo.body));

  const res = await app.request("/privacidade?slug=oficina-lgpd", {}, env);
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.match(html, /Controlador dos dados/);
  assert.match(html, /Oficina LGPD/);
  assert.match(html, /lgpd@oficina.test/);
  assert.match(html, /Rua das Flores, 10/);
  assert.match(html, /3333-4444/);
});

test("recuperação de senha pela tela pede o PIN", async () => {
  const { req } = ctx();
  const cadastro = await req("/api/auth/cadastro", {
    method: "POST",
    body: JSON.stringify({ email: "recuperar@oficina.test", senha: "senha123", nome: "Oficina Recupera" }),
  });
  await req("/api/auth/pin/criar", {
    method: "POST",
    body: JSON.stringify({ pin: "432198", senha_atual: "senha123" }),
  }, { authorization: `Bearer ${cadastro.body.token}` });
  const troca = await req("/api/auth/recuperar", {
    method: "POST",
    body: JSON.stringify({ email: "recuperar@oficina.test", pin: "432198", senha_nova: "novasenha" }),
  });
  assert.equal(troca.res.status, 200);
  const login = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "recuperar@oficina.test", senha: "novasenha" }),
  });
  assert.equal(login.res.status, 200);
  const antigo = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: "recuperar@oficina.test", senha: "senha123" }),
  });
  assert.equal(antigo.res.status, 401);
});
