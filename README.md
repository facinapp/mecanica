# facin.app — Mecânica (piloto)

Agendamento público e gestão para oficinas mecânicas, na plataforma **facin.app**.
Uma oficina, um Worker, um D1. O cliente agenda em 3 passos, sem aplicativo e sem
cadastro; a ordem de serviço (OS) nasce do agendamento, com placa, mecânico,
serviços, peças e caixa do dia.

> A página é da oficina. A marca é **facin.app**.
> O painel exige conta (e-mail e senha) e um PIN de 4 a 6 números.
> O Cloudflare Access protege as páginas `/painel*`. As APIs do dono
> exigem o token da conta.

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
  lib/
    pix.ts            BR Code + CRC16 (sem chave, nenhum código é gerado)
    whatsapp.ts       Links wa.me (só link, sem API paga, sem bot, sem cron)
    tenancy.ts        tenant_id em todas as queries
    identifiers.ts    OS-1, OS-2… (contador por tenant)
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
| `FACIN_PIX_CHAVE` | ausente | chave Pix da oficina |
| `FACIN_PIX_NOME` | ausente | nome do recebedor Pix |
| `FACIN_PIX_CIDADE` | ausente | cidade do recebedor Pix |
| `FACIN_WHATSAPP` | ausente | WhatsApp da oficina (só link wa.me) |
| `FACIN_OWNER_PIN` | ausente | o PIN fica no banco, por oficina |
| `FACIN_JWT_SECRET` | ausente | cada oficina tem `jwt_secret` em `owner_auth` |

Sem `FACIN_PIX_CHAVE`, nenhum código Pix é gerado; sem `FACIN_WHATSAPP`,
nenhum link de WhatsApp aparece. Nada é inventado como real.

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
- Sem a chave, o app segue como antes (ativação manual pelo suporte).
- Publicação: cada merge no branch principal publica pelo Workers Builds.
