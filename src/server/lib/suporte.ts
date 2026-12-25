/**
 * Pedido do suporte: header `x-facin-suporte` igual ao segredo
 * `FACIN_SUPORTE_TOKEN` do Worker. Sem o segredo configurado, nada do
 * suporte funciona (quem chama decide se responde 503 ou 404).
 */

/** Comparação em tempo constante para o segredo do suporte. */
export function segredoConfere(esperado: string, recebido: string): boolean {
  const a = new TextEncoder().encode(esperado);
  const b = new TextEncoder().encode(recebido);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export function segredoDoSuporte(c: { env?: unknown }): string {
  const segredo = (c.env as Record<string, unknown> | undefined)?.FACIN_SUPORTE_TOKEN;
  return typeof segredo === "string" ? segredo : "";
}

/** True só quando o Worker tem o segredo e o pedido traz o mesmo valor. */
export function pedidoDoSuporte(c: { env?: unknown; req: { header: (name: string) => string | undefined } }): boolean {
  const esperado = segredoDoSuporte(c);
  return !!esperado && segredoConfere(esperado, c.req.header("x-facin-suporte") ?? "");
}
