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
CREATE TABLE IF NOT EXISTS tentativas_login (chave TEXT PRIMARY KEY, tentativas INTEGER NOT NULL DEFAULT 0, janela_inicio INTEGER NOT NULL DEFAULT 0, bloqueado_ate INTEGER NOT NULL DEFAULT 0);
ALTER TABLE tenants ADD COLUMN slug_trocado_em TEXT NOT NULL DEFAULT '';
