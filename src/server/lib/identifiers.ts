/**
 * Identificador da OS (`OS-123`).
 *
 * A coluna `identifier` é UNIQUE no D1 inteiro (índice global, não por
 * tenant). O número vem de um contador ÚNICO do banco (`_meta.order_counter`),
 * incrementado numa instrução só (`UPDATE ... RETURNING`), sem corrida entre
 * dois pedidos. O jeito antigo lia todas as OS, calculava o máximo e gravava
 * depois: duas OS ao mesmo tempo recebiam o mesmo número e a segunda caía
 * com 500 no UNIQUE.
 *
 * Na primeira chamada de cada isolate, o contador é alinhado ao maior número
 * já usado, para nunca repetir um identificador emitido antes.
 */
import { get, run } from "../db.ts";

let alinhado = false;

async function alinharContador(): Promise<void> {
  await run("INSERT OR IGNORE INTO _meta (key, value) VALUES ('order_counter', '0')");
  const maior = await get<{ n: number | null }>(
    "SELECT MAX(CAST(SUBSTR(identifier, INSTR(identifier, '-') + 1) AS INTEGER)) as n FROM orders",
  );
  const n = Number(maior?.n ?? 0);
  if (Number.isFinite(n) && n > 0) {
    await run(
      "UPDATE _meta SET value = CAST(? AS TEXT) WHERE key = 'order_counter' AND CAST(value AS INTEGER) < ?",
      [n, n],
    );
  }
  alinhado = true;
}

async function incrementar(): Promise<number> {
  const row = await get<{ value: string }>(
    "UPDATE _meta SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'order_counter' RETURNING value",
  );
  return parseInt(row?.value ?? "", 10);
}

export async function nextOrderIdentifier(_tenant: string): Promise<string> {
  if (!alinhado) await alinharContador();
  let next = await incrementar();
  if (!Number.isFinite(next)) {
    // Banco sem a linha do contador (novo ou trocado): alinha e tenta de novo.
    await alinharContador();
    next = await incrementar();
  }
  if (!Number.isFinite(next)) throw new Error("Contador de ordens de serviço indisponível.");
  const prefix = await get<{ value: string }>("SELECT value FROM _meta WHERE key = 'order_prefix'");
  return `${prefix?.value || "OS"}-${next}`;
}
