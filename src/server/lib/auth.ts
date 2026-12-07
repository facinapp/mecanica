/**
 * Guarda das rotas do dono — Cloudflare Access (plano A do Google) +
 * modo piloto, mesmo padrão da barbearia.
 *
 * O Access é a porta externa: um JWT do Access válido (Google ou
 * One-time PIN) vale como login do dono. Na Fase 1 o piloto é o único
 * tenant, então o e-mail do JWT não precisa mapear para nenhuma conta —
 * a Fase 3 acrescenta o mapeamento e-mail → tenant (tenant_contas),
 * como a barbearia.
 *
 * Sem PIN configurado (o PIN chega na Fase 2), as rotas do dono operam
 * em modo piloto aberto quando não há JWT válido — igual à barbearia
 * antes da Fase 2. A partir do momento em que o PIN existir, este
 * ponto passa a exigir o token do dono (401 sem ele), e a checagem
 * estrita abaixo já estará no lugar para as rotas /api/owner/*.
 *
 * Estrito (`strict: true`) só nas rotas que a aplicação Access cobre
 * (/api/owner/*): o edge garante o header `CF-Access-JWT-Assertion`
 * nesses caminhos para quem passou pelo login, então sem JWT válido
 * aqui é 401. Nas demais rotas do dono (/api/orders, /api/clients,
 * /api/parts...) o Access não injeta o header — elas ficam em modo
 * piloto até o PIN da Fase 2 fechar a porta por dentro.
 */
import { verifyAccessRequest } from "./access.ts";

export function accessConfigured(c: { env?: Record<string, unknown> }): boolean {
  const team = c.env?.CF_ACCESS_TEAM_DOMAIN;
  const aud = c.env?.CF_ACCESS_AUD;
  return typeof team === "string" && team.length > 0 && typeof aud === "string" && aud.length > 0;
}

/**
 * Guarda das rotas do dono. Retorna `null` quando autorizado, ou um
 * `Response` 401 quando não. Sem credencial válida e sem PIN, retorna
 * `null` (modo piloto — ver o cabeçalho deste arquivo).
 */
export async function requireOwner(c: {
  env?: Record<string, unknown>;
  req?: { header?: (name: string) => string | undefined };
  json?: (body: unknown, status: number) => Response;
}, _tenant: string, opts?: { strict?: boolean }): Promise<Response | null> {
  // Cloudflare Access (plano A do Google): JWT do Access válido vale
  // como login do dono. Sem as vars do Access, verifyAccessRequest
  // devolve null e nada muda.
  try {
    const claims = await verifyAccessRequest(c);
    if (claims) return null;
  } catch { /* Access inválido — cai para o modo piloto / PIN (Fase 2) */ }
  if (opts?.strict && accessConfigured(c)) {
    return c.json
      ? c.json({ error: "Não autorizado — faça login como dono." }, 401)
      : new Response(JSON.stringify({ error: "Não autorizado." }), { status: 401 });
  }
  return null;
}
