// Política de Privacidade pública do facin.app — GET /privacidade.
//
// 100% pública por construção: vive fora de /api/*, e o guarda do dono em
// index.ts só cobre /api/*. Servida pelo Worker (HTML no corpo da
// resposta, sem JS do SPA) — por isso o wrangler.toml inclui
// "/privacidade" no run_worker_first; sem isso o SPA fallback serviria o
// index.html e a política não estaria no HTML. É a URL que o Google pede
// na tela de consentimento OAuth.

export const PRIVACIDADE_HTML = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Política de Privacidade — facin.app</title>
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #fafaf7;
    color: #1c1917;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    line-height: 1.6;
  }
  main { max-width: 40rem; margin: 0 auto; padding: 2.5rem 1.25rem 3rem; }
  .marca {
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #15803d;
    margin: 0;
  }
  h1 { font-size: 1.75rem; line-height: 1.25; letter-spacing: -0.02em; margin: 1.5rem 0 0.5rem; }
  h2 { font-size: 1.125rem; margin: 2rem 0 0.5rem; color: #15803d; }
  p, li { margin: 0.5rem 0; }
  ul { padding-left: 1.25rem; }
  a { color: #15803d; }
  .voltar { display: inline-block; margin-top: 2.5rem; font-weight: 600; text-decoration: none; }
  footer { margin-top: 2.5rem; padding-top: 1rem; border-top: 1px solid #e7e5e4; color: #78716c; font-size: 0.875rem; }
</style>
</head>
<body>
<main>
  <p class="marca">facin.app</p>
  <h1>Política de Privacidade</h1>
  <p>O facin.app é a plataforma de agendamento e gestão para oficinas mecânicas. Esta política explica quais dados coletamos, para que usamos e como pedir a exclusão deles.</p>

  <h2>Dados que coletamos</h2>
  <ul>
    <li><strong>Do cliente final</strong>, que agenda um horário: nome, telefone, veículo e placa, agendamentos e serviços escolhidos.</li>
    <li><strong>Do dono da oficina:</strong> quando ele entra com a conta Google, nome e e-mail da conta Google; quando cria a conta com e-mail e senha, o e-mail informado.</li>
  </ul>

  <h2>Para que usamos os dados</h2>
  <p>Usamos os dados para o agendamento, a ordem de serviço, o histórico do veículo e os lembretes.</p>

  <h2>Compartilhamento</h2>
  <p>Não vendemos os seus dados nem os compartilhamos com terceiros, exceto o necessário para o aplicativo funcionar: hospedagem na Cloudflare e login via Google.</p>

  <h2>Exclusão dos dados</h2>
  <p>Para pedir a exclusão dos seus dados, fale com a oficina onde você agendou, ou escreva para o contato da oficina. Apagamos os dados do cliente (nome, telefone, veículo e histórico de ordens de serviço) em até 30 dias.</p>

  <p><a class="voltar" href="/">← Voltar para o agendamento</a></p>
  <footer>facin.app — agendamento e gestão para oficinas mecânicas.</footer>
</main>
</body>
</html>`;

export function registerPrivacidadeRoute(app: {
  get: (path: string, handler: (c: { html: (body: string) => Response }) => Response) => void;
}): void {
  app.get("/privacidade", (c) => c.html(PRIVACIDADE_HTML));
}
