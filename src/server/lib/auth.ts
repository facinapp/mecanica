/**
 * Conta do dono. Quem autoriza as APIs é o token desta conta (e-mail/senha
 * ou PIN), assinado com o segredo do tenant guardado em `owner_auth`.
 * Sem token, 401. Token de outro tenant, 401. O painel nunca abre sem
 * credencial. Não existe modo aberto, Cloudflare Access nem PIN global por
 * variável de ambiente.
 */
import { get, run } from "../db.ts";
import {
  generateJwtSecret,
  signOwnerToken,
  verifyOwnerToken,
  isValidPin,
} from "../core/cripto.ts";
import { DEFAULT_TENANT } from "./tenancy.ts";

export interface OwnerClaims {
  tenant: string;
}

export { isValidPin };

interface OwnerAuthRow {
  pin_hash: string;
  jwt_secret: string;
}

const TENANT_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

async function getOwnerAuth(tenant: string): Promise<OwnerAuthRow | null> {
  const row = await get<OwnerAuthRow>(
    "SELECT pin_hash, jwt_secret FROM owner_auth WHERE tenant_id = ?",
    [tenant],
  ).catch(() => null);
  return row ?? null;
}

export async function ensureOwnerAuthRow(tenant: string): Promise<string> {
  const existing = await getOwnerAuth(tenant);
  if (existing?.jwt_secret) return existing.jwt_secret;
  const secret = generateJwtSecret();
  await run(
    "INSERT OR IGNORE INTO owner_auth (tenant_id, pin_hash, jwt_secret) VALUES (?, '', ?)",
    [tenant, secret],
  );
  const row = await getOwnerAuth(tenant);
  if (!row?.jwt_secret) throw new Error("Não foi possível criar o segredo da conta.");
  return row.jwt_secret;
}

export async function ownerHasPin(tenant: string): Promise<boolean> {
  const row = await getOwnerAuth(tenant);
  return !!row && row.pin_hash !== "";
}

/**
 * Primeira conta da oficina piloto (`default`), só numa instalação nova:
 * nenhuma conta e nenhum segredo de dono em todo o banco. Oficinas de
 * verdade nascem em /api/auth/cadastro, já com conta. Assim /api/auth/ativar
 * nunca cria conta num tenant que já tem dono, nem "reserva" um slug que
 * ainda não existe (quem cadastrasse esse slug depois herdaria a conta).
 */
export async function podeAtivarPrimeiraConta(tenant: string): Promise<boolean> {
  if (tenant !== DEFAULT_TENANT) return false;
  const contas = await get<{ n: number }>("SELECT COUNT(*) as n FROM tenant_contas").catch(() => null);
  const donos = await get<{ n: number }>("SELECT COUNT(*) as n FROM owner_auth").catch(() => null);
  return Number(contas?.n ?? 1) === 0 && Number(donos?.n ?? 1) === 0;
}

/** Só lê o claim `tenant` para achar o segredo; a assinatura é conferida depois. */
function tenantDoToken(token: string): string | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    const data = JSON.parse(json) as { tenant?: unknown };
    return typeof data.tenant === "string" ? data.tenant : null;
  } catch {
    return null;
  }
}

function explicitRequestTenant(c: {
  req?: { header?: (name: string) => string | undefined; query?: (name: string) => string | undefined | null };
}): string | null {
  try {
    const fromQuery = c.req?.query?.("tenant");
    if (typeof fromQuery === "string" && TENANT_RE.test(fromQuery)) return fromQuery;
  } catch { /* sem query */ }
  const fromHeader = c.req?.header?.("x-facin-tenant");
  if (typeof fromHeader === "string" && TENANT_RE.test(fromHeader)) return fromHeader;
  return null;
}

type Ctx = {
  env?: Record<string, unknown>;
  req?: { header?: (name: string) => string | undefined; query?: (name: string) => string | undefined | null };
  set?: (key: string, value: unknown) => void;
};

/**
 * Exige Bearer do dono. O tenant do token precisa ser o tenant explícito
 * da requisição (header ou ?tenant=). Sem tenant explícito, vale o do token.
 */
export async function requireOwner(c: Ctx): Promise<OwnerClaims | null> {
  const auth = c.req?.header?.("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return null;
  const tokenTenant = tenantDoToken(token);
  if (!tokenTenant || !TENANT_RE.test(tokenTenant)) return null;
  const explicit = explicitRequestTenant(c);
  if (explicit && explicit !== tokenTenant) return null;
  const row = await getOwnerAuth(tokenTenant);
  if (!row?.jwt_secret) return null;
  const valid = await verifyOwnerToken(token, row.jwt_secret, tokenTenant);
  if (!valid) return null;
  try { c.set?.("tenantId", tokenTenant); } catch { /* contexto sem Variables */ }
  return { tenant: tokenTenant };
}

/**
 * Troca o segredo do tenant: todo token emitido antes (inclusive um token
 * roubado) deixa de valer. Usado ao trocar ou recuperar a senha e ao
 * trocar o PIN. Devolve um token novo para quem fez a troca.
 */
export async function renovarSegredo(tenant: string): Promise<string> {
  await ensureOwnerAuthRow(tenant);
  await run(
    "UPDATE owner_auth SET jwt_secret = ?, updated_at = datetime('now') WHERE tenant_id = ?",
    [generateJwtSecret(), tenant],
  );
  return issueOwnerToken(tenant);
}

export async function issueOwnerToken(tenant: string): Promise<string> {
  const secret = await ensureOwnerAuthRow(tenant);
  return signOwnerToken(secret, tenant, 24 * 60 * 60);
}
