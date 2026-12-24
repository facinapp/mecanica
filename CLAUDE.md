# facin.app · mecanica

Agendamento público, ordens de serviço, peças e caixa para oficinas mecânicas. Um dos 20 apps da facin, vendido por assinatura no thelinkpays. Worker `facin-mecanica`, D1 `db-mecanica`; o README aponta o staging em `facin-mecanica.facin.workers.dev`.

## Comandos

```bash
npm ci
npm test         # node --test com SQLite em memória, um arquivo por vez; 63 testes em ~3 s
npm run build    # vite build, gera dist/
```

Não existe lint nem typecheck: `npx tsc --noEmit` falha no código atual (305 erros) e o `eslint.config.js` é resto do projeto de origem, sem eslint instalado. A prova de que uma mudança funciona é `npm test` e `npm run build` passando. O CI (`.github/workflows/ci.yml`) roda os dois em todo PR.

## Mapa

- `src/server/index.ts`: entrada do Worker. Monta o app Hono e a guarda de `/api/*`. O conjunto `abertos` e o prefixo `/api/public/` são as únicas rotas de API sem login; todo o resto passa por `requireOwner` e o tenant do pedido vira o do token.
- `src/server/routes/`: `public` (vitrine e agendamento), `owner` (OS, CRUD de clientes, veículos, peças, serviços, mecânicos), `auth`, `plano`, `thelinkpays`, `privacidade`.
- `src/server/lib/`: `auth.ts` é **própria deste app** (conta com e-mail e senha, PIN de 4 a 6 dígitos, `jwt_secret` aleatório por tenant; sem login Google, sem `FACIN_OWNER_PIN`, sem modo piloto). `tenancy.ts` resolve a loja das rotas públicas. `plano.ts`, `thelinkpays.ts` e `thelinkpays-sdk.ts` cuidam do plano e dos limites.
- `src/server/schema.sql`: o schema inteiro; os testes sobem este arquivo num SQLite em memória (`test-db.ts`). `src/server/migrate.ts` (`ensureSchema`) cria no D1 as tabelas das fases 2 e 3 com `CREATE IF NOT EXISTS`; `src/server/migrations/004-plg.sql` é a migração do plano.
- `src/client/`: painel em Preact e Tailwind 4 (entrada `src/client/main.tsx`, a que o `index.html` carrega). `src/shared/`: código dos dois lados.
- **Código morto** (React + MUI + JSON Server do fork de origem, sem dependência no `package.json` e fora do build): `src/App.tsx`, `src/main.tsx`, `src/pages/`, `src/components/`, `src/App.css`, `src/index.css`, `src/assets/`, `src/vite-env.d.ts`, `public/vite.svg`, `db.json`, `eslint.config.js`, `tsconfig.app.json`, `tsconfig.node.json`. Não edite nem use como referência.

## Regras que não podem quebrar

1. **Toda query filtra `tenant_id`.** Cada oficina cliente é um tenant dentro do mesmo D1. Um id que chega no corpo ou na URL (`client_id`, `vehicle_id`, `mechanic_id`, `part_id`...) é conferido contra o tenant antes de usar, e todo JOIN repete o filtro.
   Estado atual: `PATCH /api/orders/:id` aceita `mechanic_id` livre (`routes/owner.ts:293`), `POST/PATCH /api/vehicles` grava `client_id` sem conferir (`routes/owner.ts:358`) e os JOINs de `clients`, `vehicles` e `mechanics` não filtram tenant (`routes/owner.ts:48-50`, `81-83`).
2. **Sem credencial válida, `/api/*` responde 401.** Não existe modo aberto. Rota nova de API nasce protegida; só entra em `abertos` ou em `/api/public/` com motivo escrito no PR. O PIN só é criado ou trocado por dono logado.
   Estado atual: `/api/auth/ativar` é aberta e só exige o JWT do Access quando o Access está configurado; sem as vars, qualquer um cria a primeira conta de um tenant sem conta (`routes/auth.ts:95-123`). `/api/auth/pin`, `/api/auth/login` e `/api/auth/recuperar` não têm limite de tentativas, e o `/recuperar` troca a senha só com e-mail e PIN (`routes/auth.ts:152-169`, `186-202`).
3. **Rota pública não devolve dado pessoal só com o telefone** e não dispara chamada ao thelinkpays.
   Estado atual: o 409 de `POST /api/public/agendamentos` devolve o nome do cliente que ocupa o horário (`lib/create-order.ts:52`, `routes/public.ts:244`), e o agendamento anônimo consome a cota de OS do plano grátis (`lib/create-order.ts:164`).
4. **O plano só muda pelo thelinkpays ou pelo suporte.** O dono não se promove sozinho.
   Estado atual: `POST /api/owner/plano` só é bloqueado quando o thelinkpays está ligado (`routes/thelinkpays.ts:15-20`); sem `THELINKPAYS_SECRET` o dono ainda registra `pago` sozinho (`routes/plano.ts:45-54`).
5. **Segredos nunca entram no git**: `THELINKPAYS_SECRET` é secret do Worker; PIN, senha e `jwt_secret` ficam no D1. `wrangler.toml` só leva vars públicas.

Mudança que encosta em auth, tenancy, cobrança ou rota pública vem com teste que prova a regra (por exemplo, a oficina B tentando ler a oficina A e recebendo 404 ou 401).

## Testes

Não existe `makeClient`. Cada arquivo monta o seu: `makeTestDb()` de `src/server/test-db.ts`, `createApp()` e `app.request(path, init, { DB: db, ...env })`. Para agir como dono, crie a conta por `/api/auth/cadastro` e mande o `Authorization: Bearer` devolvido; sem token toda rota do dono dá 401. O `npm test` usa `--test-concurrency=1` porque `migrate.ts` e `lib/access.ts` guardam estado no módulo (`resetSchemaReadyForTests`, `resetAccessCacheForTests`). Os testes ficam em `src/**/*.test.ts`.

## Entrega

- Branch padrão: `main`. O README diz que **todo merge nela publica** pelo Workers Builds. Por isso o trabalho termina em PR aberto com CI verde; merge e deploy são do Tales.
- Nunca rodar `wrangler deploy`, `wrangler d1 execute --remote` nem `wrangler secret` (nem o `run_wrangler.py` do README) sem pedido explícito.
- Mudança de schema: `schema.sql` sozinho não altera o D1 que já tem dados. Inclua a mudança em `src/server/migrate.ts` ou em `src/server/migrations/` e diga no PR qual comando o Tales precisa rodar.
- Faça o que foi pedido. Não corrija, otimize nem estenda nada fora do pedido, a menos que o pedido não funcione sem isso; o que encontrar pelo caminho vai como nota no PR.
- Antes de dizer que terminou, rode `npm test` e `npm run build` e relate o resultado real.

## Os outros 19 apps

Os repositórios `facinapp/*` nasceram do mesmo molde e repetem `lib/tenancy.ts` e a camada do thelinkpays. A `lib/auth.ts` e a `routes/auth.ts` daqui são diferentes das dos outros (o plano é trocá-las pelo núcleo comum). Uma correção em arquivo compartilhado quase sempre vale para os outros, então avise no PR em vez de corrigir só aqui em silêncio.
