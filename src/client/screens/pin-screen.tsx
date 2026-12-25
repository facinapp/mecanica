import { useState } from "preact/hooks";
import { api, setToken } from "../api.ts";
import { Marca } from "../ui.tsx";

export function PinScreen(props: { onOk: () => void }) {
  const [pin, setPin] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function criar(e: Event) {
    e.preventDefault();
    setErro("");
    setOcupado(true);
    try {
      // Pede a senha: um token roubado sozinho não cria o PIN. O segredo
      // da oficina é renovado e este aparelho fica com o token novo.
      const r = await api<{ token: string }>("POST", "/api/auth/pin/criar", { pin, senha_atual: senha });
      setToken(r.token);
      props.onOk();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não deu certo agora. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div class="shell">
      <div class="pad">
        <div class="brand-row" style="margin-top:18px">
          <Marca />
          <div>
            <p class="brand">facin.app</p>
            <p class="shop">PIN da oficina</p>
          </div>
        </div>
        <h1 class="titulo" style="margin-top:28px">Crie o PIN</h1>
        <p class="lede">De 6 a 8 números. Ele abre o painel no celular e também troca a senha se você esquecer. Para trocar depois, use os Ajustes.</p>
        <form onSubmit={criar} class="stack">
          <label>
            <span class="label">PIN</span>
            <input
              class="field"
              inputMode="numeric"
              autocomplete="off"
              maxlength={8}
              value={pin}
              onInput={(e) => setPin((e.target as HTMLInputElement).value.replace(/\D/g, "").slice(0, 8))}
              style="letter-spacing:.4em;font-weight:700;font-size:1.4rem"
            />
          </label>
          <label>
            <span class="label">Senha da conta principal</span>
            <input class="field" type="password" autocomplete="current-password" value={senha}
              onInput={(e) => setSenha((e.target as HTMLInputElement).value)} />
          </label>
          {erro && <p class="erro">{erro}</p>}
          <button class="btn-primary" type="submit" disabled={ocupado || pin.length < 6 || !senha}>
            {ocupado ? "Salvando…" : "Criar PIN"}
          </button>
        </form>
      </div>
    </div>
  );
}
