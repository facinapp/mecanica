# facin.app — Mecânica (piloto)

Agendamento público e gestão para oficinas mecânicas, na plataforma **facin.app**.
Uma oficina, um Worker, um D1. O cliente agenda em 3 passos, sem aplicativo e sem
cadastro; a ordem de serviço (OS) nasce do agendamento, com placa, mecânico,
serviços, peças e caixa do dia.

> A página é da oficina. A marca é **facin.app**.
> O painel exige conta (e-mail e senha) e um PIN de 4 a 8 números.
> As APIs do dono exigem o token da conta, assinado com o segredo da
> oficina. Não há modo aberto nem Cloudflare Access.

## Stack

- **Hono** + **Cloudflare Workers** + **D1** (`db-mecanica`)
- **Preact** + **Tailwind CSS 4** (mobile-first, fundo claro quente, verde de crescimento)
- Testes: `node --test` contra SQLite em memória, com o `schema.sql` real

## Estrutura

```
src/server/
  index.ts            Worker Hono (liga o D1, semeia, registra as rotas)
  schema.sql          DDL apenas — clients, vehicles, services, parts,
                      mechanics, orders, order_services, order_parts, _meta
  seed.ts             Dados de EXEMPLO em PT-BR (piloto, nada real)
  db.ts               Adaptador mínimo (D1 no Worker, SQLite nos testes)
  scheduling.ts       Anti-conflito de agenda (intervalos semi-abertos)
  core/               Núcleo comum dos apps facin (PBKDF2 + JWT, limite de
                      tentativas, Pix, SDK do thelinkpays). Não editar aqui.
  migrations/         SQL para bancos existentes (005-seguranca.sql)
  lib/
    whatsapp.ts       Links wa.me (só link, sem API paga, sem bot, sem cron)
    tenancy.ts        tenant_id em todas as queries
    identifiers.ts    OS-1, OS-2… (contador atômico único do banco)
    settings.ts       Expediente padrão: seg–sáb 08:00–18:00, domingo fechado
    orders.ts         Status da OS, baixa de estoque, caixa do dia (puras)
    create-order.ts   Criação de OS (pública e do dono, mesma regra)
  routes/
    public.ts         /api/public/* — serviços, mecânicos, disponibilidade,
                      criar agendamento
    owner.ts          /api/owner/* e CRUD — resumo do dia, OS, peças, caixa
    privacidade.ts    GET /privacidade (PT-BR)
src/client/
  public/landing.tsx  Vitrine da oficina
  public/agendar.tsx  Agendamento em 3 passos (Serviço · Horário · Seus dados)
  app.tsx             Painel do dono (Hoje, OS, Veículos, Peças, Serviços,
                      Mecânicos, Caixa do dia)
src/shared/
  format.ts           Máscaras pt-BR: telefone, data, hora, placa, R$
  mensagens.ts        wa.me + textos de confirmação/lembrete
```

## Status da OS

`Agendado → Em execução → Pronto → Entregue` (com `Aguardando peça` no meio e
`Cancelado` como saída). A conclusão financeira é **Entregue**: exige forma de
pagamento (pix, dinheiro ou cartão) e trava a comissão % do mecânico.
Cancelar uma OS devolve as peças ao estoque.

## Desenvolvimento

```bash
npm install
npm test          # node --test — libs puras + API real contra SQLite
npm run build     # vite build → dist/
```

Deploy do staging (a partir de `~/workspace/facin`, com o token facin):

```bash
python3 run_wrangler.py d1 execute db-mecanica --remote --file=src/server/schema.sql
python3 run_wrangler.py deploy
```

Staging: https://facin-mecanica.facin.workers.dev

## Vars (no `[vars]` do `wrangler.toml`. O deploy apaga variáveis definidas fora do arquivo)

| Var | Valor piloto | Falta (valor real do dono) |
| --- | --- | --- |
| `FACIN_TENANT_ID` | `default` | — |
| `FACIN_SHOP_NAME` | `Oficina Piloto` | nome real da oficina |
| `FACIN_PIX_CHAVE` | ausente | chave Pix do piloto `default` |
| `FACIN_PIX_NOME` | ausente | nome do recebedor Pix do piloto |
| `FACIN_PIX_CIDADE` | ausente | cidade do recebedor Pix do piloto |
| `FACIN_WHATSAPP` | ausente | WhatsApp do piloto (só link wa.me) |

As variáveis de Pix, WhatsApp e nome valem só para o tenant piloto
`default`. Cada oficina cadastra o próprio Pix (chave, nome, cidade) e
WhatsApp em Ajustes; sem isso, nenhum código Pix nem link de WhatsApp
aparece. Nada é inventado como real. Não existe PIN global: cada oficina
tem PIN e `jwt_secret` próprios em `owner_auth`.

Segredo opcional `FACIN_SUPORTE_TOKEN` (Settings › Variables and secrets,
tipo Secret): liga `POST /api/suporte/plano`, com o header `x-facin-suporte`.

## Segurança

O que o servidor garante (testes em `src/server/seguranca.test.ts`):

- Rotas do dono só com o token da própria oficina (assinado com o
  `jwt_secret` dela). Sem token, 401, mesmo numa instalação sem PIN.
  Cloudflare Access, modo aberto e PIN por variável de ambiente não existem.
- `/api/auth/ativar` só cria a primeira conta do piloto `default` numa
  instalação nova (sem nenhuma conta nem segredo de dono no banco) e só com
  o header `x-facin-suporte` igual a `FACIN_SUPORTE_TOKEN`. Oficina nova
  nasce em `/api/auth/cadastro`.
- Endereço (slug) em uso se qualquer tabela com `tenant_id` tiver linha
  dele (oficina antiga sem linha em `tenants` também): cadastro e troca de
  endereço dão 409 e nada é apagado.
- Limite de tentativas no D1 (`tentativas_login`), contado antes de conferir
  numa instrução só (rajada em paralelo não passa), com teto por janela e
  por dia no login: PIN por oficina e por IP, senha por e-mail e por IP,
  `/api/auth/recuperar` por e-mail, pela oficina do e-mail (mesmo contador
  do PIN) e por IP, cadastro e ativação por IP (o cadastro conta depois de
  validar o formulário), senha atual no painel por oficina
  (`painel:<tenant>`, não trava o login do dono). Bloqueado, 429.
- Trocar ou recuperar a senha, trocar o PIN e remover um acesso renovam o
  segredo da oficina: todo token antigo para de valer.
- Criar ou trocar o PIN, criar ou remover acesso pedem a senha da conta
  principal (a do cadastro); a conta principal não sai. PIN novo tem de 6 a
  8 números; o PIN antigo de 4 ainda entra até ser trocado.
- Agenda pública: 30 agendamentos por hora por IP em cada oficina, contados
  só depois de validar o pedido e conferir o horário; a OS de lá só conta no
  grátis quando o dono a aceita (e aceitar respeita o limite do plano);
  `?tenant=` de oficina que não existe responde 404.
- Corridas: um horário de um mecânico vira uma OS só (INSERT condicional),
  estoque nunca fica negativo nem volta em dobro, status da OS muda uma vez
  por clique, troca de endereço vale uma vez mesmo com pedidos simultâneos.
- CSV de relatórios: célula que começa com `= + - @` vira texto.
- `/api/auth/recuperar` confere o PIN da oficina dona do e-mail e troca só a
  senha desse e-mail.
- Senha e PIN em PBKDF2 (`src/server/core/cripto.ts`); hash antigo é refeito
  no próximo login certo.
- Plano pago só pelo thelinkpays ou pelo suporte. O dono só volta ao grátis.
- Ids do body (`mechanic_id`, `client_id`, serviços, peças) conferidos na
  oficina; todo JOIN filtra `tenant_id`.
- A agenda pública não mostra nome de outro cliente em conflito de horário.
- Número `OS-N` por contador atômico único do banco.
- Endereço público (`slug`) trocado uma vez, só antes do plano pago.

Migração a aplicar em bancos existentes, antes do merge:
`src/server/migrations/005-seguranca.sql`.

O núcleo comum (`src/server/core/`) é igual nos 20 apps facin; não edite
aqui (ver `src/server/core/README.md`).

## Origem

Fork de `fvandrad/oficina-mecanica` (MIT), usado como referência de domínio
(clientes, veículos por placa, serviços, peças, OS). O cliente novo é Preact +
Tailwind na linguagem facin; o backend novo é Hono + D1 — o React + MUI +
JSON Server da base não foi carregado.

## Licença

MIT — ver `LICENSE`.

## Plano pago pelo thelinkpays

O plano pago deste app é vendido como assinatura no [thelinkpays](https://thelinkpays.com).
O app conta o uso no plano grátis e, quando o dono quer mais, o botão
"Assinar o plano pago" abre o checkout no thelinkpays. Ao voltar, o app
confere o plano e libera o pago.

- `THELINKPAYS_URL` fica em `wrangler.toml` (`[vars]`).
- `THELINKPAYS_SECRET` (chave `tlp_sk_…`) é segredo do Worker: no painel da
  Cloudflare, em Settings › Variables and secrets, tipo Secret. A chave sai do
  Studio do thelinkpays, em Apps, e aparece uma vez só.
- Sem a chave, o plano pago é ativado pelo suporte (`/api/suporte/plano`).
- Publicação: cada merge no branch principal publica pelo Workers Builds.
