/**
 * Identificador da OS (`OS-123`).
 *
 * A coluna `identifier` é UNIQUE no D1 da Fase 1 (índice global, não por
 * tenant). O número segue um contador único do banco, senão a segunda
 * oficina também receberia OS-1 e o INSERT quebraria.
 */
import { get, query, run } from "../db.ts";

export async function nextOrderIdentifier(_tenant: string): Promise<string> {
  const legacy = await get<{ value: string }>("SELECT value FROM _meta WHERE key = 'order_counter'");
  let max = parseInt(legacy?.value || "0", 10);
  if (Number.isNaN(max)) max = 0;
  const rows = await query<{ identifier: string }>("SELECT identifier FROM orders");
  for (const row of rows) {
    const match = /^OS-(\d+)$/.exec(row.identifier ?? "");
    if (match) max = Math.max(max, Number(match[1]));
  }
  const next = max + 1;
  await run(
    "INSERT INTO _meta (key, value) VALUES ('order_counter', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [String(next)],
  );
  const prefix = await get<{ value: string }>("SELECT value FROM _meta WHERE key = 'order_prefix'");
  return `${prefix?.value || "OS"}-${next}`;
}
