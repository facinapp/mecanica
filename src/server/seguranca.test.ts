/**
 * Segurança antes da venda multi-tenant: nenhuma oficina alcança os dados
 * ou a conta de outra.
 *
 * Login Google não existe neste app (não se aplica). A conta nasce em
 * /api/auth/cadastro; /api/auth/ativar só cria a primeira conta do piloto
 * numa instalação nova; /api/auth/recuperar troca a senha com o PIN da
 * oficina dona do e-mail.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { comoDono } from "./test-helpers.ts";
import { signOwnerToken } from "./core/cripto.ts";
import { bindDatabase } from "./db.ts";
import { nextOrderIdentifier } from "./lib/identifiers.ts";
import { addDaysISO, hojeOficina, weekdayIndex } from "../shared/calendario.ts";

const SUPORTE = "segredo-do-suporte-teste";

function ctx(extraEnv: Record<string, unknown> = {}) {
  const { db, sqlite } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never, FACIN_SUPORTE_TOKEN: SUPORTE, ...extraEnv };
  let ip = 1;
  /** Cada chamada sai de um IP novo, salvo quando o teste fixa `cf-connecting-ip`. */
  const req = async (path: string, init?: RequestInit, headers?: Record<string, string>) => {
    const res = await app.request(path, {
      ...init,
      headers: { "content-type": "application/json", "cf-connecting-ip": `10.0.0.${ip++}`, ...(headers ?? {}) },
    }, env);
    const text = await res.text();
    let body: Record<string, any> = {};
    try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text.slice(0, 200) }; }
    return { res, body, text };
  };
  return { req, sqlite, db };
}

type Req = ReturnType<typeof ctx>["req"];

const post = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

let seq = 0;
async function oficina(req: Req, nome = "Oficina Teste") {
  seq += 1;
  const email = `dono-${seq}-${Math.random().toString(36).slice(2, 7)}@oficina.test`;
  const dono = await req("/api/auth/cadastro", post({ email, senha: "senha123", nome: `${nome} ${seq}` }));
  assert.equal(dono.res.status, 201, dono.text);
  const auth = { authorization: `Bearer ${dono.body.token}` };
  return { email, tenant: String(dono.body.tenant), slug: String(dono.body.slug), auth, token: String(dono.body.token) };
}

async function criarPin(req: Req, auth: Record<string, string>, pin: string) {
  const r = await req("/api/auth/pin/criar", post({ pin }), auth);
  assert.equal(r.res.status, 200, r.text);
}

function diaUtil(): string {
  let dia = addDaysISO(hojeOficina(), 6);
  while (weekdayIndex(dia) === 0) dia = addDaysISO(dia, 1);
  return dia;
}

// ── Google (C1): não se aplica ─────────────────────────────────────

test("Google: não existe login Google; um token forjado não abre nada", async () => {
  const { req } = ctx();
  const g = await req("/api/auth/google", post({ id_token: "forjado" }));
  assert.equal(g.res.status, 401, "rota inexistente e fora das abertas");
  assert.equal(g.body.token, undefined);
  const a = await oficina(req);
  const forjado = await signOwnerToken("segredo-que-nao-e-o-da-oficina", a.tenant);
  const r = await req("/api/owner/resumo", undefined, { authorization: `Bearer ${forjado}` });
  assert.equal(r.res.status, 401);
});

// ── Ativação (C2): nunca toma a conta de outra oficina ─────────────

test("ativar: outro tenant responde 404, mesmo sem conta nenhuma", async () => {
  const { req } = ctx();
  const r = await req("/api/auth/ativar?tenant=minha-oficina", post({ email: "x@x.test", senha: "senha123", nome: "Minha" }));
  assert.equal(r.res.status, 404, r.text);
  const contas = await req("/api/auth/status?tenant=minha-oficina");
  assert.equal(contas.body.tem_conta, false);
});

test("ativar: não cria conta numa oficina cadastrada nem no piloto depois que há contas", async () => {
  const { req, sqlite } = ctx();
  const a = await oficina(req);
  // Uma oficina com conta: 404, e a conta dela segue intacta.
  const tomar = await req(`/api/auth/ativar?tenant=${a.tenant}`, post({ email: "atacante@x.test", senha: "senha123", nome: "Atacante" }));
  assert.equal(tomar.res.status, 404, tomar.text);
  // Uma oficina com segredo de dono mas sem conta (resto antigo): 404.
  sqlite.prepare("DELETE FROM tenant_contas WHERE tenant_id = ?").run(a.tenant);
  const semConta = await req(`/api/auth/ativar?tenant=${a.tenant}`, post({ email: "atacante@x.test", senha: "senha123", nome: "Atacante" }));
  assert.equal(semConta.res.status, 404, semConta.text);
  // O piloto, com outras oficinas no banco: 404.
  const piloto = await req("/api/auth/ativar", post({ email: "atacante@x.test", senha: "senha123", nome: "Atacante" }));
  assert.equal(piloto.res.status, 404, piloto.text);
  const conta = sqlite.prepare("SELECT COUNT(*) as n FROM tenant_contas WHERE email = 'atacante@x.test'").get() as { n: number };
  assert.equal(conta.n, 0);
});

test("ativar: na instalação nova cria a primeira conta do piloto uma vez só", async () => {
  const { req } = ctx();
  const primeira = await req("/api/auth/ativar", post({ email: "tales@oficina.test", senha: "senha123", nome: "Oficina Piloto" }));
  assert.equal(primeira.res.status, 201, primeira.text);
  assert.equal(primeira.body.tenant, "default");
  const resumo = await req("/api/owner/resumo", undefined, { authorization: `Bearer ${primeira.body.token}` });
  assert.equal(resumo.res.status, 200);
  const segunda = await req("/api/auth/ativar", post({ email: "outro@oficina.test", senha: "senha123", nome: "Outro" }));
  assert.equal(segunda.res.status, 404, segunda.text);
});

test("cadastro: um slug com resto de segredo de dono não herda esse segredo", async () => {
  const { req, sqlite } = ctx();
  // Antes da correção, /ativar?tenant=<slug> deixava owner_auth + conta num
  // slug ainda sem oficina. Quem cadastrasse esse slug depois herdaria o acesso.
  sqlite.prepare("INSERT INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES ('oficina-alvo', '', 'segredo-do-atacante')").run();
  const r = await req("/api/auth/cadastro", post({ email: "vitima@oficina.test", senha: "senha123", nome: "Oficina Alvo", slug: "oficina-alvo" }));
  assert.equal(r.res.status, 409, r.text);
  const auto = await req("/api/auth/cadastro", post({ email: "vitima@oficina.test", senha: "senha123", nome: "Oficina Alvo" }));
  assert.equal(auto.res.status, 201, auto.text);
  assert.notEqual(auto.body.tenant, "oficina-alvo");
  const forjado = await signOwnerToken("segredo-do-atacante", "oficina-alvo");
  const leitura = await req("/api/owner/resumo", undefined, { authorization: `Bearer ${forjado}`, "x-facin-tenant": String(auto.body.tenant) });
  assert.equal(leitura.res.status, 401);
});

// ── Sem modo aberto (C3) ───────────────────────────────────────────

test("sem token: 401 mesmo numa instalação sem nenhum PIN nem conta", async () => {
  const { req } = ctx();
  for (const path of ["/api/owner/resumo", "/api/orders", "/api/clients", "/api/owner/configuracoes", "/api/auth/me"]) {
    const r = await req(path);
    assert.equal(r.res.status, 401, path);
  }
  const pinCriar = await req("/api/auth/pin/criar", post({ pin: "1234" }));
  assert.equal(pinCriar.res.status, 401);
});

// ── Limite de tentativas e PBKDF2 (A1) ─────────────────────────────

test("PIN: 5 erros bloqueiam com 429, até com o PIN certo e de outro IP", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  await criarPin(req, a.auth, "4826");
  for (let i = 0; i < 5; i++) {
    const r = await req("/api/auth/pin", post({ email: a.email, pin: "0000" }));
    assert.equal(r.res.status, 401, `tentativa ${i + 1}`);
  }
  const bloqueado = await req("/api/auth/pin", post({ email: a.email, pin: "4826" }));
  assert.equal(bloqueado.res.status, 429, bloqueado.text);
  assert.match(String(bloqueado.body.error), /tentativas|minuto/i);
  // O mesmo tenant por ?tenant= também está bloqueado.
  const porTenant = await req(`/api/auth/pin?tenant=${a.tenant}`, post({ pin: "4826" }));
  assert.equal(porTenant.res.status, 429);
});

test("recuperar: 5 PINs errados bloqueiam, e contam no mesmo limite do login por PIN", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  await criarPin(req, a.auth, "4826");
  for (let i = 0; i < 5; i++) {
    const r = await req("/api/auth/recuperar", post({ email: a.email, pin: "1111", senha_nova: "invasor123" }));
    assert.equal(r.res.status, 401, `tentativa ${i + 1}`);
  }
  const certo = await req("/api/auth/recuperar", post({ email: a.email, pin: "4826", senha_nova: "invasor123" }));
  assert.equal(certo.res.status, 429, certo.text);
  const pin = await req("/api/auth/pin", post({ email: a.email, pin: "4826" }));
  assert.equal(pin.res.status, 429, "o login por PIN da mesma oficina também fica bloqueado");
  const login = await req("/api/auth/login", post({ email: a.email, senha: "senha123" }));
  assert.equal(login.res.status, 429, "e o e-mail também");
});

test("recuperar: o PIN de uma oficina não troca a senha de outra", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  const b = await oficina(req);
  await criarPin(req, a.auth, "4826");
  await criarPin(req, b.auth, "9157");
  // E-mail de B com o PIN de A, até mandando o tenant de A no pedido.
  const r = await req(`/api/auth/recuperar?tenant=${a.tenant}`, post({ email: b.email, pin: "4826", senha_nova: "invasor123" }), { "x-facin-tenant": a.tenant });
  assert.equal(r.res.status, 401, r.text);
  const loginB = await req("/api/auth/login", post({ email: b.email, senha: "senha123" }));
  assert.equal(loginB.res.status, 200, "a senha de B não mudou");
  // Com o PIN certo, o token devolvido é da oficina dona do e-mail.
  const ok = await req(`/api/auth/recuperar?tenant=${a.tenant}`, post({ email: b.email, pin: "9157", senha_nova: "novasenha" }));
  assert.equal(ok.res.status, 200, ok.text);
  assert.equal(ok.body.tenant, b.tenant);
});

test("login por senha: 5 erros por e-mail dão 429", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  for (let i = 0; i < 5; i++) {
    const r = await req("/api/auth/login", post({ email: a.email, senha: "errada99" }));
    assert.equal(r.res.status, 401);
  }
  const certo = await req("/api/auth/login", post({ email: a.email, senha: "senha123" }));
  assert.equal(certo.res.status, 429);
});

test("cadastro: 5 por IP por hora; o sexto dá 429", async () => {
  const { req } = ctx();
  const ip = { "cf-connecting-ip": "203.0.113.9" };
  for (let i = 0; i < 5; i++) {
    const r = await req("/api/auth/cadastro", post({ email: `massa${i}@x.test`, senha: "senha123", nome: `Massa ${i}` }), ip);
    assert.equal(r.res.status, 201, r.text);
  }
  const sexto = await req("/api/auth/cadastro", post({ email: "massa9@x.test", senha: "senha123", nome: "Massa 9" }), ip);
  assert.equal(sexto.res.status, 429);
  const ativar = await req("/api/auth/ativar", post({ email: "massa10@x.test", senha: "senha123", nome: "Massa" }), ip);
  assert.equal(ativar.res.status, 429);
});

test("senha e PIN em PBKDF2; hash antigo é refeito no login certo", async () => {
  const { req, sqlite } = ctx();
  const a = await oficina(req);
  await criarPin(req, a.auth, "4826");
  const conta = sqlite.prepare("SELECT senha_hash FROM tenant_contas WHERE email = ?").get(a.email) as { senha_hash: string };
  assert.match(conta.senha_hash, /^pbkdf2\$/);
  const pin = sqlite.prepare("SELECT pin_hash FROM owner_auth WHERE tenant_id = ?").get(a.tenant) as { pin_hash: string };
  assert.match(pin.pin_hash, /^pbkdf2\$/);
  // Hash no formato antigo (sal$sha256): entra e vira PBKDF2.
  const sal = "00112233445566778899aabbccddeeff";
  const legado = `${sal}$${createHashHex(`${sal}:senha123`)}`;
  sqlite.prepare("UPDATE tenant_contas SET senha_hash = ? WHERE email = ?").run(legado, a.email);
  const login = await req("/api/auth/login", post({ email: a.email, senha: "senha123" }));
  assert.equal(login.res.status, 200, login.text);
  const depois = sqlite.prepare("SELECT senha_hash FROM tenant_contas WHERE email = ?").get(a.email) as { senha_hash: string };
  assert.match(depois.senha_hash, /^pbkdf2\$/);
});

import { createHash } from "node:crypto";
function createHashHex(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

// ── Plano pago só pelo thelinkpays ou suporte (A3) ─────────────────

test("plano: o dono não se coloca no pago nem compra usuário extra", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  for (const acao of ["pago", "equipe", "avulso", "anual", "extra"]) {
    const r = await req("/api/owner/plano", post({ acao }), a.auth);
    assert.equal(r.res.status, 403, acao);
  }
  const estado = await req("/api/owner/plano", undefined, a.auth);
  assert.equal(estado.body.plano, "gratis");
  assert.equal(Number(estado.body.usuarios_extras ?? 0), 0);
  const gratis = await req("/api/owner/plano", post({ acao: "gratis" }), a.auth);
  assert.equal(gratis.res.status, 200);
});

test("plano: rota do suporte exige o segredo e fica desligada sem ele", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  const sem = await req(`/api/suporte/plano?tenant=${a.tenant}`, post({ acao: "pago" }));
  assert.equal(sem.res.status, 401);
  const errado = await req(`/api/suporte/plano?tenant=${a.tenant}`, post({ acao: "pago" }), { "x-facin-suporte": "chute" });
  assert.equal(errado.res.status, 401);
  const comToken = await req(`/api/suporte/plano?tenant=${a.tenant}`, post({ acao: "pago" }), { ...a.auth });
  assert.equal(comToken.res.status, 401, "o token do dono não serve na rota do suporte");
  const inexistente = await req("/api/suporte/plano?tenant=nao-existe", post({ acao: "pago" }), { "x-facin-suporte": SUPORTE });
  assert.equal(inexistente.res.status, 404);
  const ok = await req(`/api/suporte/plano?tenant=${a.tenant}`, post({ acao: "pago" }), { "x-facin-suporte": SUPORTE });
  assert.equal(ok.res.status, 200, ok.text);
  assert.equal(ok.body.plano, "pago");

  const desligado = ctx({ FACIN_SUPORTE_TOKEN: "" });
  const b = await oficina(desligado.req);
  const r = await desligado.req(`/api/suporte/plano?tenant=${b.tenant}`, post({ acao: "pago" }), { "x-facin-suporte": "" });
  assert.equal(r.res.status, 503);
});

// ── Isolamento de tenant (A4) ──────────────────────────────────────

test("isolamento: mecânico e cliente de outra oficina não entram por id no body", async () => {
  const { req, sqlite } = ctx();
  const a = await oficina(req, "Oficina A");
  const b = await oficina(req, "Oficina B");
  sqlite.prepare("UPDATE mechanics SET name = 'Mecânico Secreto de B' WHERE tenant_id = ?").run(b.tenant);
  const mecB = sqlite.prepare("SELECT id, name FROM mechanics WHERE tenant_id = ? ORDER BY id LIMIT 1").get(b.tenant) as { id: number; name: string };
  const cliB = await req("/api/clients", post({ name: "Cliente Secreto de B", phone: "(11) 97777-0000" }), b.auth);
  assert.equal(cliB.res.status, 201, cliB.text);

  const dia = diaUtil();
  const servA = sqlite.prepare("SELECT id FROM services WHERE tenant_id = ? ORDER BY id LIMIT 1").get(a.tenant) as { id: number };
  const os = await req("/api/orders", post({
    nome: "Cliente A", telefone: "(81) 98888-1234", placa: "AAA1A11", servico_ids: [servA.id], data: dia, horario: "09:00",
  }), a.auth);
  assert.equal(os.res.status, 201, os.text);

  const patch = await req(`/api/orders/${os.body.order.id}`, { method: "PATCH", body: JSON.stringify({ mechanic_id: mecB.id }) }, a.auth);
  assert.equal(patch.res.status, 400, patch.text);
  const detalhe = await req(`/api/orders/${os.body.order.id}`, undefined, a.auth);
  assert.notEqual(detalhe.body.order.mechanic_name, mecB.name);
  assert.notEqual(detalhe.body.order.mechanic_id, mecB.id);

  const veiculo = await req("/api/vehicles", post({ client_id: cliB.body.client.id, plate: "BBB2B22" }), a.auth);
  assert.equal(veiculo.res.status, 400, veiculo.text);
  const meuCliente = await req("/api/clients", post({ name: "Cliente de A" }), a.auth);
  const v = await req("/api/vehicles", post({ client_id: meuCliente.body.client.id, plate: "CCC3C33" }), a.auth);
  assert.equal(v.res.status, 201, v.text);
  const troca = await req(`/api/vehicles/${v.body.vehicle.id}`, { method: "PATCH", body: JSON.stringify({ client_id: cliB.body.client.id }) }, a.auth);
  assert.equal(troca.res.status, 400, troca.text);
});

test("isolamento: JOIN não traz o nome do mecânico de outra oficina mesmo com id gravado direto", async () => {
  const { req, sqlite } = ctx();
  const a = await oficina(req, "Oficina A");
  const b = await oficina(req, "Oficina B");
  sqlite.prepare("UPDATE mechanics SET name = 'Mecânico Secreto de B' WHERE tenant_id = ?").run(b.tenant);
  const mecB = sqlite.prepare("SELECT id FROM mechanics WHERE tenant_id = ? ORDER BY id LIMIT 1").get(b.tenant) as { id: number };
  const servA = sqlite.prepare("SELECT id FROM services WHERE tenant_id = ? ORDER BY id LIMIT 1").get(a.tenant) as { id: number };
  const dia = diaUtil();
  const os = await req("/api/orders", post({
    nome: "Cliente A", telefone: "(81) 98888-1234", placa: "AAA1A11", servico_ids: [servA.id], data: dia, horario: "10:00",
  }), a.auth);
  assert.equal(os.res.status, 201, os.text);
  // Dado antigo, gravado antes da validação.
  sqlite.prepare("UPDATE orders SET mechanic_id = ? WHERE id = ?").run(mecB.id, os.body.order.id);
  const detalhe = await req(`/api/orders/${os.body.order.id}`, undefined, a.auth);
  assert.equal(detalhe.body.order.mechanic_name, null);
  const lista = await req(`/api/orders?data=${dia}`, undefined, a.auth);
  assert.ok(!lista.text.includes("Secreto de B"));
});

// ── Rota pública não vaza dados de clientes (C4) ───────────────────

test("agenda pública: conflito não mostra o nome do cliente que está no horário", async () => {
  const { req, sqlite } = ctx();
  const a = await oficina(req);
  const mec = sqlite.prepare("SELECT id FROM mechanics WHERE tenant_id = ? ORDER BY id LIMIT 1").get(a.tenant) as { id: number };
  const serv = sqlite.prepare("SELECT id FROM services WHERE tenant_id = ? ORDER BY id LIMIT 1").get(a.tenant) as { id: number };
  const dia = diaUtil();
  const marcar = (nome: string, placa: string) => req("/api/public/agendamentos", post({
    slug: a.slug, nome, telefone: "(81) 98888-1234", placa, servico_ids: [serv.id], mecanico_id: mec.id, data: dia, horario: "11:00",
  }));
  const primeiro = await marcar("Joana Confidencial", "JOA1N23");
  assert.equal(primeiro.res.status, 201, primeiro.text);
  const segundo = await marcar("Curioso", "CUR1O23");
  assert.equal(segundo.res.status, 409);
  assert.ok(!segundo.text.includes("Joana"), segundo.text);
  // O painel do dono continua vendo quem está no horário.
  const painel = await req("/api/orders", post({
    nome: "Outro", telefone: "(81) 98888-4321", placa: "OUT1R23", servico_ids: [serv.id], mecanico_id: mec.id, data: dia, horario: "11:00",
  }), a.auth);
  assert.equal(painel.res.status, 409);
  assert.ok(painel.text.includes("Joana"));
});

// ── Pix, WhatsApp e nome por oficina (item 9) ──────────────────────

test("Pix: oficina sem chave não recebe o Pix do Worker; o piloto recebe; chave inválida é recusada", async () => {
  const env = { FACIN_PIX_CHAVE: "pix-do-worker@facin.test", FACIN_WHATSAPP: "81999990000", FACIN_SHOP_NAME: "Oficina do Worker" };
  const { req, sqlite } = ctx(env);
  const a = await oficina(req);
  const serv = sqlite.prepare("SELECT id FROM services WHERE tenant_id = ? ORDER BY id LIMIT 1").get(a.tenant) as { id: number };
  const dia = diaUtil();
  const marcar = (extra: Record<string, unknown>, horario: string) => req("/api/public/agendamentos", post({
    nome: "Cliente", telefone: "(81) 98888-1234", placa: "PIX1A23", servico_ids: [serv.id], data: dia, horario, ...extra,
  }));
  const semPix = await marcar({ slug: a.slug }, "09:00");
  assert.equal(semPix.res.status, 201, semPix.text);
  assert.equal(semPix.body.pix, null);
  assert.equal(semPix.body.whatsapp, "");
  assert.ok(!semPix.text.includes("pix-do-worker"));
  assert.ok(!semPix.text.includes("Oficina do Worker"));

  const invalida = await req("/api/owner/configuracoes", { method: "PUT", body: JSON.stringify({ pix_chave: "não é chave" }) }, a.auth);
  assert.equal(invalida.res.status, 400);
  const salva = await req("/api/owner/configuracoes", { method: "PUT", body: JSON.stringify({ pix_chave: "pix@oficina-a.test", pix_nome: "Oficina A", pix_cidade: "Recife" }) }, a.auth);
  assert.equal(salva.res.status, 200, salva.text);
  const comPix = await marcar({ slug: a.slug }, "10:00");
  assert.ok(String(comPix.body.pix).includes("pix@oficina-a.test"));

  const servPiloto = sqlite.prepare("SELECT id FROM services WHERE tenant_id = 'default' ORDER BY id LIMIT 1").get() as { id: number };
  const piloto = await req("/api/public/agendamentos", post({
    nome: "Cliente", telefone: "(81) 98888-1234", placa: "PIL1A23", servico_ids: [servPiloto.id], data: dia, horario: "09:00",
  }));
  assert.equal(piloto.res.status, 201, piloto.text);
  assert.ok(String(piloto.body.pix).includes("pix-do-worker@facin.test"));
});

// ── Identificadores sem colisão (item 10) ──────────────────────────

test("identificadores: OS criadas ao mesmo tempo e em oficinas diferentes nunca repetem", async () => {
  const { req, sqlite } = ctx();
  const a = await oficina(req, "Oficina A");
  const b = await oficina(req, "Oficina B");
  const dia = diaUtil();
  const servDe = (t: string) => (sqlite.prepare("SELECT id FROM services WHERE tenant_id = ? ORDER BY id LIMIT 1").get(t) as { id: number }).id;
  const abrir = (o: typeof a, i: number) => req("/api/orders", post({
    nome: `Cliente ${i}`, telefone: `(81) 98888-12${String(i).padStart(2, "0")}`, placa: `ABC${i}D2${i % 10}`,
    servico_ids: [servDe(o.tenant)], data: dia, horario: `${String(8 + i).padStart(2, "0")}:00`,
  }), o.auth);
  const resultados = await Promise.all([0, 1, 2, 3, 4].flatMap((i) => [abrir(a, i), abrir(b, i)]));
  for (const r of resultados) assert.equal(r.res.status, 201, r.text);
  const ids = resultados.map((r) => String(r.body.order.identifier));
  assert.equal(new Set(ids).size, ids.length, ids.join(","));
});

test("identificadores: o contador é atômico mesmo com chamadas simultâneas", async () => {
  const { db } = ctx();
  bindDatabase(db);
  await db.run("INSERT OR IGNORE INTO _meta (key, value) VALUES ('order_counter', '0')");
  const ids = await Promise.all(Array.from({ length: 8 }, (_, i) => nextOrderIdentifier(i % 2 ? "a" : "b")));
  assert.equal(new Set(ids).size, ids.length, ids.join(","));
});

// ── Troca de endereço (item 11) ────────────────────────────────────

test("slug: troca uma vez, só antes do pago, e a página nova abre a mesma oficina", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  const b = await oficina(req);
  const ocupado = await req("/api/owner/slug", post({ slug: b.slug }), a.auth);
  assert.equal(ocupado.res.status, 409);
  const troca = await req("/api/owner/slug", post({ slug: "endereco-novo" }), a.auth);
  assert.equal(troca.res.status, 200, troca.text);
  const pagina = await req("/api/public/oficina/endereco-novo");
  assert.equal(pagina.body.encontrada, true);
  const auth = { authorization: `Bearer ${troca.body.token}` };
  const deNovo = await req("/api/owner/slug", post({ slug: "outro-endereco" }), auth);
  assert.equal(deNovo.res.status, 403);

  await req(`/api/suporte/plano?tenant=${b.tenant}`, post({ acao: "pago" }), { "x-facin-suporte": SUPORTE });
  const pago = await req("/api/owner/slug", post({ slug: "b-novo" }), b.auth);
  assert.equal(pago.res.status, 403);
});

test("slug: sem linha em tenants, a troca é recusada", async () => {
  const { req, sqlite } = ctx();
  const headers = await comoDono(sqlite, "/api/owner/slug?tenant=fantasma", { "x-facin-tenant": "fantasma" });
  const r = await req("/api/owner/slug", post({ slug: "fantasma-novo" }), headers);
  assert.equal(r.res.status, 403, r.text);
});
