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
  `CREATE TABLE IF NOT EXISTS tenant_plano (
    tenant_id TEXT PRIMARY KEY,
    plano TEXT NOT NULL DEFAULT 'gratis',
    degrau TEXT NOT NULL DEFAULT 'oficina',
    origem TEXT NOT NULL DEFAULT 'manual',
    ciclo TEXT NOT NULL DEFAULT '',
    ativado_em TEXT NOT NULL DEFAULT '',
    expira_em TEXT NOT NULL DEFAULT '',
    usuarios_extras INTEGER NOT NULL DEFAULT 0,
    carencia_inicio TEXT NOT NULL DEFAULT '',
    carencia_ate TEXT NOT NULL DEFAULT '',
    carencia_mes TEXT NOT NULL DEFAULT '',
    updated_at TEXT DEFAULT (datetime('now'))
  )`,
  `CREATE TABLE IF NOT EXISTS uso_mensal (
    tenant_id TEXT NOT NULL,
    mes TEXT NOT NULL,
    quantidade INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (tenant_id, mes)
  )`,
  `CREATE TABLE IF NOT EXISTS uso_os (
    tenant_id TEXT NOT NULL,
    order_id INTEGER NOT NULL,
    mes TEXT NOT NULL,
    criado_em TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (tenant_id, order_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_uso_os_mes ON uso_os (tenant_id, mes)`,
  `CREATE TABLE IF NOT EXISTS tentativas_login (
    chave TEXT PRIMARY KEY,
    tentativas INTEGER NOT NULL DEFAULT 0,
    janela_inicio INTEGER NOT NULL DEFAULT 0,
    bloqueado_ate INTEGER NOT NULL DEFAULT 0
  )`,
];

const ALTERS = [
  "ALTER TABLE mechanics ADD COLUMN updated_at TEXT",
  "ALTER TABLE services ADD COLUMN updated_at TEXT",
  "ALTER TABLE tenants ADD COLUMN slug_trocado_em TEXT NOT NULL DEFAULT ''",
];

let schemaReady = false;

function jaAplicado(err: unknown): boolean {
  const msg = String((err as Error)?.message ?? err);
  return /already exists|duplicate column|já existe/i.test(msg);
}

/**
 * Nunca lança. Num D1 que já recebeu a migração, CREATE/ALTER pode
 * responder "already exists" e isso não pode virar 500 na API.
 */
export async function ensureSchema(): Promise<void> {
  if (schemaReady) return;
  let pronto = true;
  for (const sql of [...CREATES, ...ALTERS]) {
    try {
      // O `exec` do D1 separa as instruções por quebra de linha: cada
      // CREATE vai numa linha só, senão a tabela não nasce em produção.
      await db().exec(sql.replace(/\s*\n\s*/g, " "));
    } catch (err) {
      if (jaAplicado(err)) continue;
      console.error("ensureSchema:", String((err as Error)?.message ?? err));
      pronto = false;
    }
  }
  if (pronto) schemaReady = true;
}

/** Só para testes que trocam o banco no mesmo processo. */
export function resetSchemaReadyForTests(): void {
  schemaReady = false;
}
