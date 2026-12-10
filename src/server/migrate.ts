/**
 * Tabelas das fases 2 e 3. Idempotente: o D1 da Fase 1 já existe e não
 * recebe o schema.sql de novo no boot. CREATE IF NOT EXISTS + ALTER
 * engolido quando a coluna já está lá.
 */
import { db } from "./db.ts";

const CREATES = [
  `CREATE TABLE IF NOT EXISTS tenants (
    tenant_id TEXT PRIMARY KEY,
    nome TEXT NOT NULL DEFAULT '',
    slug TEXT NOT NULL UNIQUE,
    created_at TEXT DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS tenant_contas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    nome TEXT NOT NULL DEFAULT '',
    senha_hash TEXT NOT NULL DEFAULT '',
    created_at TEXT DEFAULT (datetime('now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tenant_contas_tenant ON tenant_contas (tenant_id)`,
  `CREATE TABLE IF NOT EXISTS owner_auth (
    tenant_id TEXT PRIMARY KEY,
    pin_hash TEXT NOT NULL DEFAULT '',
    jwt_secret TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS configuracoes (
    tenant_id TEXT PRIMARY KEY,
    nome TEXT NOT NULL DEFAULT '',
    whatsapp TEXT NOT NULL DEFAULT '',
    telefone TEXT NOT NULL DEFAULT '',
    endereco TEXT NOT NULL DEFAULT '',
    pix_chave TEXT NOT NULL DEFAULT '',
    pix_nome TEXT NOT NULL DEFAULT '',
    pix_cidade TEXT NOT NULL DEFAULT '',
    antecedencia_minima_min INTEGER NOT NULL DEFAULT 60,
    intervalo_min INTEGER NOT NULL DEFAULT 30,
    horarios TEXT NOT NULL DEFAULT '{}',
    email_controlador TEXT NOT NULL DEFAULT '',
    updated_at TEXT DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS caixa_fechamentos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL,
    data TEXT NOT NULL,
    total REAL NOT NULL DEFAULT 0,
    fechado_em TEXT DEFAULT (datetime('now')),
    UNIQUE (tenant_id, data)
  )`,
];

const ALTERS = [
  "ALTER TABLE mechanics ADD COLUMN updated_at TEXT",
  "ALTER TABLE services ADD COLUMN updated_at TEXT",
];

let schemaReady = false;

export async function ensureSchema(): Promise<void> {
  if (schemaReady) return;
  for (const sql of CREATES) {
    await db().exec(sql);
  }
  for (const sql of ALTERS) {
    try {
      await db().exec(sql);
    } catch {
      // Coluna já existe no D1 que nasceu com o schema novo.
    }
  }
  schemaReady = true;
}

/** Só para testes que trocam o banco no mesmo processo. */
export function resetSchemaReadyForTests(): void {
  schemaReady = false;
}
