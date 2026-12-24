/**
 * Conta da oficina: cadastro, login, PIN e recuperação de senha.
 *
 * O PIN, uma vez criado, é o que destrava a senha esquecida nesta tela.
 * Sem PIN, não há como trocar a senha sem estar dentro da conta.
 */
import { Hono } from "hono";
import { get, run } from "../db.ts";
import { tenantId, slugifyTenant, isValidTenantSlug } from "../lib/tenancy.ts";
import { hashPin as hashSecret, verifyPin as verifySecret, isValidPin, hashPin, verifyPin } from "../core/cripto.ts";
import { ensureOwnerAuthRow, issueOwnerToken, ownerHasPin, accessConfigured } from "../lib/auth.ts";
import { verifyAccessRequest } from "../lib/access.ts";
import { seedTenant } from "../seed.ts";
import { defaultSettings, saveSettings } from "../lib/settings.ts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SLUGS_RESERVADOS = new Set([
  "default", "api", "painel", "agendar", "privacidade", "p", "assets", "public", "owner", "auth",
]);

export function slugPermitido(slug: string): boolean {
  return isValidTenantSlug(slug) && !SLUGS_RESERVADOS.has(slug);
}

async function slugLivre(base: string): Promise<string> {
  let candidate = base;
  let n = 2;
  while (await get<{ slug: string }>("SELECT slug FROM tenants WHERE slug = ? OR tenant_id = ?", [candidate, candidate])) {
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
    tem_pin: await ownerHasPin(tenant),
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
  const dupe = await get<{ email: string }>("SELECT email FROM tenant_contas WHERE email = ?", [email]);
  if (dupe) return c.json({ error: "Este e-mail já tem conta." }, 409);

  let slug = String(body?.slug ?? "").trim().toLowerCase();
  if (slug) {
    if (!slugPermitido(slug)) return c.json({ error: "Esse endereço não serve. Use letras minúsculas, números e hífen." }, 400);
    const taken = await get("SELECT slug FROM tenants WHERE slug = ? OR tenant_id = ?", [slug, slug]);
    if (taken) return c.json({ error: "Este endereço já está em uso." }, 409);
  } else {
    const base = slugifyTenant(nome);
    slug = await slugLivre(slugPermitido(base) ? base : "oficina");
  }

  await run("INSERT INTO tenants (tenant_id, nome, slug) VALUES (?, ?, ?)", [slug, nome, slug]);
  await run(
    "INSERT INTO tenant_contas (tenant_id, email, nome, senha_hash) VALUES (?, ?, ?, ?)",
    [slug, email, nome, await hashSecret(senha)],
  );
  await ensureOwnerAuthRow(slug);
  await seedTenant(slug, false);
  const settings = defaultSettings();
  settings.nome = nome;
  settings.email_controlador = email;
  await saveSettings(slug, settings);
  const token = await issueOwnerToken(slug);
  return c.json({ ok: true, token, tenant: slug, slug, nome, tem_pin: false }, 201);
});

authRoutes.post("/api/auth/ativar", async (c) => {
  if (accessConfigured(c as never)) {
    const access = await verifyAccessRequest(c as never);
    if (!access) {
      return c.json({ error: "Abra o painel pelo acesso da oficina para criar a primeira conta." }, 401);
    }
  }
  const tenant = tenantId(c);
  const body = await c.req.json().catch(() => null) as { email?: string; senha?: string; nome?: string } | null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const senha = String(body?.senha ?? "");
  const nome = String(body?.nome ?? "").trim();
  if (!EMAIL_RE.test(email)) return c.json({ error: "E-mail inválido." }, 400);
  if (senha.length < 6) return c.json({ error: "A senha precisa de pelo menos 6 caracteres." }, 400);
  if (nome.length < 2) return c.json({ error: "Informe o nome da oficina." }, 400);
  const ja = await get("SELECT id FROM tenant_contas WHERE tenant_id = ?", [tenant]);
  if (ja) return c.json({ error: "Esta oficina já tem conta. Entre com o e-mail." }, 409);
  const dupe = await get("SELECT email FROM tenant_contas WHERE email = ?", [email]);
  if (dupe) return c.json({ error: "Este e-mail já tem conta." }, 409);
  await run(
    "INSERT INTO tenant_contas (tenant_id, email, nome, senha_hash) VALUES (?, ?, ?, ?)",
    [tenant, email, nome, await hashSecret(senha)],
  );
  await ensureOwnerAuthRow(tenant);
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
  const conta = await get<{ tenant_id: string; senha_hash: string; nome: string }>(
    "SELECT tenant_id, senha_hash, nome FROM tenant_contas WHERE email = ?",
    [email],
  );
  if (!conta?.senha_hash || !(await verifySecret(senha, conta.senha_hash))) {
    return c.json({ error: "E-mail ou senha incorretos." }, 401);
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
  if (!isValidPin(pin)) return c.json({ error: "PIN inválido. Use de 4 a 6 números." }, 400);
  const email = String(body?.email ?? "").trim().toLowerCase();
  let tenant = tenantId(c);
  if (email) {
    const conta = await get<{ tenant_id: string }>("SELECT tenant_id FROM tenant_contas WHERE email = ?", [email]);
    if (!conta) return c.json({ error: "PIN incorreto." }, 401);
    tenant = conta.tenant_id;
  }
  const row = await get<{ pin_hash: string }>("SELECT pin_hash FROM owner_auth WHERE tenant_id = ?", [tenant]);
  if (!row?.pin_hash) return c.json({ error: "Esta oficina ainda não tem PIN." }, 400);
  if (!(await verifyPin(pin, row.pin_hash))) return c.json({ error: "PIN incorreto." }, 401);
  const token = await issueOwnerToken(tenant);
  const oficina = await get<{ slug: string; nome: string }>("SELECT slug, nome FROM tenants WHERE tenant_id = ?", [tenant]);
  return c.json({ ok: true, token, tenant, slug: oficina?.slug ?? "", nome: oficina?.nome || "Oficina", tem_pin: true });
});

authRoutes.post("/api/auth/pin/criar", async (c) => {
  const tenant = tenantId(c);
  const body = await c.req.json().catch(() => null) as { pin?: string } | null;
  const pin = String(body?.pin ?? "").trim();
  if (!isValidPin(pin)) return c.json({ error: "PIN inválido. Use de 4 a 6 números." }, 400);
  const row = await get<{ pin_hash: string }>("SELECT pin_hash FROM owner_auth WHERE tenant_id = ?", [tenant]);
  if (row?.pin_hash) return c.json({ error: "O PIN desta oficina já foi criado." }, 409);
  await ensureOwnerAuthRow(tenant);
  await run(
    "UPDATE owner_auth SET pin_hash = ?, updated_at = datetime('now') WHERE tenant_id = ?",
    [await hashPin(pin), tenant],
  );
  return c.json({ ok: true, tem_pin: true });
});

authRoutes.post("/api/auth/recuperar", async (c) => {
  const body = await c.req.json().catch(() => null) as { email?: string; pin?: string; senha_nova?: string } | null;
  const email = String(body?.email ?? "").trim().toLowerCase();
  const pin = String(body?.pin ?? "").trim();
  const senha = String(body?.senha_nova ?? "");
  if (!EMAIL_RE.test(email)) return c.json({ error: "E-mail inválido." }, 400);
  if (senha.length < 6) return c.json({ error: "A senha nova precisa de pelo menos 6 caracteres." }, 400);
  if (!isValidPin(pin)) return c.json({ error: "Informe o PIN da oficina para trocar a senha." }, 400);
  const conta = await get<{ tenant_id: string }>("SELECT tenant_id FROM tenant_contas WHERE email = ?", [email]);
  if (!conta) return c.json({ error: "E-mail ou PIN incorretos." }, 401);
  const auth = await get<{ pin_hash: string }>("SELECT pin_hash FROM owner_auth WHERE tenant_id = ?", [conta.tenant_id]);
  if (!auth?.pin_hash) return c.json({ error: "Esta oficina ainda não tem PIN. Entre com a senha." }, 400);
  if (!(await verifyPin(pin, auth.pin_hash))) return c.json({ error: "E-mail ou PIN incorretos." }, 401);
  await run("UPDATE tenant_contas SET senha_hash = ? WHERE email = ?", [await hashSecret(senha), email]);
  const token = await issueOwnerToken(conta.tenant_id);
  return c.json({ ok: true, token, tenant: conta.tenant_id });
});

authRoutes.post("/api/auth/senha", async (c) => {
  const tenant = tenantId(c);
  const body = await c.req.json().catch(() => null) as { senha_atual?: string; senha_nova?: string } | null;
  const atual = String(body?.senha_atual ?? "");
  const nova = String(body?.senha_nova ?? "");
  if (nova.length < 6) return c.json({ error: "A senha nova precisa de pelo menos 6 caracteres." }, 400);
  const conta = await get<{ email: string; senha_hash: string }>(
    "SELECT email, senha_hash FROM tenant_contas WHERE tenant_id = ? LIMIT 1",
    [tenant],
  );
  if (!conta || !(await verifySecret(atual, conta.senha_hash))) {
    return c.json({ error: "A senha atual não confere." }, 401);
  }
  await run("UPDATE tenant_contas SET senha_hash = ? WHERE email = ?", [await hashSecret(nova), conta.email]);
  return c.json({ ok: true });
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

authRoutes.post("/api/owner/slug", async (c) => {
  const tenant = tenantId(c);
  const body = await c.req.json().catch(() => null) as { slug?: string } | null;
  const slug = String(body?.slug ?? "").trim().toLowerCase();
  if (!slugPermitido(slug)) return c.json({ error: "Esse endereço não serve. Use letras minúsculas, números e hífen." }, 400);
  const taken = await get<{ tenant_id: string }>(
    "SELECT tenant_id FROM tenants WHERE (slug = ? OR tenant_id = ?) AND tenant_id != ?",
    [slug, slug, tenant],
  );
  if (taken) return c.json({ error: "Este endereço já está em uso." }, 409);
  await run("UPDATE tenants SET slug = ? WHERE tenant_id = ?", [slug, tenant]);
  const token = await issueOwnerToken(tenant);
  return c.json({ ok: true, slug, tenant, token });
});
