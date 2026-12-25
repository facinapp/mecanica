/**
 * Conta da oficina: cadastro, login, PIN e recuperação de senha.
 *
 * O PIN, uma vez criado, é o que destrava a senha esquecida nesta tela.
 * Sem PIN, não há como trocar a senha sem estar dentro da conta.
 *
 * Segurança (core/limite.ts e core/cripto.ts):
 *  - todo limite usa `tentar`, que conta a tentativa ANTES de conferir numa
 *    instrução só: rajada em paralelo não passa; login e PIN têm também um
 *    teto por dia (`maxDia` do núcleo), que segura quem espera a janela
 *    vencer entre as rodadas;
 *  - login por senha: limite por e-mail (`senha:<email>`) e por IP;
 *  - login por PIN: limite por oficina (`pin:<tenant>`) e por IP;
 *  - /recuperar: limite por e-mail, pela oficina do e-mail (o mesmo
 *    contador do PIN, para não virar um segundo caminho de força bruta)
 *    e por IP;
 *  - cadastro e ativação: limite de cadastros por IP (`comecar:<ip>`); no
 *    cadastro conta depois de validar o formulário;
 *  - senha e PIN em PBKDF2; hash antigo é refeito no login certo;
 *  - trocar ou recuperar a senha e criar ou trocar o PIN renovam o segredo
 *    do tenant (`renovarSegredo`): token antigo, até um roubado, deixa de
 *    valer. Criar ou trocar o PIN (e criar ou remover acesso, routes/plano.ts)
 *    exige a senha da conta principal (lib/auth.ts `conferirSenhaAtual`),
 *    então um token roubado não planta um PIN nem um acesso para trocar a
 *    senha do dono depois; o erro de senha no painel conta em
 *    `painel:<tenant>`, não trava o login do dono;
 *  - PIN novo tem de 6 a 8 números (`isValidPinNovo`); o PIN antigo de 4
 *    ainda entra até o dono trocar (o roteiro de produção zera o PIN das
 *    oficinas com conta depois do deploy);
 *  - /ativar só cria a primeira conta da oficina piloto numa instalação
 *    nova (lib/auth.ts `podeAtivarPrimeiraConta`) e só com o segredo do
 *    suporte (`x-facin-suporte`): sem ele, o primeiro visitante viraria
 *    dono do piloto;
 *  - endereço (slug) em uso é recusado com 409 se QUALQUER tabela tiver
 *    linha dele (`slugOcupado`); nunca se apaga nada de outro tenant.
 */
import { Hono } from "hono";
import { get, query, run } from "../db.ts";
import { tenantId, slugifyTenant, isValidTenantSlug } from "../lib/tenancy.ts";
import { isValidPin, isValidPinNovo, hashPin, verifyPin, hashLegado, generateJwtSecret } from "../core/cripto.ts";
import {
  LIMITE_CONTA, LIMITE_IP, LIMITE_CADASTRO, ipDoPedido, tentar,
  limparTentativas, mensagemBloqueio,
} from "../core/limite.ts";
import { conferirSenhaAtual, issueOwnerToken, ownerHasPin, podeAtivarPrimeiraConta, renovarSegredo } from "../lib/auth.ts";
import { pedidoDoSuporte } from "../lib/suporte.ts";
import { lerPlano } from "../lib/plano.ts";
import { seedTenant } from "../seed.ts";
import { defaultSettings, saveSettings } from "../lib/settings.ts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SLUGS_RESERVADOS = new Set([
  "default", "api", "painel", "agendar", "privacidade", "p", "assets", "public", "owner", "auth",
]);

export function slugPermitido(slug: string): boolean {
  // Sem `_`: a página pública (/p/<slug>, routes/public.ts) só abre letras,
  // números e hífen; um endereço com sublinhado nasceria quebrado.
  return isValidTenantSlug(slug) && /^[a-z0-9-]+$/.test(slug) && !SLUGS_RESERVADOS.has(slug);
}

/**
 * Toda tabela que guarda dado de uma oficina pelo `tenant_id`. Um endereço
 * com linha em qualquer uma delas está em uso: pode ser uma oficina antiga
 * sem linha em `tenants` (de antes do cadastro). Um tenant novo nunca herda
 * a conta, o segredo ou os dados de outro, e nada dela é apagado.
 */
const TABELAS_DO_TENANT = [
  "owner_auth", "tenant_contas", "configuracoes", "caixa_fechamentos",
  "clients", "vehicles", "mechanics", "services", "parts",
  "orders", "order_services", "order_parts",
];

/**
 * Linhas que as rotas públicas antigas criavam sozinhas para qualquer
 * `?tenant=` (plano grátis sem nada, uso do mês). Só elas podem ser apagadas
 * num endereço livre, e só quando nenhuma outra tabela tem linha dele.
 */
const TABELAS_PREGUICOSAS = ["tenant_plano", "uso_mensal", "uso_os"];

export async function slugOcupado(slug: string): Promise<boolean> {
  if (await get("SELECT slug FROM tenants WHERE slug = ? OR tenant_id = ?", [slug, slug])) return true;
  for (const tabela of TABELAS_DO_TENANT) {
    if (await get(`SELECT 1 AS x FROM ${tabela} WHERE tenant_id = ? LIMIT 1`, [slug])) return true;
  }
  // Plano que não é o grátis vazio (pago, ou registrado pelo suporte ou
  // pelo thelinkpays) também é de alguém.
  if (await get(
    "SELECT 1 AS x FROM tenant_plano WHERE tenant_id = ? AND (plano != 'gratis' OR origem != 'manual' OR ciclo != '' OR usuarios_extras != 0) LIMIT 1",
    [slug],
  )) return true;
  return false;
}

/** Apaga só as linhas preguiçosas de um endereço que `slugOcupado` deu como livre. */
async function limparRestoPreguicoso(slug: string): Promise<void> {
  for (const tabela of TABELAS_PREGUICOSAS) {
    await run(`DELETE FROM ${tabela} WHERE tenant_id = ?`, [slug]);
  }
}

async function slugLivre(base: string): Promise<string> {
  let candidate = base;
  let n = 2;
  while (await slugOcupado(candidate)) {
    const suffix = `-${n++}`;
    candidate = `${base.slice(0, 32 - suffix.length)}${suffix}`;
  }
  return candidate;
}

export const authRoutes = new Hono();

authRoutes.get("/api/auth/status", async (c) => {
  const tenant = tenantId(c);
  const conta = await get<{ email: string }>(
    "SELECT email FROM tenant_contas WHERE tenant_id = ? LIMIT 1",
    [tenant],
  ).catch(() => null);
  const oficina = await get<{ nome: string; slug: string }>(
    "SELECT nome, slug FROM tenants WHERE tenant_id = ?",
    [tenant],
  ).catch(() => null);
  return c.json({
    tenant,
    nome: oficina?.nome || "Oficina",
    slug: oficina?.slug || "",
    tem_conta: !!conta,
    // Sem `tem_pin`: dizer quem tem PIN só ajuda quem quer adivinhá-lo.
  });
});

authRoutes.post("/api/auth/cadastro", async (c) => {
  const body = await c.req.json().catch(() => null) as {
    email?: string; senha?: string; nome?: string; slug?: string;
  } | null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const senha = String(body?.senha ?? "");
  const nome = String(body?.nome ?? "").trim();
  if (!EMAIL_RE.test(email)) return c.json({ error: "E-mail inválido." }, 400);
  if (senha.length < 6) return c.json({ error: "A senha precisa de pelo menos 6 caracteres." }, 400);
  if (nome.length < 2) return c.json({ error: "Informe o nome da oficina." }, 400);
  const slugPedido = String(body?.slug ?? "").trim().toLowerCase();
  if (slugPedido && !slugPermitido(slugPedido)) return c.json({ error: "Esse endereço não serve. Use letras minúsculas, números e hífen." }, 400);
  // O limite conta depois do formulário: erro de digitação não gasta a vez
  // de quem divide o IP. Conta antes de consultar e-mail e endereço, para
  // ninguém descobrir em massa quais e-mails têm conta.
  const espera = await tentar([[`comecar:${ipDoPedido(c)}`, LIMITE_CADASTRO]]);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const dupe = await get<{ email: string }>("SELECT email FROM tenant_contas WHERE email = ?", [email]);
  if (dupe) return c.json({ error: "Este e-mail já tem conta." }, 409);

  let slug = String(body?.slug ?? "").trim().toLowerCase();
  if (slug) {
    if (!slugPermitido(slug)) return c.json({ error: "Esse endereço não serve. Use letras minúsculas, números e hífen." }, 400);
    if (await slugOcupado(slug)) return c.json({ error: "Este endereço já está em uso." }, 409);
  } else {
    const base = slugifyTenant(nome);
    slug = await slugLivre(slugPermitido(base) ? base : "oficina");
  }

  await limparRestoPreguicoso(slug);
  try {
    await run("INSERT INTO tenants (tenant_id, nome, slug) VALUES (?, ?, ?)", [slug, nome, slug]);
    await run(
      "INSERT INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES (?, '', ?)",
      [slug, generateJwtSecret()],
    );
  } catch {
    return c.json({ error: "Este endereço já está em uso." }, 409);
  }
  await run(
    "INSERT INTO tenant_contas (tenant_id, email, nome, senha_hash) VALUES (?, ?, ?, ?)",
    [slug, email, nome, await hashPin(senha)],
  );
  await seedTenant(slug, false);
  const settings = defaultSettings();
  settings.nome = nome;
  settings.email_controlador = email;
  await saveSettings(slug, settings);
  const token = await issueOwnerToken(slug);
  return c.json({ ok: true, token, tenant: slug, slug, nome, tem_pin: false }, 201);
});

/**
 * Primeira conta da oficina piloto (`default`), numa instalação nova.
 * Qualquer outro tenant, ou um banco que já tem alguma conta ou segredo de
 * dono, responde 404: oficina nova nasce em /api/auth/cadastro. Sem isso,
 * quem chegasse primeiro criaria conta numa oficina sem conta, ou num slug
 * que outra pessoa cadastraria depois, e herdaria o acesso dela.
 */
authRoutes.post("/api/auth/ativar", async (c) => {
  const espera = await tentar([[`comecar:${ipDoPedido(c)}`, LIMITE_CADASTRO]]);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const tenant = tenantId(c);
  // Só o suporte ativa o piloto (header `x-facin-suporte`). Sem isso, num
  // banco sem nenhuma conta, o primeiro visitante viraria dono do `default`,
  // o único tenant que herda o Pix e o WhatsApp do Worker.
  if (!pedidoDoSuporte(c) || !(await podeAtivarPrimeiraConta(tenant))) {
    return c.json({ error: "Oficina não encontrada. Para criar a sua, use Cadastrar oficina." }, 404);
  }
  const body = await c.req.json().catch(() => null) as { email?: string; senha?: string; nome?: string } | null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const senha = String(body?.senha ?? "");
  const nome = String(body?.nome ?? "").trim();
  if (!EMAIL_RE.test(email)) return c.json({ error: "E-mail inválido." }, 400);
  if (senha.length < 6) return c.json({ error: "A senha precisa de pelo menos 6 caracteres." }, 400);
  if (nome.length < 2) return c.json({ error: "Informe o nome da oficina." }, 400);
  // A chave primária de owner_auth segura duas ativações ao mesmo tempo:
  // só a primeira grava o segredo; a outra recebe 409.
  try {
    await run(
      "INSERT INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES (?, '', ?)",
      [tenant, generateJwtSecret()],
    );
  } catch {
    return c.json({ error: "Esta oficina já tem conta. Entre com o e-mail." }, 409);
  }
  await run(
    "INSERT INTO tenant_contas (tenant_id, email, nome, senha_hash) VALUES (?, ?, ?, ?)",
    [tenant, email, nome, await hashPin(senha)],
  );
  const oficina = await get<{ slug: string }>("SELECT slug FROM tenants WHERE tenant_id = ?", [tenant]);
  await saveSettings(tenant, { nome, email_controlador: email });
  const token = await issueOwnerToken(tenant);
  return c.json({ ok: true, token, tenant, slug: oficina?.slug ?? "", nome, tem_pin: false }, 201);
});

authRoutes.post("/api/auth/login", async (c) => {
  const body = await c.req.json().catch(() => null) as { email?: string; senha?: string } | null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const senha = String(body?.senha ?? "");
  if (!EMAIL_RE.test(email) || !senha) return c.json({ error: "E-mail ou senha inválidos." }, 400);
  const chaveConta = `senha:${email}`;
  const espera = await tentar([[chaveConta, LIMITE_CONTA], [`ip:${ipDoPedido(c)}`, LIMITE_IP]]);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const conta = await get<{ tenant_id: string; senha_hash: string; nome: string }>(
    "SELECT tenant_id, senha_hash, nome FROM tenant_contas WHERE email = ?",
    [email],
  );
  if (!conta?.senha_hash || !(await verifyPin(senha, conta.senha_hash))) {
    return c.json({ error: "E-mail ou senha incorretos." }, 401);
  }
  await limparTentativas(chaveConta);
  if (hashLegado(conta.senha_hash)) {
    await run("UPDATE tenant_contas SET senha_hash = ? WHERE email = ?", [await hashPin(senha), email]);
  }
  const token = await issueOwnerToken(conta.tenant_id);
  const oficina = await get<{ slug: string; nome: string }>(
    "SELECT slug, nome FROM tenants WHERE tenant_id = ?",
    [conta.tenant_id],
  );
  return c.json({
    ok: true,
    token,
    tenant: conta.tenant_id,
    slug: oficina?.slug ?? "",
    nome: oficina?.nome || conta.nome,
    tem_pin: await ownerHasPin(conta.tenant_id),
  });
});

authRoutes.post("/api/auth/pin", async (c) => {
  const body = await c.req.json().catch(() => null) as { pin?: string; email?: string } | null;
  const pin = String(body?.pin ?? "").trim();
  if (!isValidPin(pin)) return c.json({ error: "PIN inválido. Use de 4 a 8 números." }, 400);
  const email = String(body?.email ?? "").trim().toLowerCase();
  const chaveIp = `ip:${ipDoPedido(c)}`;
  let tenant = tenantId(c);
  if (email) {
    const conta = await get<{ tenant_id: string }>("SELECT tenant_id FROM tenant_contas WHERE email = ?", [email]);
    if (!conta) {
      const espera = await tentar([[chaveIp, LIMITE_IP]]);
      if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
      return c.json({ error: "PIN incorreto." }, 401);
    }
    tenant = conta.tenant_id;
  }
  const chaveConta = `pin:${tenant}`;
  const espera = await tentar([[chaveConta, LIMITE_CONTA], [chaveIp, LIMITE_IP]]);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  const row = await get<{ pin_hash: string }>("SELECT pin_hash FROM owner_auth WHERE tenant_id = ?", [tenant]);
  // Oficina sem PIN responde igual a PIN errado: não diz quem tem PIN.
  if (!row?.pin_hash || !(await verifyPin(pin, row.pin_hash))) {
    return c.json({ error: "PIN incorreto." }, 401);
  }
  await limparTentativas(chaveConta);
  if (hashLegado(row.pin_hash)) {
    await run("UPDATE owner_auth SET pin_hash = ?, updated_at = datetime('now') WHERE tenant_id = ?", [await hashPin(pin), tenant]);
  }
  const token = await issueOwnerToken(tenant);
  const oficina = await get<{ slug: string; nome: string }>("SELECT slug, nome FROM tenants WHERE tenant_id = ?", [tenant]);
  return c.json({ ok: true, token, tenant, slug: oficina?.slug ?? "", nome: oficina?.nome || "Oficina", tem_pin: true });
});

const PIN_NOVO_MSG = "PIN inválido. Use de 6 a 8 números.";

/**
 * Cria (primeira vez) ou troca o PIN. Rota do dono (token, ver index.ts),
 * e ainda exige a senha atual DA CONTA PRINCIPAL (a do cadastro): quem só
 * tem um token roubado, ou um acesso extra, não planta um PIN para trocar
 * a senha pelo /recuperar e trancar o dono do lado de fora.
 * O segredo do tenant é renovado: tokens antigos param de valer.
 */
async function gravarPin(c: Parameters<typeof ipDoPedido>[0] & { req: { json: () => Promise<unknown> } }, tenant: string, criar: boolean) {
  const body = await c.req.json().catch(() => null) as { pin?: string; senha_atual?: string } | null;
  const pin = String(body?.pin ?? "").trim();
  if (!isValidPinNovo(pin)) return { status: 400 as const, json: { error: PIN_NOVO_MSG } };
  const row = await get<{ pin_hash: string }>("SELECT pin_hash FROM owner_auth WHERE tenant_id = ?", [tenant]);
  if (!row) return { status: 401 as const, json: { error: "Não autorizado. Entre com a conta da oficina." } };
  if (criar && row.pin_hash) {
    return { status: 409 as const, json: { error: "O PIN desta oficina já foi criado. Para trocar, use Trocar PIN nos Ajustes." } };
  }
  const conferida = await conferirSenhaAtual(c, tenant, String(body?.senha_atual ?? ""), { soPrincipal: true });
  if (typeof conferida === "number") return { status: 429 as const, json: { error: mensagemBloqueio(conferida) } };
  if (!conferida) return { status: 401 as const, json: { error: "A senha atual não confere." } };
  await run(
    "UPDATE owner_auth SET pin_hash = ?, updated_at = datetime('now') WHERE tenant_id = ?",
    [await hashPin(pin), tenant],
  );
  await limparTentativas(`pin:${tenant}`);
  const token = await renovarSegredo(tenant);
  return { status: 200 as const, json: { ok: true, tem_pin: true, token } };
}

authRoutes.post("/api/auth/pin/criar", async (c) => {
  const r = await gravarPin(c as never, tenantId(c), true);
  return c.json(r.json, r.status);
});

authRoutes.post("/api/auth/pin/trocar", async (c) => {
  const r = await gravarPin(c as never, tenantId(c), false);
  return c.json(r.json, r.status);
});

authRoutes.post("/api/auth/recuperar", async (c) => {
  const body = await c.req.json().catch(() => null) as { email?: string; pin?: string; senha_nova?: string } | null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const pin = String(body?.pin ?? "").trim();
  const senha = String(body?.senha_nova ?? "");
  if (!EMAIL_RE.test(email)) return c.json({ error: "E-mail inválido." }, 400);
  if (senha.length < 6) return c.json({ error: "A senha nova precisa de pelo menos 6 caracteres." }, 400);
  if (!isValidPin(pin)) return c.json({ error: "Informe o PIN da oficina para trocar a senha." }, 400);
  // O PIN conferido é sempre o da oficina DONA do e-mail (nunca o tenant
  // do pedido), e a senha trocada é só a desse e-mail.
  const chaveEmail = `senha:${email}`;
  const chaveIp = `ip:${ipDoPedido(c)}`;
  const conta = await get<{ tenant_id: string }>("SELECT tenant_id FROM tenant_contas WHERE email = ?", [email]);
  const regras: Array<[string, typeof LIMITE_CONTA]> = [[chaveEmail, LIMITE_CONTA], [chaveIp, LIMITE_IP]];
  if (conta) regras.push([`pin:${conta.tenant_id}`, LIMITE_CONTA]);
  const espera = await tentar(regras);
  if (espera > 0) return c.json({ error: mensagemBloqueio(espera) }, 429);
  if (!conta) return c.json({ error: "E-mail ou PIN incorretos." }, 401);
  const auth = await get<{ pin_hash: string }>("SELECT pin_hash FROM owner_auth WHERE tenant_id = ?", [conta.tenant_id]);
  // Sem PIN responde igual a PIN errado (e já contou a tentativa).
  if (!auth?.pin_hash || !(await verifyPin(pin, auth.pin_hash))) {
    return c.json({ error: "E-mail ou PIN incorretos." }, 401);
  }
  await limparTentativas(chaveEmail);
  await limparTentativas(`pin:${conta.tenant_id}`);
  if (hashLegado(auth.pin_hash)) {
    await run("UPDATE owner_auth SET pin_hash = ?, updated_at = datetime('now') WHERE tenant_id = ?", [await hashPin(pin), conta.tenant_id]);
  }
  await run("UPDATE tenant_contas SET senha_hash = ? WHERE email = ? AND tenant_id = ?", [await hashPin(senha), email, conta.tenant_id]);
  const token = await renovarSegredo(conta.tenant_id);
  return c.json({ ok: true, token, tenant: conta.tenant_id });
});

authRoutes.post("/api/auth/senha", async (c) => {
  const tenant = tenantId(c);
  const body = await c.req.json().catch(() => null) as { senha_atual?: string; senha_nova?: string } | null;
  const atual = String(body?.senha_atual ?? "");
  const nova = String(body?.senha_nova ?? "");
  if (nova.length < 6) return c.json({ error: "A senha nova precisa de pelo menos 6 caracteres." }, 400);
  // Troca a senha da conta cuja senha atual bateu (com mais de um acesso,
  // cada um troca a sua), com limite de tentativas.
  const conta = await conferirSenhaAtual(c, tenant, atual);
  if (typeof conta === "number") return c.json({ error: mensagemBloqueio(conta) }, 429);
  if (!conta) return c.json({ error: "A senha atual não confere." }, 401);
  await run("UPDATE tenant_contas SET senha_hash = ? WHERE email = ? AND tenant_id = ?", [await hashPin(nova), conta.email, tenant]);
  const token = await renovarSegredo(tenant);
  return c.json({ ok: true, token });
});

authRoutes.get("/api/auth/me", async (c) => {
  const tenant = tenantId(c);
  const conta = await get<{ email: string; nome: string }>(
    "SELECT email, nome FROM tenant_contas WHERE tenant_id = ? LIMIT 1",
    [tenant],
  );
  const oficina = await get<{ nome: string; slug: string }>(
    "SELECT nome, slug FROM tenants WHERE tenant_id = ?",
    [tenant],
  );
  return c.json({
    tenant,
    email: conta?.email ?? "",
    nome: oficina?.nome || conta?.nome || "Oficina",
    slug: oficina?.slug ?? "",
    tem_pin: await ownerHasPin(tenant),
  });
});

/**
 * Troca do endereço público (/p/<slug>). O tenant_id não muda, então
 * nenhuma tabela precisa ser movida: só `tenants.slug`. Vale uma vez
 * (`slug_trocado_em`) e só antes do plano pago; depois, pelo suporte.
 */
authRoutes.post("/api/owner/slug", async (c) => {
  const tenant = tenantId(c);
  const atual = await get<{ slug: string; slug_trocado_em: string }>(
    "SELECT slug, slug_trocado_em FROM tenants WHERE tenant_id = ?", [tenant],
  );
  if (!atual) return c.json({ error: "Esta oficina não tem endereço para trocar. Fale com o suporte." }, 403);
  if (atual.slug_trocado_em) {
    return c.json({ error: "O endereço já foi trocado uma vez. Para trocar de novo, fale com o suporte." }, 403);
  }
  if ((await lerPlano(tenant)).plano === "pago") {
    return c.json({ error: "Com o plano pago ativo, a troca de endereço é feita pelo suporte." }, 403);
  }
  const body = await c.req.json().catch(() => null) as { slug?: string } | null;
  const slug = String(body?.slug ?? "").trim().toLowerCase();
  if (!slugPermitido(slug)) return c.json({ error: "Esse endereço não serve. Use letras minúsculas, números e hífen." }, 400);
  if (slug === atual.slug) return c.json({ ok: true, slug, tenant, token: await issueOwnerToken(tenant) });
  // Em uso se outra oficina tem esse slug, ou se qualquer tabela tem linha
  // com esse tenant_id (oficina antiga sem linha em `tenants`). Nunca se
  // apaga nada do endereço pedido: em uso, 409.
  const ocupado = slug === tenant
    ? await get("SELECT tenant_id FROM tenants WHERE slug = ? AND tenant_id != ?", [slug, tenant])
    : await slugOcupado(slug);
  if (ocupado) return c.json({ error: "Este endereço já está em uso." }, 409);
  // Condicional (`slug_trocado_em = ''`): duas trocas ao mesmo tempo, só a
  // primeira vale (a outra não solta o endereço que a primeira pegou). O
  // UNIQUE de `tenants.slug` segura duas oficinas pedindo o mesmo endereço.
  let mudou = 0;
  try {
    const r = await run(
      "UPDATE tenants SET slug = ?, slug_trocado_em = datetime('now') WHERE tenant_id = ? AND slug_trocado_em = ''",
      [slug, tenant],
    );
    mudou = Number(r.changes ?? 0);
  } catch {
    return c.json({ error: "Este endereço já está em uso." }, 409);
  }
  if (mudou === 0) {
    return c.json({ error: "O endereço já foi trocado uma vez. Para trocar de novo, fale com o suporte." }, 403);
  }
  const token = await issueOwnerToken(tenant);
  return c.json({ ok: true, slug, tenant, token });
});
