import { useEffect, useState } from "preact/hooks";
import { api, ErroApi, setToken, type PlanoVista } from "../api.ts";
import { Erro, Esqueleto, Titulo } from "../ui.tsx";
import { FaixaPlano } from "../components/faixa-plano.tsx";
import { AssinarThelinkpays, useThelinkpays } from "../components/assinar-thelinkpays.tsx";

// O plano pago vem da assinatura no thelinkpays ou do suporte. O dono só
// pode voltar o registro para o grátis.
const ACOES: { id: string; rotulo: string; confirma: string }[] = [
  { id: "gratis", rotulo: "Voltar ao grátis", confirma: "Voltar o registro para o grátis?" },
];

export function PlanoScreen() {
  const tlp = useThelinkpays();
  const [plano, setPlano] = useState<PlanoVista | null>(null);
  const [confirma, setConfirma] = useState("");
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [nome, setNome] = useState("");
  const [acessos, setAcessos] = useState<{ id: number; email: string; nome: string }[]>([]);
  const [remover, setRemover] = useState(0);
  // Criar ou remover acesso pede a senha da conta principal (a do cadastro):
  // um aparelho com a sessão aberta não basta para pôr ou tirar gente.
  const [senhaDono, setSenhaDono] = useState("");

  function carregar() {
    setCarregando(true);
    setErro("");
    api<{ acessos: { id: number; email: string; nome: string }[] }>("GET", "/api/owner/acessos")
      .then((r) => setAcessos(r.acessos ?? []))
      .catch(() => setAcessos([]));
    api<PlanoVista>("GET", "/api/owner/plano")
      .then(setPlano)
      .catch((e) => setErro(e instanceof Error ? e.message : "Não consegui abrir o plano."))
      .finally(() => setCarregando(false));
  }

  useEffect(() => { carregar(); }, []);

  async function registrar(acao: string) {
    setErro("");
    setOk("");
    try {
      const r = await api<PlanoVista & { aviso_preco?: string }>("POST", "/api/owner/plano", { acao });
      setPlano(r);
      setOk(r.aviso_preco || "Registro salvo. Sem cobrança automática.");
      setConfirma("");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui registrar.");
    }
  }

  async function acesso(e: Event) {
    e.preventDefault();
    setErro("");
    setOk("");
    try {
      await api("POST", "/api/owner/acessos", { email, senha, nome, senha_atual: senhaDono });
      setEmail("");
      setSenha("");
      setNome("");
      setSenhaDono("");
      setOk("Acesso anotado. A pessoa entra com o e-mail e a senha.");
      carregar();
    } catch (err) {
      setErro(err instanceof ErroApi ? err.message : "Não consegui anotar o acesso.");
    }
  }

  async function removerAcesso(id: number) {
    setErro("");
    setOk("");
    try {
      // O segredo da oficina é renovado: quem saiu perde o acesso na hora.
      const r = await api<{ token: string }>("DELETE", `/api/owner/acessos/${id}`, { senha_atual: senhaDono });
      setToken(r.token);
      setRemover(0);
      setSenhaDono("");
      setOk("Acesso removido. Quem estava com ele precisa entrar de novo.");
      carregar();
    } catch (err) {
      setErro(err instanceof ErroApi ? err.message : "Não consegui remover o acesso.");
    }
  }

  if (carregando) return <Esqueleto />;
  if (!plano) return <Erro mensagem={erro || "Não consegui abrir o plano."} onTentar={carregar} />;

  return (
    <div>
      <Titulo titulo="Plano da oficina" lede="O grátis cobre o pátio começando. O pago é proposta, até a decisão do facin. Registrar aqui só anota." />
      <FaixaPlano plano={plano} />
      {plano.expirado && <p class="aviso" style="margin-top:12px">O período registrado acabou. A oficina voltou ao grátis.</p>}
      {erro && <div style="margin-top:12px"><Erro mensagem={erro} onTentar={carregar} /></div>}
      {ok && <p class="card" style="margin-top:12px;background:#E3F1EA;color:#0D4F2F;font-weight:650">{ok}</p>}

      <div class="card" style="margin-top:14px">
        <p style="margin:0;font-weight:700">Acessos ao painel</p>
        <p class="lede">{plano.usuarios_usados} de {plano.usuarios_limite} em uso{plano.usuarios_extras ? `, com ${plano.usuarios_extras} extra anotado` : ""}.</p>
        {acessos.length > 1 && acessos.map((a) => (
          <div key={a.id} style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px">
            <span>{a.nome || a.email} <span class="lede">{a.email}</span></span>
            {remover === a.id
              ? <button type="button" class="btn-primary" onClick={() => removerAcesso(a.id)}>Confirmar</button>
              : <button type="button" class="btn-secondary" onClick={() => setRemover(a.id)}>Remover</button>}
          </div>
        ))}
        {remover !== 0 && (
          <label style="display:block;margin-top:10px"><span class="label">Senha da conta principal</span>
            <input class="field" type="password" autocomplete="current-password" value={senhaDono} onInput={(e) => setSenhaDono((e.target as HTMLInputElement).value)} />
          </label>
        )}
      </div>

<AssinarThelinkpays estado={tlp} />
      {!tlp?.ligado && (<>
      <h2 class="titulo" style="font-size:1.25rem;margin-top:22px">Proposta em estudo</h2>
      <div class="stack">
        {(plano.proposta ?? []).map((item) => (
          <article key={item.id} class="card">
            <p style="margin:0;font-weight:700">{item.nome}</p>
            <p style="margin:6px 0 0;font-size:1.25rem;font-weight:750;color:#12663D">{item.valor}</p>
            {item.anual && <p class="lede" style="margin:0">{item.anual}</p>}
            <p class="lede">{item.detalhe}</p>
            <p class="lede">Ainda sem cobrança.</p>
          </article>
        ))}
      </div>

      <h2 class="titulo" style="font-size:1.25rem;margin-top:22px">Registro manual</h2>
      <p class="lede">O plano pago é ativado pela assinatura ou pelo suporte do facin. Aqui dá só para voltar ao grátis.</p>
      <div class="stack">
        {ACOES.map((a) => (
          <div key={a.id}>
            {confirma !== a.id && (
              <button type="button" class={a.id === "gratis" ? "btn-secondary" : "btn-primary"} onClick={() => setConfirma(a.id)}>{a.rotulo}</button>
            )}
            {confirma === a.id && (
              <div class="card">
                <p style="margin:0;font-weight:650">{a.confirma}</p>
                <div class="stack" style="grid-template-columns:1fr 1fr">
                  <button type="button" class="btn-secondary" onClick={() => setConfirma("")}>Voltar</button>
                  <button type="button" class="btn-primary" onClick={() => registrar(a.id)}>Confirmar</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      </>)}
      <form onSubmit={acesso} class="card" style="margin-top:16px">
        <p style="margin:0;font-weight:700">Novo acesso</p>
        <p class="lede">Quem entra vê a mesma oficina. O limite segue o plano registrado.</p>
        <label><span class="label">Nome</span><input class="field" value={nome} onInput={(e) => setNome((e.target as HTMLInputElement).value)} /></label>
        <label><span class="label">E-mail</span><input class="field" type="email" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} /></label>
        <label><span class="label">Senha</span><input class="field" type="password" autocomplete="new-password" value={senha} onInput={(e) => setSenha((e.target as HTMLInputElement).value)} /></label>
        <label><span class="label">Sua senha (conta principal)</span><input class="field" type="password" autocomplete="current-password" value={senhaDono} onInput={(e) => setSenhaDono((e.target as HTMLInputElement).value)} /></label>
        <button class="btn-secondary" style="margin-top:12px" type="submit">Anotar acesso</button>
      </form>
    </div>
  );
}
