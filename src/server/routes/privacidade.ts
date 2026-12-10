// Política de Privacidade pública. Fora de /api/*, então o guarda do dono
// não a alcança. O contato do controlador sai das configurações da oficina.
import { get } from "../db.ts";
import { tenantId } from "../lib/tenancy.ts";
import { getSettings } from "../lib/settings.ts";

function esc(value: string): string {
  return (value ?? "").replace(/[&<>"']/g, (ch) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch] ?? ch
  ));
}

export function renderPrivacidade(dados: {
  nome: string;
  email: string;
  telefone: string;
  endereco: string;
}): string {
  const linhas = [
    dados.nome ? `<li><strong>Oficina:</strong> ${esc(dados.nome)}</li>` : "",
    dados.email ? `<li><strong>E-mail:</strong> <a href="mailto:${esc(dados.email)}">${esc(dados.email)}</a></li>` : "",
    dados.telefone ? `<li><strong>Telefone:</strong> ${esc(dados.telefone)}</li>` : "",
    dados.endereco ? `<li><strong>Endereço:</strong> ${esc(dados.endereco)}</li>` : "",
  ].filter(Boolean);
  const controlador = linhas.length
    ? `<p>Quem decide sobre os dados dos clientes é a oficina.</p><ul>${linhas.join("")}</ul>`
    : `<p>Quem decide sobre os dados dos clientes é a oficina. Ela ainda não publicou e-mail, telefone nem endereço.</p>`;
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Política de Privacidade</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #F4F1EA; color: #181715; font-family: Outfit, system-ui, sans-serif; line-height: 1.6; }
  main { max-width: 480px; margin: 0 auto; padding: 2rem 1.25rem 3rem; }
  .marca { font-size: 1.25rem; font-weight: 700; color: #12663D; margin: 0; }
  h1 { font-size: 1.75rem; line-height: 1.2; margin: 1.25rem 0 0.5rem; }
  h2 { font-size: 1.05rem; margin: 1.75rem 0 0.4rem; color: #12663D; }
  p, li { margin: 0.4rem 0; }
  ul { padding-left: 1.2rem; }
  a { color: #12663D; }
  .voltar { display: inline-flex; align-items: center; margin-top: 2rem; font-weight: 600; text-decoration: none; min-height: 44px; }
  footer { margin-top: 2rem; padding-top: 1rem; border-top: 1px solid #D4CEC2; color: #57534C; font-size: 0.875rem; }
</style>
</head>
<body>
<main>
  <p class="marca">facin.app</p>
  <h1>Política de Privacidade</h1>
  <p>Esta página é da oficina em mecanica.facin.app. Aqui o cliente agenda o serviço do carro e a oficina guarda a ordem de serviço.</p>

  <h2>Dados que coletamos</h2>
  <ul>
    <li><strong>De quem agenda:</strong> nome, telefone, e-mail se for informado, veículo, placa e o serviço escolhido.</li>
    <li><strong>De quem cuida da oficina:</strong> e-mail e senha da conta, e um PIN numérico. A senha e o PIN ficam só como hash.</li>
  </ul>

  <h2>Para que usamos</h2>
  <p>Para marcar o horário, montar a ordem de serviço, lembrar o carro pela placa e fechar o caixa do dia.</p>

  <h2>Compartilhamento</h2>
  <p>Não vendemos esses dados. A hospedagem é da Cloudflare, para o aplicativo funcionar.</p>

  <h2>Exclusão</h2>
  <p>Para pedir a exclusão, fale com a oficina. Os dados do cliente (nome, telefone, veículo e ordens) saem em até 30 dias.</p>

  <h2>Controlador dos dados</h2>
  ${controlador}

  <h2>Contato do aplicativo</h2>
  <p>Dúvida sobre o aplicativo, e não sobre um horário: <a href="mailto:usefacin@gmail.com">usefacin@gmail.com</a>.</p>

  <p><a class="voltar" href="/">Voltar para o agendamento</a></p>
  <footer>mecanica.facin.app</footer>
</main>
</body>
</html>`;
}

export function registerPrivacidadeRoute(app: {
  get: (path: string, handler: (c: {
    req: { query: (name: string) => string | undefined };
    env?: Record<string, unknown>;
    get?: (key: string) => unknown;
    html: (body: string) => Response;
  }) => Promise<Response> | Response) => void;
}): void {
  app.get("/privacidade", async (c) => {
    const slug = c.req.query("slug") ?? "";
    let tenant = tenantId(c as never);
    if (slug) {
      const row = await get<{ tenant_id: string }>("SELECT tenant_id FROM tenants WHERE slug = ?", [slug]);
      if (row) tenant = row.tenant_id;
    }
    const settings = await getSettings(tenant).catch(() => null);
    const conta = await get<{ email: string }>(
      "SELECT email FROM tenant_contas WHERE tenant_id = ? LIMIT 1",
      [tenant],
    ).catch(() => null);
    const nomeOficina = await get<{ nome: string }>("SELECT nome FROM tenants WHERE tenant_id = ?", [tenant]).catch(() => null);
    return c.html(renderPrivacidade({
      nome: settings?.nome || nomeOficina?.nome || "",
      email: settings?.email_controlador || conta?.email || "",
      telefone: settings?.telefone || settings?.whatsapp || "",
      endereco: settings?.endereco || "",
    }));
  });
}
