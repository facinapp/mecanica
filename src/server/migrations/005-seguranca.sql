-- Segurança antes da venda no thelinkpays (24/12/2026).
--
-- Para bancos NOVOS, schema.sql já cria tudo. Para bancos EXISTENTES,
-- aplicar na ordem, uma instrução por vez, ANTES do merge (cada merge em
-- main publica o Worker):
--   wrangler d1 execute db-mecanica --remote --command "<instrução>"
--
-- O ensureSchema() do Worker (migrate.ts) também cria a tabela e a coluna
-- no primeiro pedido, mas não conte com isso: aplique aqui primeiro.
--
-- O que muda:
--  - Tabela de tentativas para o limite de login (senha e PIN), de
--    recuperação de senha e de cadastro.
--  - Troca de endereço registrada (só uma vez, antes do plano pago).
--  - Pix por oficina já existia em `configuracoes` (pix_chave, pix_nome,
--    pix_cidade); o Pix do Worker (FACIN_PIX_*) agora vale só para o
--    tenant piloto `default`.
--  - Oficina antiga sem linha em `tenants` (conta ou segredo de dono de
--    antes do cadastro) ganha a linha, com o slug igual ao tenant_id. Assim
--    ela troca de endereço e recebe plano como as outras. Se o slug já é
--    de outra oficina, o INSERT OR IGNORE pula a linha: confira antes com
--      SELECT tenant_id FROM owner_auth WHERE tenant_id NOT IN (SELECT tenant_id FROM tenants);
--      SELECT tenant_id FROM tenant_contas WHERE tenant_id NOT IN (SELECT tenant_id FROM tenants);
--    O código já trata esse endereço como em uso (409), sem apagar nada.
CREATE TABLE IF NOT EXISTS tentativas_login (chave TEXT PRIMARY KEY, tentativas INTEGER NOT NULL DEFAULT 0, janela_inicio INTEGER NOT NULL DEFAULT 0, bloqueado_ate INTEGER NOT NULL DEFAULT 0);
ALTER TABLE tenants ADD COLUMN slug_trocado_em TEXT NOT NULL DEFAULT '';
INSERT OR IGNORE INTO tenants (tenant_id, nome, slug, slug_trocado_em) SELECT tenant_id, '', tenant_id, '' FROM owner_auth WHERE tenant_id != 'default' AND tenant_id NOT IN (SELECT tenant_id FROM tenants);
INSERT OR IGNORE INTO tenants (tenant_id, nome, slug, slug_trocado_em) SELECT DISTINCT tenant_id, '', tenant_id, '' FROM tenant_contas WHERE tenant_id != 'default' AND tenant_id NOT IN (SELECT tenant_id FROM tenants);
