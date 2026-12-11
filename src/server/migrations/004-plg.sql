-- PLG da oficina: plano, uso mensal e a ordem que já entrou na conta.
-- Idempotente. O mês é AAAA-MM no fuso America/Sao_Paulo, gravado pela aplicação.

CREATE TABLE IF NOT EXISTS tenant_plano (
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
);

CREATE TABLE IF NOT EXISTS uso_mensal (
  tenant_id TEXT NOT NULL,
  mes TEXT NOT NULL,
  quantidade INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, mes)
);

CREATE TABLE IF NOT EXISTS uso_os (
  tenant_id TEXT NOT NULL,
  order_id INTEGER NOT NULL,
  mes TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (tenant_id, order_id)
);

CREATE INDEX IF NOT EXISTS idx_uso_os_mes ON uso_os (tenant_id, mes);
