import { useState } from "preact/hooks";
import { api, setToken, type Sessao } from "../api.ts";
import { Campo, Marca } from "../ui.tsx";

type Modo = "entrar" | "esqueci" | "ativar" | "criar";

export function LoginScreen(props: { onOk: (sessao: Sessao) => void }) {
  const inicial: Modo = new URLSearchParams(location.search).get("criar") === "1" ? "criar" : "entrar";
  const [modo, setModo] = useState<Modo>(inicial);
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [nome, setNome] = useState("");
  const [slug, setSlug] = useState("");
  const [pin, setPin] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function enviar(e: Event) {
    e.preventDefault();
    setErro("");
    setOcupado(true);
    try {
      if (modo === "entrar") {
        const r = await api<Sessao>("POST", "/api/auth/login", { email, senha });
        setToken(r.token);
        props.onOk(r);
      } else if (modo === "esqueci") {
        const r = await api<Sessao>("POST", "/api/auth/recuperar", { email, pin, senha_nova: senha });
        setToken(r.token);
        props.onOk({ ...r, tem_pin: true, nome: nome || "Oficina" });
      } else if (modo === "ativar") {
        const r = await api<Sessao>("POST", "/api/auth/ativar", { email, senha, nome });
        setToken(r.token);
        props.onOk(r);
      } else {
        const r = await api<Sessao>("POST", "/api/auth/cadastro", { email, senha, nome, slug: slug.trim() || undefined });
        setToken(r.token);
        props.onOk(r);
      }
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não deu certo agora. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  }

  const titulo = {
    entrar: "Entre para ver o dia",
    esqueci: "Trocar a senha",
    ativar: "Primeira conta desta oficina",
    criar: "Cadastrar a oficina",
  }[modo];

  const lede = {
    entrar: "Use o e-mail e a senha da oficina. O PIN serve para o celular e para recuperar a senha.",
    esqueci: "Informe o e-mail, o PIN da oficina e a senha nova.",
    ativar: "Esta oficina ainda não tem conta. Crie o e-mail e a senha uma vez.",
    criar: "Uma oficina nova, com a agenda e o caixa separados.",
  }[modo];

  return (
    <div class="shell">
      <div class="pad">
        <div class="brand-row" style="margin-top:18px">
          <Marca />
          <div>
            <p class="brand">facin.app</p>
            <p class="shop">Oficinas</p>
          </div>
        </div>
        <h1 class="titulo" style="margin-top:28px">{titulo}</h1>
        <p class="lede">{lede}</p>
        <form onSubmit={enviar} class="stack">
          {(modo === "ativar" || modo === "criar") && (
            <Campo label="Nome da oficina" value={nome} onInput={setNome} autoComplete="organization" />
          )}
          <Campo label="E-mail" value={email} onInput={setEmail} type="email" inputMode="email" autoComplete="username" />
          {modo === "esqueci" && (
            <Campo label="PIN da oficina" value={pin} onInput={setPin} inputMode="numeric" placeholder="4 a 6 números" />
          )}
          <Campo
            label={modo === "esqueci" ? "Senha nova" : "Senha"}
            value={senha}
            onInput={setSenha}
            type="password"
            autoComplete={modo === "entrar" ? "current-password" : "new-password"}
          />
          {modo === "criar" && (
            <Campo label="Endereço da página (opcional)" value={slug} onInput={setSlug} placeholder="minha-oficina" />
          )}
          {erro && <p class="erro">{erro}</p>}
          <button class="btn-primary" type="submit" disabled={ocupado}>
            {ocupado ? "Aguarde…" : modo === "entrar" ? "Entrar" : modo === "esqueci" ? "Trocar senha" : "Criar conta"}
          </button>
        </form>
        <div class="stack">
          {modo !== "entrar" && <button type="button" class="btn-quiet" onClick={() => { setModo("entrar"); setErro(""); }}>Voltar ao login</button>}
          {modo === "entrar" && (
            <>
              <button type="button" class="btn-quiet" onClick={() => { setModo("esqueci"); setErro(""); }}>Esqueci a senha</button>
              <button type="button" class="btn-secondary" onClick={() => { setModo("ativar"); setErro(""); }}>Primeiro acesso desta oficina</button>
              <button type="button" class="btn-secondary" onClick={() => { setModo("criar"); setErro(""); }}>Cadastrar outra oficina</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
