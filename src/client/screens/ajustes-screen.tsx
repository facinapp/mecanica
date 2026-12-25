import { useEffect, useState } from "preact/hooks";
import { api, setToken, type Configuracoes, type DiaHorario, type Sessao } from "../api.ts";
import { Campo, Erro, Esqueleto, Titulo } from "../ui.tsx";

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

export function AjustesScreen(props: { sessao: Sessao; onSessao: (s: Sessao) => void; onSair: () => void }) {
  const [cfg, setCfg] = useState<Configuracoes | null>(null);
  const [slug, setSlug] = useState(props.sessao.slug);
  const [senhaAtual, setSenhaAtual] = useState("");
  const [senhaNova, setSenhaNova] = useState("");
  const [senhaPin, setSenhaPin] = useState("");
  const [pinNovo, setPinNovo] = useState("");
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");
  const [carregando, setCarregando] = useState(true);

  function carregar() {
    setCarregando(true);
    setErro("");
    api<{ configuracoes: Configuracoes; slug: string }>("GET", "/api/owner/configuracoes")
      .then((d) => { setCfg(d.configuracoes); setSlug(d.slug); })
      .catch((e) => setErro(e instanceof Error ? e.message : "Não consegui abrir os ajustes."))
      .finally(() => setCarregando(false));
  }

  useEffect(() => { carregar(); }, []);

  function setDia(i: number, patch: Partial<DiaHorario>) {
    if (!cfg) return;
    const atual = cfg.horarios[String(i)] ?? { aberto: false, inicio: "08:00", fim: "18:00" };
    setCfg({ ...cfg, horarios: { ...cfg.horarios, [String(i)]: { ...atual, ...patch } } });
  }

  async function salvar(e: Event) {
    e.preventDefault();
    if (!cfg) return;
    setErro("");
    setOk("");
    try {
      await api("PUT", "/api/owner/configuracoes", cfg);
      if (slug && slug !== props.sessao.slug) {
        const r = await api<{ slug: string; token: string }>("POST", "/api/owner/slug", { slug });
        setToken(r.token);
        props.onSessao({ ...props.sessao, slug: r.slug, nome: cfg.nome || props.sessao.nome });
      } else {
        props.onSessao({ ...props.sessao, nome: cfg.nome || props.sessao.nome });
      }
      setOk("Dados da oficina salvos.");
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não consegui salvar.");
    }
  }

  async function trocarSenha(e: Event) {
    e.preventDefault();
    setErro("");
    setOk("");
    try {
      // A troca renova o segredo da oficina: o token antigo (e qualquer
      // cópia roubada) para de valer, e este aparelho fica com o novo.
      const r = await api<{ token: string }>("POST", "/api/auth/senha", { senha_atual: senhaAtual, senha_nova: senhaNova });
      setToken(r.token);
      setSenhaAtual("");
      setSenhaNova("");
      setOk("Senha trocada. Os outros aparelhos precisam entrar de novo.");
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não consegui trocar a senha.");
    }
  }

  async function trocarPin(e: Event) {
    e.preventDefault();
    setErro("");
    setOk("");
    try {
      const r = await api<{ token: string }>("POST", "/api/auth/pin/trocar", { senha_atual: senhaPin, pin: pinNovo });
      setToken(r.token);
      setSenhaPin("");
      setPinNovo("");
      setOk("PIN trocado. Os outros aparelhos precisam entrar de novo.");
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não consegui trocar o PIN.");
    }
  }

  if (carregando) return <Esqueleto />;
  if (!cfg) return <Erro mensagem={erro || "Não consegui abrir os ajustes."} onTentar={carregar} />;

  return (
    <div>
      <Titulo titulo="Ajustes da oficina" lede="Nome, endereço, horário, Pix e a página pública." />
      {erro && <div style="margin-top:12px"><Erro mensagem={erro} onTentar={carregar} /></div>}
      {ok && <p class="card" style="margin-top:12px;background:#E3F1EA;color:#0D4F2F;font-weight:650">{ok}</p>}
      <form onSubmit={salvar} class="stack">
        <Campo label="Nome" value={cfg.nome} onInput={(v) => setCfg({ ...cfg, nome: v })} />
        <Campo label="Endereço" value={cfg.endereco} onInput={(v) => setCfg({ ...cfg, endereco: v })} />
        <Campo label="Telefone" value={cfg.telefone} onInput={(v) => setCfg({ ...cfg, telefone: v })} inputMode="tel" />
        <Campo label="WhatsApp" value={cfg.whatsapp} onInput={(v) => setCfg({ ...cfg, whatsapp: v })} inputMode="tel" />
        <Campo label="E-mail do controlador (LGPD)" value={cfg.email_controlador} onInput={(v) => setCfg({ ...cfg, email_controlador: v })} inputMode="email" />
        <Campo label="Chave Pix" value={cfg.pix_chave} onInput={(v) => setCfg({ ...cfg, pix_chave: v })} placeholder="CPF, CNPJ, +55 celular, e-mail ou chave aleatória" />
        <Campo label="Nome no Pix" value={cfg.pix_nome} onInput={(v) => setCfg({ ...cfg, pix_nome: v })} placeholder="Como aparece no app do banco" />
        <Campo label="Cidade no Pix" value={cfg.pix_cidade} onInput={(v) => setCfg({ ...cfg, pix_cidade: v })} />
        <Campo label="Endereço da página" value={slug} onInput={setSlug} placeholder="minha-oficina" />
        <p class="lede" style="margin:0">O endereço da página pode ser trocado uma vez, antes do plano pago. Depois, pelo suporte.</p>
        {slug && <a href={`/p/${slug}`} style="color:#12663D;font-weight:650">Ver página pública</a>}
        <p style="margin:8px 0 0;font-weight:700">Expediente</p>
        {DIAS.map((nome, i) => {
          const h = cfg.horarios[String(i)] ?? { aberto: i !== 0, inicio: "08:00", fim: "18:00" };
          return (
            <div key={nome} class="card">
              <label style="display:flex;align-items:center;gap:8px;font-weight:650">
                <input type="checkbox" checked={h.aberto} onChange={(e) => setDia(i, { aberto: (e.target as HTMLInputElement).checked })} />
                {nome}
              </label>
              {h.aberto && (
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                  <label><span class="label">Abre</span><input class="field" value={h.inicio} onInput={(e) => setDia(i, { inicio: (e.target as HTMLInputElement).value })} /></label>
                  <label><span class="label">Fecha</span><input class="field" value={h.fim} onInput={(e) => setDia(i, { fim: (e.target as HTMLInputElement).value })} /></label>
                </div>
              )}
            </div>
          );
        })}
        <button class="btn-primary" type="submit">Salvar ajustes</button>
      </form>
      <form onSubmit={trocarSenha} class="card" style="margin-top:16px">
        <p style="margin:0;font-weight:700">Trocar a senha</p>
        <Campo label="Senha atual" value={senhaAtual} onInput={setSenhaAtual} type="password" />
        <Campo label="Senha nova" value={senhaNova} onInput={setSenhaNova} type="password" />
        <button class="btn-secondary" style="margin-top:12px" type="submit">Trocar senha</button>
      </form>
      <form onSubmit={trocarPin} class="card" style="margin-top:16px">
        <p style="margin:0;font-weight:700">Trocar o PIN</p>
        <p class="lede">De 6 a 8 números. Pede a senha da conta principal (a do cadastro).</p>
        <Campo label="Senha atual" value={senhaPin} onInput={setSenhaPin} type="password" />
        <Campo label="PIN novo" value={pinNovo} onInput={(v) => setPinNovo(v.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" />
        <button class="btn-secondary" style="margin-top:12px" type="submit">Trocar PIN</button>
      </form>
      <button type="button" class="btn-quiet" onClick={props.onSair}>Sair</button>
    </div>
  );
}
