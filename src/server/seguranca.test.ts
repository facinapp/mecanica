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

/**
 * `lento`: cada chamada ao banco espera uma volta do event loop, como o D1
 * de verdade (rede). Sem isso o SQLite em memória responde na hora e dois
 * pedidos em paralelo nunca se intercalam entre a leitura e a escrita.
 */
function ctx(extraEnv: Record<string, unknown> = {}, opts: { lento?: boolean } = {}) {
  const base = makeTestDb();
  const sqlite = base.sqlite;
  const volta = () => new Promise<void>((r) => setImmediate(r));
  const db: typeof base.db = opts.lento
    ? {
        all: async (sql, params) => { await volta(); return base.db.all(sql, params); },
        get: async (sql, params) => { await volta(); return base.db.get(sql, params); },
        run: async (sql, params) => { await volta(); return base.db.run(sql, params); },
        exec: async (sql) => { await volta(); return base.db.exec(sql); },
      } as typeof base.db
    : base.db;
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

/** Cria o PIN (pede a senha) e troca o `auth` pelo token novo: o antigo morre. */
async function criarPin(req: Req, auth: Record<string, string>, pin: string) {
  const r = await req("/api/auth/pin/criar", post({ pin, senha_atual: "senha123" }), auth);
  assert.equal(r.res.status, 200, r.text);
  auth.authorization = `Bearer ${r.body.token}`;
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

test("ativar: na instalação nova, sem o segredo do suporte, o visitante não vira dono do piloto", async () => {
  const { req, sqlite } = ctx();
  const anonimo = await req("/api/auth/ativar", post({ email: "visitante@x.test", senha: "senha123", nome: "Visitante" }));
  assert.equal(anonimo.res.status, 404, anonimo.text);
  assert.equal(anonimo.body.token, undefined);
  const errado = await req("/api/auth/ativar", post({ email: "visitante@x.test", senha: "senha123", nome: "Visitante" }), { "x-facin-suporte": "chute" });
  assert.equal(errado.res.status, 404, errado.text);
  const n = sqlite.prepare("SELECT COUNT(*) as n FROM tenant_contas").get() as { n: number };
  assert.equal(n.n, 0);
});

test("ativar: na instalação nova o suporte cria a primeira conta do piloto uma vez só", async () => {
  const { req } = ctx();
  const primeira = await req("/api/auth/ativar", post({ email: "tales@oficina.test", senha: "senha123", nome: "Oficina Piloto" }), { "x-facin-suporte": SUPORTE });
  assert.equal(primeira.res.status, 201, primeira.text);
  assert.equal(primeira.body.tenant, "default");
  const resumo = await req("/api/owner/resumo", undefined, { authorization: `Bearer ${primeira.body.token}` });
  assert.equal(resumo.res.status, 200);
  const segunda = await req("/api/auth/ativar", post({ email: "outro@oficina.test", senha: "senha123", nome: "Outro" }), { "x-facin-suporte": SUPORTE });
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
  await criarPin(req, a.auth, "482611");
  for (let i = 0; i < 5; i++) {
    const r = await req("/api/auth/pin", post({ email: a.email, pin: "000000" }));
    assert.equal(r.res.status, 401, `tentativa ${i + 1}`);
  }
  const bloqueado = await req("/api/auth/pin", post({ email: a.email, pin: "482611" }));
  assert.equal(bloqueado.res.status, 429, bloqueado.text);
  assert.match(String(bloqueado.body.error), /tentativas|minuto/i);
  // O mesmo tenant por ?tenant= também está bloqueado.
  const porTenant = await req(`/api/auth/pin?tenant=${a.tenant}`, post({ pin: "482611" }));
  assert.equal(porTenant.res.status, 429);
});

test("recuperar: 5 PINs errados bloqueiam, e contam no mesmo limite do login por PIN", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  await criarPin(req, a.auth, "482611");
  for (let i = 0; i < 5; i++) {
    const r = await req("/api/auth/recuperar", post({ email: a.email, pin: "111100", senha_nova: "invasor123" }));
    assert.equal(r.res.status, 401, `tentativa ${i + 1}`);
  }
  const certo = await req("/api/auth/recuperar", post({ email: a.email, pin: "482611", senha_nova: "invasor123" }));
  assert.equal(certo.res.status, 429, certo.text);
  const pin = await req("/api/auth/pin", post({ email: a.email, pin: "482611" }));
  assert.equal(pin.res.status, 429, "o login por PIN da mesma oficina também fica bloqueado");
  const login = await req("/api/auth/login", post({ email: a.email, senha: "senha123" }));
  assert.equal(login.res.status, 429, "e o e-mail também");
});

test("recuperar: o PIN de uma oficina não troca a senha de outra", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  const b = await oficina(req);
  await criarPin(req, a.auth, "482611");
  await criarPin(req, b.auth, "915722");
  // E-mail de B com o PIN de A, até mandando o tenant de A no pedido.
  const r = await req(`/api/auth/recuperar?tenant=${a.tenant}`, post({ email: b.email, pin: "482611", senha_nova: "invasor123" }), { "x-facin-tenant": a.tenant });
  assert.equal(r.res.status, 401, r.text);
  const loginB = await req("/api/auth/login", post({ email: b.email, senha: "senha123" }));
  assert.equal(loginB.res.status, 200, "a senha de B não mudou");
  // Com o PIN certo, o token devolvido é da oficina dona do e-mail.
  const ok = await req(`/api/auth/recuperar?tenant=${a.tenant}`, post({ email: b.email, pin: "915722", senha_nova: "novasenha" }));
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
  await criarPin(req, a.auth, "482611");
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

// ── Rodada 2 (revisão independente) ────────────────────────────────

/** Oficina antiga: dados e segredo de dono, sem linha em `tenants`. */
function orfa(sqlite: ReturnType<typeof ctx>["sqlite"], tenant: string, comDono = true) {
  if (comDono) {
    sqlite.prepare("INSERT INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES (?, '', ?)").run(tenant, `segredo-${tenant}`);
  }
  sqlite.prepare("INSERT INTO clients (tenant_id, name, email, phone) VALUES (?, 'Cliente Antigo', '', '81999990000')").run(tenant);
}

function clientesDe(sqlite: ReturnType<typeof ctx>["sqlite"], tenant: string): number {
  return (sqlite.prepare("SELECT COUNT(*) as n FROM clients WHERE tenant_id = ?").get(tenant) as { n: number }).n;
}

test("B1: troca de endereço para o slug de uma oficina antiga sem linha em tenants dá 409 e não mexe nos dados", async () => {
  const { req, sqlite } = ctx();
  orfa(sqlite, "oficina-antiga");
  orfa(sqlite, "so-dados", false);
  const a = await oficina(req);
  for (const alvo of ["oficina-antiga", "so-dados"]) {
    const r = await req("/api/owner/slug", post({ slug: alvo }), a.auth);
    assert.equal(r.res.status, 409, `${alvo}: ${r.text}`);
    assert.equal(clientesDe(sqlite, alvo), 1, `${alvo}: dados intactos`);
  }
  const dono = sqlite.prepare("SELECT jwt_secret FROM owner_auth WHERE tenant_id = 'oficina-antiga'").get() as { jwt_secret: string };
  assert.equal(dono.jwt_secret, "segredo-oficina-antiga");
  const pagina = await req("/api/public/oficina/so-dados");
  assert.equal(pagina.res.status, 404, "o endereço não passou para a oficina nova");
});

test("B1: cadastro com o slug de uma oficina antiga (só com dados ou com dono) dá 409 e não herda nada", async () => {
  const { req, sqlite } = ctx();
  orfa(sqlite, "oficina-antiga");
  orfa(sqlite, "so-dados", false);
  for (const alvo of ["oficina-antiga", "so-dados"]) {
    const r = await req("/api/auth/cadastro", post({ email: `novo-${alvo}@x.test`, senha: "senha123", nome: "Nova", slug: alvo }));
    assert.equal(r.res.status, 409, `${alvo}: ${r.text}`);
    assert.equal(r.body.token, undefined);
    assert.equal(clientesDe(sqlite, alvo), 1);
  }
  // Sem slug pedido, o nome que cairia no slug da antiga ganha sufixo.
  const auto = await req("/api/auth/cadastro", post({ email: "auto@x.test", senha: "senha123", nome: "So Dados" }));
  assert.equal(auto.res.status, 201, auto.text);
  assert.notEqual(auto.body.tenant, "so-dados");
});

test("B1: só linhas preguiçosas do plano grátis não ocupam o endereço; plano pago ocupa", async () => {
  const { req, sqlite } = ctx();
  sqlite.prepare("INSERT INTO tenant_plano (tenant_id) VALUES ('preguicosa')").run();
  sqlite.prepare("INSERT INTO uso_mensal (tenant_id, mes, quantidade) VALUES ('preguicosa', '2026-12', 3)").run();
  const r = await req("/api/auth/cadastro", post({ email: "p@x.test", senha: "senha123", nome: "Preguiçosa", slug: "preguicosa" }));
  assert.equal(r.res.status, 201, r.text);
  const uso = sqlite.prepare("SELECT COUNT(*) as n FROM uso_mensal WHERE tenant_id = 'preguicosa'").get() as { n: number };
  assert.equal(uso.n, 0, "o uso de antes não passou para a oficina nova");
  sqlite.prepare("INSERT INTO tenant_plano (tenant_id, plano) VALUES ('paga-antiga', 'pago')").run();
  const pago = await req("/api/auth/cadastro", post({ email: "q@x.test", senha: "senha123", nome: "Paga", slug: "paga-antiga" }));
  assert.equal(pago.res.status, 409, pago.text);
});

test("limite: 30 PINs errados em paralelo deixam passar no máximo 5", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  await criarPin(req, a.auth, "482611");
  const rs = await Promise.all(Array.from({ length: 30 }, () => req("/api/auth/pin", post({ email: a.email, pin: "000000" }))));
  const passaram = rs.filter((r) => r.res.status !== 429).length;
  assert.ok(passaram <= 5, `${passaram} passaram`);
  const certo = await req("/api/auth/pin", post({ email: a.email, pin: "482611" }));
  assert.equal(certo.res.status, 429);
});

test("limite: /recuperar numa oficina sem PIN conta a tentativa e responde igual a PIN errado", async () => {
  const { req, sqlite } = ctx();
  const a = await oficina(req);
  const r = await req("/api/auth/recuperar", post({ email: a.email, pin: "123456", senha_nova: "invasor123" }));
  assert.equal(r.res.status, 401, r.text);
  const n = sqlite.prepare("SELECT COUNT(*) as n FROM tentativas_login WHERE chave = ?").get(`senha:${a.email}`) as { n: number };
  assert.equal(n.n, 1);
  const status = await req(`/api/auth/status?tenant=${a.tenant}`);
  assert.equal(status.body.tem_pin, undefined, "/status não diz quem tem PIN");
});

test("M1: trocar ou recuperar a senha derruba os tokens antigos", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  const roubado = { ...a.auth };
  const troca = await req("/api/auth/senha", post({ senha_atual: "senha123", senha_nova: "senha456" }), a.auth);
  assert.equal(troca.res.status, 200, troca.text);
  assert.equal((await req("/api/owner/resumo", undefined, roubado)).res.status, 401, "token antigo morreu");
  const novo = { authorization: `Bearer ${troca.body.token}` };
  assert.equal((await req("/api/owner/resumo", undefined, novo)).res.status, 200);

  const volta = await req("/api/auth/senha", post({ senha_atual: "senha456", senha_nova: "senha123" }), novo);
  assert.equal(volta.res.status, 200, volta.text);
  await criarPin(req, { authorization: `Bearer ${volta.body.token}` }, "482611");
  const login = await req("/api/auth/login", post({ email: a.email, senha: "senha123" }));
  const antes = { authorization: `Bearer ${login.body.token}` };
  const rec = await req("/api/auth/recuperar", post({ email: a.email, pin: "482611", senha_nova: "senha789" }));
  assert.equal(rec.res.status, 200, rec.text);
  assert.equal((await req("/api/owner/resumo", undefined, antes)).res.status, 401, "recuperar também derruba");
  assert.equal((await req("/api/owner/resumo", undefined, { authorization: `Bearer ${rec.body.token}` })).res.status, 200);
});

test("M1: senha atual errada em /senha tem limite", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  for (let i = 0; i < 5; i++) {
    const r = await req("/api/auth/senha", post({ senha_atual: "errada99", senha_nova: "senha456" }), a.auth);
    assert.equal(r.res.status, 401);
  }
  const r = await req("/api/auth/senha", post({ senha_atual: "senha123", senha_nova: "senha456" }), a.auth);
  assert.equal(r.res.status, 429);
});

test("M2: token roubado sem a senha não cria nem troca o PIN; o dono troca o PIN com a senha", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  const semSenha = await req("/api/auth/pin/criar", post({ pin: "482611" }), a.auth);
  assert.equal(semSenha.res.status, 401, semSenha.text);
  const curto = await req("/api/auth/pin/criar", post({ pin: "4826", senha_atual: "senha123" }), a.auth);
  assert.equal(curto.res.status, 400, "PIN novo tem pelo menos 6 números");
  await criarPin(req, a.auth, "482611");
  const trocaSemSenha = await req("/api/auth/pin/trocar", post({ pin: "999999", senha_atual: "chute123" }), a.auth);
  assert.equal(trocaSemSenha.res.status, 401);
  const antigo = { ...a.auth };
  const troca = await req("/api/auth/pin/trocar", post({ pin: "731905", senha_atual: "senha123" }), a.auth);
  assert.equal(troca.res.status, 200, troca.text);
  assert.equal((await req("/api/owner/resumo", undefined, antigo)).res.status, 401, "trocar o PIN derruba tokens antigos");
  assert.equal((await req("/api/auth/pin", post({ email: a.email, pin: "482611" }))).res.status, 401, "PIN velho não entra");
  assert.equal((await req("/api/auth/pin", post({ email: a.email, pin: "731905" }))).res.status, 200);
});

test("PIN antigo de 4 números continua entrando", async () => {
  const { req, sqlite } = ctx();
  const a = await oficina(req);
  const { hashPin } = await import("./core/cripto.ts");
  sqlite.prepare("UPDATE owner_auth SET pin_hash = ? WHERE tenant_id = ?").run(await hashPin("4826"), a.tenant);
  const r = await req("/api/auth/pin", post({ email: a.email, pin: "4826" }));
  assert.equal(r.res.status, 200, r.text);
});

async function agendarPublico(req: Req, slug: string, i: number, headers: Record<string, string> = {}) {
  const servicos = await req(`/api/public/servicos?slug=${slug}`);
  return req("/api/public/agendamentos", post({
    slug,
    nome: `Cliente ${i}`,
    telefone: `(81) 98888-${String(1000 + i)}`,
    placa: `PUB${i % 10}A${String(10 + i).slice(-2)}`,
    servico_ids: [servicos.body.servicos[0].id],
    data: diaAberto(Math.floor(i / 10)),
    horario: `${String(8 + (i % 10)).padStart(2, "0")}:00`,
  }), headers);
}

/** O n-ésimo dia aberto a partir de `diaUtil()` (pula o domingo). */
function diaAberto(n: number): string {
  let dia = diaUtil();
  for (let k = 0; k < n; k++) {
    dia = addDaysISO(dia, 1);
    while (weekdayIndex(dia) === 0) dia = addDaysISO(dia, 1);
  }
  return dia;
}

test("A1: agenda pública tem limite por IP e não gasta a cota do grátis até o dono aceitar", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  const ip = { "cf-connecting-ip": "198.51.100.7" };
  // LIMITE_PUBLICO do núcleo: 30 por hora por IP em cada oficina.
  for (let i = 0; i < 30; i++) {
    const r = await agendarPublico(req, a.slug, i, ip);
    assert.equal(r.res.status, 201, `${i}: ${r.text}`);
  }
  const passou = await agendarPublico(req, a.slug, 30, ip);
  assert.equal(passou.res.status, 429, passou.text);
  const outroIp = await agendarPublico(req, a.slug, 31, { "cf-connecting-ip": "198.51.100.8" });
  assert.equal(outroIp.res.status, 201, "o limite é por IP, não trava a oficina");

  const plano = await req("/api/owner/plano", undefined, a.auth);
  assert.equal(plano.body.uso, 0, "OS da agenda pública não conta antes do dono aceitar");
  const id = outroIp.body.order.id as number;
  const aceita = await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "em_execucao" }) }, a.auth);
  assert.equal(aceita.res.status, 200, aceita.text);
  await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "pronto" }) }, a.auth);
  assert.equal((await req("/api/owner/plano", undefined, a.auth)).body.uso, 1, "conta uma vez, quando o dono aceita");
});

test("A1: oficina que não existe responde 404 na agenda pública e nada é gravado", async () => {
  const { req, sqlite } = ctx();
  const r = await req("/api/public/agendamentos?tenant=fantasma", post({
    nome: "Fulano", telefone: "(81) 98888-0000", placa: "ABC1D23", servico_ids: [1], data: diaUtil(), horario: "09:00",
  }));
  assert.equal(r.res.status, 404, r.text);
  for (const path of ["/api/public/oficina?tenant=fantasma", "/api/public/servicos?tenant=fantasma", `/api/public/disponibilidade?tenant=fantasma&data=${diaUtil()}`]) {
    assert.equal((await req(path)).res.status, 404, path);
  }
  for (const t of ["clients", "vehicles", "orders", "tenant_plano", "uso_mensal"]) {
    const n = sqlite.prepare(`SELECT COUNT(*) as n FROM ${t} WHERE tenant_id = 'fantasma'`).get() as { n: number };
    assert.equal(n.n, 0, t);
  }
});

test("A1: oficina travada pelo plano não ganha cliente nem veículo órfão pela agenda pública", async () => {
  const { req, sqlite } = ctx();
  const a = await oficina(req);
  const mes = hojeOficina().slice(0, 7);
  sqlite.prepare("INSERT INTO uso_mensal (tenant_id, mes, quantidade) VALUES (?, ?, 99)").run(a.tenant, mes);
  sqlite.prepare("INSERT INTO tenant_plano (tenant_id, carencia_inicio, carencia_ate, carencia_mes) VALUES (?, '2000-01-01T00:00:00.000Z', '2000-01-04T00:00:00.000Z', ?)").run(a.tenant, mes);
  const antes = clientesDe(sqlite, a.tenant);
  const r = await agendarPublico(req, a.slug, 1);
  assert.equal(r.res.status, 403, r.text);
  assert.equal(clientesDe(sqlite, a.tenant), antes);
});

test("M6: CSV neutraliza fórmula e dobra aspas; datas inválidas não vão para o nome do arquivo", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  await req(`/api/suporte/plano?tenant=${a.tenant}`, post({ acao: "pago" }), { "x-facin-suporte": SUPORTE });
  const servicos = await req(`/api/public/servicos?slug=${a.slug}`);
  const dia = diaUtil();
  const os = await req("/api/orders", post({
    nome: '=HYPERLINK("http://mal.example","clique")', telefone: "(81) 98888-7777", placa: "CSV1A23",
    servico_ids: [servicos.body.servicos[0].id], data: dia, horario: "09:00",
  }), a.auth);
  assert.equal(os.res.status, 201, os.text);
  const id = os.body.order.id;
  for (const status of ["em_execucao", "pronto"]) {
    await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status }) }, a.auth);
  }
  await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "entregue", forma_pagamento: "pix" }) }, a.auth);
  const csv = await req(`/api/owner/relatorios.csv?de=${dia.slice(0, 7)}-01&ate=${addDaysISO(dia, 30)}`, undefined, a.auth);
  assert.equal(csv.res.status, 200);
  assert.match(csv.text, /"'=HYPERLINK\(""http:\/\/mal\.example"",""clique""\)"/);
  assert.doesNotMatch(csv.text, /(^|,)"=/m);
  const ruim = await req('/api/owner/relatorios.csv?de=x"%0d%0aSet-Cookie:a&ate=2026', undefined, a.auth);
  assert.match(ruim.res.headers.get("content-disposition") ?? "", /^attachment; filename="caixa-\d{4}-\d{2}-\d{2}-a-\d{4}-\d{2}-\d{2}\.csv"$/);
});

test("suporte: sem ?tenant= explícito não marca o piloto", async () => {
  const { req, sqlite } = ctx();
  const r = await req("/api/suporte/plano", post({ acao: "pago" }), { "x-facin-suporte": SUPORTE });
  assert.equal(r.res.status, 400, r.text);
  const piloto = sqlite.prepare("SELECT plano FROM tenant_plano WHERE tenant_id = 'default'").get() as { plano: string } | undefined;
  assert.notEqual(piloto?.plano, "pago");
});

test("acessos: o dono remove um acesso e o token de quem saiu para de valer", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  await req(`/api/suporte/plano?tenant=${a.tenant}`, post({ acao: "pago" }), { "x-facin-suporte": SUPORTE });
  const novo = await req("/api/owner/acessos", post({ email: `func-${a.tenant}@x.test`, senha: "senha123", nome: "Funcionário", senha_atual: "senha123" }), a.auth);
  assert.equal(novo.res.status, 201, novo.text);
  const login = await req("/api/auth/login", post({ email: `func-${a.tenant}@x.test`, senha: "senha123" }));
  const func = { authorization: `Bearer ${login.body.token}` };
  const lista = await req("/api/owner/acessos", undefined, a.auth);
  const alvo = lista.body.acessos.find((x: { email: string }) => x.email.startsWith("func-"));
  const del = await req(`/api/owner/acessos/${alvo.id}`, { method: "DELETE", body: JSON.stringify({ senha_atual: "senha123" }) }, a.auth);
  assert.equal(del.res.status, 200, del.text);
  assert.equal((await req("/api/owner/resumo", undefined, func)).res.status, 401);
  assert.equal((await req("/api/owner/resumo", undefined, { authorization: `Bearer ${del.body.token}` })).res.status, 200);
  const ultimo = lista.body.acessos.find((x: { email: string }) => x.email === a.email);
  const sozinho = await req(`/api/owner/acessos/${ultimo.id}`, { method: "DELETE", body: JSON.stringify({ senha_atual: "senha123" }) }, { authorization: `Bearer ${del.body.token}` });
  assert.equal(sozinho.res.status, 409, "a última conta não sai");
});

test("migração 005: cria a linha de tenants que falta para a oficina antiga, sem tocar no piloto", async () => {
  const { sqlite } = ctx();
  const { readFileSync } = await import("node:fs");
  orfa(sqlite, "oficina-antiga");
  sqlite.prepare("INSERT INTO tenant_contas (tenant_id, email, nome, senha_hash) VALUES ('so-conta', 'c@x.test', '', 'x')").run();
  const sql = readFileSync(new URL("./migrations/005-seguranca.sql", import.meta.url), "utf8");
  for (const linha of sql.split("\n").filter((l) => l.startsWith("INSERT"))) sqlite.exec(linha);
  const linhas = sqlite.prepare("SELECT tenant_id, slug FROM tenants WHERE tenant_id IN ('oficina-antiga', 'so-conta') ORDER BY tenant_id").all();
  assert.deepEqual(linhas.map((l: any) => [l.tenant_id, l.slug]), [["oficina-antiga", "oficina-antiga"], ["so-conta", "so-conta"]]);
});

// ── Rodada 3 (segunda revisão independente) ─────────────────────────

test("R3 limite público: erro de formulário e horário ocupado não gastam o limite do IP", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  const ip = { "cf-connecting-ip": "198.51.100.40" };
  const servicos = await req(`/api/public/servicos?slug=${a.slug}`);
  const base = { slug: a.slug, nome: "Cliente Real", telefone: "(81) 98888-4000", servico_ids: [servicos.body.servicos[0].id], data: diaUtil(), horario: "09:00" };
  for (let i = 0; i < 35; i++) {
    const r = await req("/api/public/agendamentos", post({ ...base, placa: "errada" }), ip);
    assert.equal(r.res.status, 400, `${i}: ${r.text}`);
  }
  const mecanico = (await req(`/api/public/mecanicos?slug=${a.slug}`)).body.mecanicos[0].id;
  const primeiro = await req("/api/public/agendamentos", post({ ...base, placa: "OCU1A00", mecanico_id: mecanico }), ip);
  assert.equal(primeiro.res.status, 201, primeiro.text);
  for (let i = 0; i < 35; i++) {
    const r = await req("/api/public/agendamentos", post({ ...base, placa: `OCU1A${String(10 + i)}`, mecanico_id: mecanico }), ip);
    assert.equal(r.res.status, 409, `${i}: ${r.text}`);
  }
  const certo = await req("/api/public/agendamentos", post({ ...base, placa: "CER1A23", horario: "11:00" }), ip);
  assert.equal(certo.res.status, 201, "o cliente que errou o formulário ainda agenda");
});

test("R3 cadastro: formulário inválido não gasta o limite de cadastros do IP", async () => {
  const { req } = ctx();
  const ip = { "cf-connecting-ip": "203.0.113.50" };
  for (let i = 0; i < 8; i++) {
    const r = await req("/api/auth/cadastro", post({ email: "sem-arroba", senha: "senha123", nome: "Oficina" }), ip);
    assert.equal(r.res.status, 400, r.text);
  }
  const ok = await req("/api/auth/cadastro", post({ email: "valido-r3@x.test", senha: "senha123", nome: "Oficina Válida" }), ip);
  assert.equal(ok.res.status, 201, ok.text);
});

test("R3 N2: token roubado não cria acesso nem PIN, e nenhum acesso tira a conta principal", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  await req(`/api/suporte/plano?tenant=${a.tenant}`, post({ acao: "pago" }), { "x-facin-suporte": SUPORTE });
  const atacante = { email: `atacante-${a.tenant}@x.test`, senha: "senhadoatacante", nome: "Atacante" };
  const semSenha = await req("/api/owner/acessos", post(atacante), a.auth);
  assert.equal(semSenha.res.status, 401, "criar acesso pede a senha da conta principal");
  const errada = await req("/api/owner/acessos", post({ ...atacante, senha_atual: "chute123" }), a.auth);
  assert.equal(errada.res.status, 401);

  // Um acesso legítimo (criado pelo dono) não planta o PIN nem tira o dono.
  const func = { email: `func-r3-${a.tenant}@x.test`, senha: "senhafunc1", nome: "Funcionário" };
  const criado = await req("/api/owner/acessos", post({ ...func, senha_atual: "senha123" }), a.auth);
  assert.equal(criado.res.status, 201, criado.text);
  const login = await req("/api/auth/login", post({ email: func.email, senha: func.senha }));
  const authFunc = { authorization: `Bearer ${login.body.token}` };
  const pin = await req("/api/auth/pin/criar", post({ pin: "482611", senha_atual: func.senha }), authFunc);
  assert.equal(pin.res.status, 401, "só a senha da conta principal cria o PIN");
  const lista = await req("/api/owner/acessos", undefined, authFunc);
  const dono = lista.body.acessos.find((x: { email: string }) => x.email === a.email);
  const tirar = await req(`/api/owner/acessos/${dono.id}`, { method: "DELETE", body: JSON.stringify({ senha_atual: func.senha }) }, authFunc);
  assert.equal(tirar.res.status, 401, tirar.text);
  const tirarComSenhaDono = await req(`/api/owner/acessos/${dono.id}`, { method: "DELETE", body: JSON.stringify({ senha_atual: "senha123" }) }, authFunc);
  assert.equal(tirarComSenhaDono.res.status, 409, "a conta principal não sai");
  assert.equal((await req("/api/auth/login", post({ email: a.email, senha: "senha123" }))).res.status, 200);
  // O acesso troca a própria senha.
  const propria = await req("/api/auth/senha", post({ senha_atual: func.senha, senha_nova: "novafunc12" }), authFunc);
  assert.equal(propria.res.status, 200, propria.text);
});

test("R3 N5: senha atual errada no painel não trava o login do dono", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  for (let i = 0; i < 8; i++) {
    await req("/api/auth/senha", post({ senha_atual: `chute${i}xx`, senha_nova: "qualquer1" }), a.auth);
  }
  const login = await req("/api/auth/login", post({ email: a.email, senha: "senha123" }));
  assert.equal(login.res.status, 200, login.text);
});

test("R3 PIN novo: de 6 a 8 números com isValidPinNovo; login aceita o antigo", async () => {
  const { req } = ctx();
  const a = await oficina(req);
  assert.equal((await req("/api/auth/pin/criar", post({ pin: "123456789", senha_atual: "senha123" }), a.auth)).res.status, 400);
  assert.equal((await req("/api/auth/pin/criar", post({ pin: "12345", senha_atual: "senha123" }), a.auth)).res.status, 400);
  await criarPin(req, a.auth, "1234567");
  assert.equal((await req("/api/auth/pin", post({ email: a.email, pin: "1234567" }))).res.status, 200);
});

test("R3 corrida: o mesmo horário do mesmo mecânico em paralelo vira uma OS só", async () => {
  const { req, sqlite } = ctx({}, { lento: true });
  const a = await oficina(req);
  const servicos = await req(`/api/public/servicos?slug=${a.slug}`);
  const mecanico = (await req(`/api/public/mecanicos?slug=${a.slug}`)).body.mecanicos[0].id;
  const dia = diaUtil();
  const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => req("/api/public/agendamentos", post({
    slug: a.slug, nome: `Paralelo ${i}`, telefone: `(81) 97777-10${10 + i}`, placa: `PAR${i}A1${i}`,
    servico_ids: [servicos.body.servicos[0].id], mecanico_id: mecanico, data: dia, horario: "10:00",
  }))));
  assert.equal(rs.filter((r) => r.res.status === 201).length, 1, rs.map((r) => r.res.status).join(","));
  assert.ok(rs.filter((r) => r.res.status !== 201).every((r) => r.res.status === 409));
  const n = sqlite.prepare("SELECT COUNT(*) as n FROM orders WHERE tenant_id = ? AND mechanic_id = ? AND scheduled_date = ? AND status != 'cancelado'").get(a.tenant, mecanico, dia) as { n: number };
  assert.equal(n.n, 1);
  // "Qualquer mecânico": no máximo um por mecânico.
  const qualquer = await Promise.all(Array.from({ length: 10 }, (_, i) => req("/api/public/agendamentos", post({
    slug: a.slug, nome: `Qualquer ${i}`, telefone: `(81) 97777-20${10 + i}`, placa: `QQR${i}A2${i}`,
    servico_ids: [servicos.body.servicos[0].id], data: dia, horario: "14:00",
  }))));
  const mecs = (await req(`/api/public/mecanicos?slug=${a.slug}`)).body.mecanicos.length;
  assert.equal(qualquer.filter((r) => r.res.status === 201).length, mecs);
  const dup = sqlite.prepare("SELECT mechanic_id, COUNT(*) as n FROM orders WHERE tenant_id = ? AND scheduled_date = ? AND start_time = '14:00' GROUP BY mechanic_id HAVING n > 1").all(a.tenant, dia);
  assert.equal(dup.length, 0);
});

async function osComPeca(req: Req, a: Awaited<ReturnType<typeof oficina>>, placa: string) {
  const servicos = await req(`/api/public/servicos?slug=${a.slug}`);
  const os = await req("/api/orders", post({
    nome: "Cliente Peça", telefone: "(81) 98888-5555", placa, servico_ids: [servicos.body.servicos[0].id], data: diaUtil(), horario: "08:00",
  }), a.auth);
  assert.equal(os.res.status, 201, os.text);
  return Number(os.body.order.id);
}

test("R3 corrida: estoque não fica negativo nem volta em dobro com pedidos em paralelo", async () => {
  const { req, sqlite } = ctx({}, { lento: true });
  const a = await oficina(req);
  await req(`/api/suporte/plano?tenant=${a.tenant}`, post({ acao: "pago" }), { "x-facin-suporte": SUPORTE });
  const peca = sqlite.prepare("SELECT id, stock FROM parts WHERE tenant_id = ? AND sku = 'CD-440'").get(a.tenant) as { id: number; stock: number };
  assert.equal(peca.stock, 4);
  const id = await osComPeca(req, a, "EST1A11");
  const adds = await Promise.all(Array.from({ length: 6 }, () => req(`/api/orders/${id}/pecas`, post({ part_id: peca.id, quantity: 1 }), a.auth)));
  assert.equal(adds.filter((r) => r.res.status === 200).length, 4, adds.map((r) => r.res.status).join(","));
  const estoque = () => (sqlite.prepare("SELECT stock FROM parts WHERE id = ?").get(peca.id) as { stock: number }).stock;
  assert.equal(estoque(), 0);
  const qtd = sqlite.prepare("SELECT quantity FROM order_parts WHERE order_id = ? AND part_id = ?").get(id, peca.id) as { quantity: number };
  assert.equal(qtd.quantity, 4);
  const total = sqlite.prepare("SELECT total_price FROM orders WHERE id = ?").get(id) as { total_price: number };
  assert.equal(total.total_price, 180 + 4 * 220, "o total soma cada peça uma vez");

  const dels = await Promise.all(Array.from({ length: 4 }, () => req(`/api/orders/${id}/pecas/${peca.id}`, { method: "DELETE" }, a.auth)));
  assert.equal(dels.filter((r) => r.res.status === 200).length, 1);
  assert.equal(estoque(), 4, "remover a peça devolve uma vez só");

  const id2 = await osComPeca(req, a, "EST2A22");
  assert.equal((await req(`/api/orders/${id2}/pecas`, post({ part_id: peca.id, quantity: 2 }), a.auth)).res.status, 200);
  const cancels = await Promise.all(Array.from({ length: 5 }, () => req(`/api/orders/${id2}/status`, { method: "PATCH", body: JSON.stringify({ status: "cancelado" }) }, a.auth)));
  assert.equal(cancels.filter((r) => r.res.status === 200).length, 1, cancels.map((r) => r.res.status).join(","));
  assert.equal(estoque(), 4, "cancelar em paralelo devolve as peças uma vez");
});

test("R3 corrida: aceitar a OS pública em paralelo conta uma vez no mês", async () => {
  const { req } = ctx({}, { lento: true });
  const a = await oficina(req);
  const r = await agendarPublico(req, a.slug, 1);
  assert.equal(r.res.status, 201, r.text);
  const id = r.body.order.id;
  const rs = await Promise.all(Array.from({ length: 5 }, () => req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "em_execucao" }) }, a.auth)));
  assert.equal(rs.filter((x) => x.res.status === 200).length, 1);
  assert.equal((await req("/api/owner/plano", undefined, a.auth)).body.uso, 1);
});

test("R3 corrida: duas trocas de endereço em paralelo, só uma vale; o mesmo endereço não vai para duas oficinas", async () => {
  const { req, sqlite } = ctx({}, { lento: true });
  const a = await oficina(req);
  const rs = await Promise.all(["corrida-um", "corrida-dois", "corrida-tres"].map((slug) => req("/api/owner/slug", post({ slug }), a.auth)));
  assert.equal(rs.filter((r) => r.res.status === 200).length, 1, rs.map((r) => r.res.status).join(","));
  const b = await oficina(req);
  const c2 = await oficina(req);
  const disputa = await Promise.all([req("/api/owner/slug", post({ slug: "disputado" }), b.auth), req("/api/owner/slug", post({ slug: "disputado" }), c2.auth)]);
  assert.deepEqual(disputa.map((r) => r.res.status).sort(), [200, 409]);
  const n = sqlite.prepare("SELECT COUNT(*) as n FROM tenants WHERE slug = 'disputado'").get() as { n: number };
  assert.equal(n.n, 1);
});

test("R3 endereço antigo: depois da troca, o antigo dá 404 na agenda e continua reservado", async () => {
  const { req, sqlite } = ctx();
  const a = await oficina(req);
  const antigo = a.slug;
  assert.equal((await req("/api/owner/slug", post({ slug: "endereco-r3" }), a.auth)).res.status, 200);
  assert.equal((await req(`/api/public/oficina/${antigo}`)).res.status, 404);
  const antes = (sqlite.prepare("SELECT COUNT(*) as n FROM orders").get() as { n: number }).n;
  const servicos = await req("/api/public/servicos?slug=endereco-r3");
  const ag = await req("/api/public/agendamentos", post({
    slug: antigo, nome: "Cliente", telefone: "(81) 98888-3333", placa: "ANT1A23",
    servico_ids: [servicos.body.servicos[0].id], data: diaUtil(), horario: "09:00",
  }));
  assert.equal(ag.res.status, 404, ag.text);
  assert.equal((sqlite.prepare("SELECT COUNT(*) as n FROM orders").get() as { n: number }).n, antes);
  const cad = await req("/api/auth/cadastro", post({ email: "pega-antigo@x.test", senha: "senha123", nome: "Outra", slug: antigo }));
  assert.equal(cad.res.status, 409);
});

test("R3 N6: no grátis no limite, aceitar OS pública respeita o plano; a agenda pública não mostra o texto do plano", async () => {
  const { req, sqlite } = ctx();
  const a = await oficina(req);
  const r = await agendarPublico(req, a.slug, 2);
  assert.equal(r.res.status, 201, r.text);
  const mes = hojeOficina().slice(0, 7);
  sqlite.prepare("INSERT INTO uso_mensal (tenant_id, mes, quantidade) VALUES (?, ?, 99) ON CONFLICT(tenant_id, mes) DO UPDATE SET quantidade = 99").run(a.tenant, mes);
  sqlite.prepare("INSERT INTO tenant_plano (tenant_id, carencia_inicio, carencia_ate, carencia_mes) VALUES (?, '2000-01-01T00:00:00.000Z', '2000-01-04T00:00:00.000Z', ?) ON CONFLICT(tenant_id) DO UPDATE SET carencia_ate = '2000-01-04T00:00:00.000Z', carencia_mes = excluded.carencia_mes").run(a.tenant, mes);
  const aceita = await req(`/api/orders/${r.body.order.id}/status`, { method: "PATCH", body: JSON.stringify({ status: "em_execucao" }) }, a.auth);
  assert.equal(aceita.res.status, 403, aceita.text);
  const cancela = await req(`/api/orders/${r.body.order.id}/status`, { method: "PATCH", body: JSON.stringify({ status: "cancelado" }) }, a.auth);
  assert.equal(cancela.res.status, 200, "cancelar continua livre");
  const pub = await agendarPublico(req, a.slug, 4);
  assert.equal(pub.res.status, 403);
  assert.doesNotMatch(pub.body.error, /plano|grátis|limite|\bOS\b/i);
});

test("R3 N7: endereço com sublinhado é recusado no cadastro (a página pública não abriria)", async () => {
  const { req } = ctx();
  const r = await req("/api/auth/cadastro", post({ email: "sub@x.test", senha: "senha123", nome: "Sub", slug: "minha_oficina" }));
  assert.equal(r.res.status, 400, r.text);
});

test("R3 N11: OS antiga, sem registro de uso, não passa a contar quando o dono muda o status", async () => {
  const { req, sqlite } = ctx();
  const a = await oficina(req);
  const id = await osComPeca(req, a, "ANT2A34");
  sqlite.prepare("DELETE FROM uso_os WHERE tenant_id = ?").run(a.tenant);
  sqlite.prepare("DELETE FROM uso_mensal WHERE tenant_id = ?").run(a.tenant);
  const r = await req(`/api/orders/${id}/status`, { method: "PATCH", body: JSON.stringify({ status: "em_execucao" }) }, a.auth);
  assert.equal(r.res.status, 200, r.text);
  assert.equal((await req("/api/owner/plano", undefined, a.auth)).body.uso, 0);
});
