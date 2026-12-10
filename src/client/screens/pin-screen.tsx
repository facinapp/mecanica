import { useState } from "preact/hooks";
import { api } from "../api.ts";
import { Marca } from "../ui.tsx";

export function PinScreen(props: { onOk: () => void }) {
  const [pin, setPin] = useState("");
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);

  async function criar(e: Event) {
    e.preventDefault();
    setErro("");
    setOcupado(true);
    try {
      await api("POST", "/api/auth/pin/criar", { pin });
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
        <p class="lede">De 4 a 6 números. Ele abre o painel no celular e também troca a senha se você esquecer. Só dá para criar uma vez.</p>
        <form onSubmit={criar} class="stack">
          <label>
            <span class="label">PIN</span>
            <input
              class="field"
              inputMode="numeric"
              autocomplete="off"
              maxlength={6}
              value={pin}
              onInput={(e) => setPin((e.target as HTMLInputElement).value.replace(/\D/g, "").slice(0, 6))}
              style="letter-spacing:.4em;font-weight:700;font-size:1.4rem"
            />
          </label>
          {erro && <p class="erro">{erro}</p>}
          <button class="btn-primary" type="submit" disabled={ocupado || pin.length < 4}>
            {ocupado ? "Salvando…" : "Criar PIN"}
          </button>
        </form>
      </div>
    </div>
  );
}
