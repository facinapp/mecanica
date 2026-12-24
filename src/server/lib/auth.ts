/**
 * Conta do dono. O Cloudflare Access protege as páginas /painel*.
 * Quem autoriza as APIs é o token desta conta (e-mail/senha ou PIN).
 * Sem token, 401. Token de outro tenant, 401. O painel nunca abre sem credencial.
 */
import { get, run } from "../db.ts";
import {
  generateJwtSecret,
  signOwnerToken,
  verifyOwnerToken,
  isValidPin,
} from "../core/cripto.ts";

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

export function accessConfigured(c: { env?: Record<string, unknown> }): boolean {
  const team = c.env?.CF_ACCESS_TEAM_DOMAIN;
  const aud = c.env?.CF_ACCESS_AUD;
  return typeof team === "string" && team.length > 0 && typeof aud === "string" && aud.length > 0;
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

/** Só lê o claim `tenant` para achar o segredo; a assinatura é conferida depois. */
function tenantDoToken(token: string): { tenant?: string } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))) as { tenant?: string };
  } catch {
    return null;
  }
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
  const payload = tenantDoToken(token);
  if (!payload?.tenant || !TENANT_RE.test(payload.tenant)) return null;
  const explicit = explicitRequestTenant(c);
  if (explicit && explicit !== payload.tenant) return null;
  const row = await getOwnerAuth(payload.tenant);
  if (!row?.jwt_secret) return null;
  const valid = await verifyOwnerToken(token, row.jwt_secret, payload.tenant);
  if (!valid) return null;
  try { c.set?.("tenantId", payload.tenant); } catch { /* contexto sem Variables */ }
  return { tenant: payload.tenant };
}

export async function issueOwnerToken(tenant: string): Promise<string> {
  const secret = await ensureOwnerAuthRow(tenant);
  return signOwnerToken(secret, tenant, 24 * 60 * 60);
}
