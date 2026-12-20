import { useEffect, useState } from "preact/hooks";
import { api, ErroApi, type PlanoVista } from "../api.ts";
import { Erro, Esqueleto, Titulo } from "../ui.tsx";
import { FaixaPlano } from "../components/faixa-plano.tsx";
import { AssinarThelinkpays, useThelinkpays } from "../components/assinar-thelinkpays.tsx";

const ACOES: { id: string; rotulo: string; confirma: string }[] = [
  { id: "pago", rotulo: "Registrar plano pago", confirma: "Anotar o plano pago? Não há cobrança." },
  { id: "equipe", rotulo: "Registrar oficina equipe", confirma: "Anotar a oficina equipe? Não há cobrança." },
  { id: "avulso", rotulo: "Registrar mês avulso", confirma: "Anotar 30 dias do plano pago? Não há cobrança." },
  { id: "anual", rotulo: "Registrar anual", confirma: "Anotar 12 meses do plano pago? Não há cobrança." },
  { id: "extra", rotulo: "Anotar acesso extra", confirma: "Anotar mais um acesso? Não há cobrança." },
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

  function carregar() {
    setCarregando(true);
    setErro("");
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
      await api("POST", "/api/owner/acessos", { email, senha, nome });
      setEmail("");
      setSenha("");
      setNome("");
      setOk("Acesso anotado. A pessoa entra com o e-mail e a senha.");
      carregar();
    } catch (err) {
      setErro(err instanceof ErroApi ? err.message : "Não consegui anotar o acesso.");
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
        <label><span class="label">Senha</span><input class="field" type="password" value={senha} onInput={(e) => setSenha((e.target as HTMLInputElement).value)} /></label>
        <button class="btn-secondary" style="margin-top:12px" type="submit">Anotar acesso</button>
      </form>
    </div>
  );
}
