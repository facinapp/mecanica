import { useEffect, useState } from "preact/hooks";
import { api, type Mecanico } from "../api.ts";
import { Erro, Esqueleto, Titulo, Vazio } from "../ui.tsx";

export function MecanicosScreen() {
  const [lista, setLista] = useState<Mecanico[]>([]);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  function carregar() {
    setCarregando(true);
    setErro("");
    api<{ mechanics: Mecanico[] }>("GET", "/api/mechanics")
      .then((d) => setLista(d.mechanics))
      .catch((e) => setErro(e instanceof Error ? e.message : "Não consegui carregar a equipe."))
      .finally(() => setCarregando(false));
  }

  useEffect(() => { carregar(); }, []);

  async function renomear(m: Mecanico, name: string) {
    if (name.trim().length < 2 || name.trim() === m.name) return;
    try {
      await api("PATCH", `/api/mechanics/${m.id}`, { name: name.trim() });
      carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui salvar o nome.");
    }
  }

  async function criar(e: Event) {
    e.preventDefault();
    if (nome.trim().length < 2) return setErro("Informe o nome.");
    try {
      await api("POST", "/api/mechanics", { name: nome.trim(), title: "Mecânico", active: 1, color: "#12663D" });
      setNome("");
      carregar();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não consegui incluir.");
    }
  }

  return (
    <div>
      <Titulo titulo="Mecânicos" lede="Quem pega o carro. A agenda só oferece horário de quem está ativo." />
      <form onSubmit={criar} class="card" style="margin-top:16px">
        <label><span class="label">Incluir na equipe</span>
          <input class="field" value={nome} onInput={(e) => setNome((e.target as HTMLInputElement).value)} placeholder="Nome" />
        </label>
        <button class="btn-primary" style="margin-top:12px" type="submit">Incluir</button>
      </form>
      {erro && <div style="margin-top:12px"><Erro mensagem={erro} onTentar={carregar} /></div>}
      {carregando && <Esqueleto />}
      {!carregando && lista.length === 0 && (
        <div style="margin-top:12px"><Vazio titulo="Ninguém na equipe" texto="Sem mecânico ativo, a agenda pública não mostra horário." /></div>
      )}
      <div class="stack">
        {lista.map((m) => (
          <article key={m.id} class="card">
            <label><span class="label">{m.title || "Mecânico"}{m.comissao_percent ? ` · comissão ${m.comissao_percent}%` : ""}</span>
              <input class="field" defaultValue={m.name} onBlur={(e) => renomear(m, (e.target as HTMLInputElement).value)} />
            </label>
          </article>
        ))}
      </div>
    </div>
  );
}
