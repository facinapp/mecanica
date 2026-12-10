import { useEffect, useState } from "preact/hooks";
import { api, type Servico } from "../api.ts";
import { formatBRL } from "../../shared/format.ts";
import { Erro, Esqueleto, Titulo, Vazio } from "../ui.tsx";

export function ServicosScreen() {
  const [lista, setLista] = useState<Servico[]>([]);
  const [nome, setNome] = useState("");
  const [preco, setPreco] = useState("");
  const [duracao, setDuracao] = useState("60");
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  function carregar() {
    setCarregando(true);
    setErro("");
    api<{ services: Servico[] }>("GET", "/api/services")
      .then((d) => setLista(d.services))
      .catch((e) => setErro(e instanceof Error ? e.message : "Não consegui carregar os serviços."))
      .finally(() => setCarregando(false));
  }

  useEffect(() => { carregar(); }, []);

  async function salvar(s: Servico, campo: Partial<Servico>) {
    try {
      await api("PATCH", `/api/services/${s.id}`, campo);
      carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui salvar o serviço.");
    }
  }

  async function criar(e: Event) {
    e.preventDefault();
    if (nome.trim().length < 2) return setErro("Informe o nome do serviço.");
    try {
      await api("POST", "/api/services", {
        name: nome.trim(),
        price: Number(preco.replace(",", ".")) || 0,
        duration: Number(duracao) || 60,
        active: 1,
      });
      setNome("");
      setPreco("");
      carregar();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não consegui criar o serviço.");
    }
  }

  return (
    <div>
      <Titulo titulo="Serviços e preços" lede="O valor da página pública é o que está aqui. Nada é inventado na hora." />
      <form onSubmit={criar} class="card" style="margin-top:16px">
        <p style="margin:0;font-weight:700">Novo serviço</p>
        <label><span class="label">Nome</span><input class="field" value={nome} onInput={(e) => setNome((e.target as HTMLInputElement).value)} /></label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <label><span class="label">Preço</span><input class="field" inputMode="decimal" value={preco} onInput={(e) => setPreco((e.target as HTMLInputElement).value)} /></label>
          <label><span class="label">Minutos</span><input class="field" inputMode="numeric" value={duracao} onInput={(e) => setDuracao((e.target as HTMLInputElement).value)} /></label>
        </div>
        <button class="btn-primary" style="margin-top:12px" type="submit">Incluir serviço</button>
      </form>
      {erro && <div style="margin-top:12px"><Erro mensagem={erro} onTentar={carregar} /></div>}
      {carregando && <Esqueleto />}
      {!carregando && lista.length === 0 && <div style="margin-top:12px"><Vazio titulo="Nenhum serviço" texto="Inclua o que a oficina faz. O preço aparece para quem agenda." /></div>}
      <div class="stack">
        {lista.map((s) => (
          <article key={s.id} class="card">
            <p style="margin:0;font-weight:700">{s.name}</p>
            <p class="lede" style="margin:4px 0 8px">{s.description}</p>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label><span class="label">Preço (agora {formatBRL(s.price)})</span>
                <input class="field" inputMode="decimal" defaultValue={String(s.price)} onBlur={(e) => {
                  const valor = Number((e.target as HTMLInputElement).value.replace(",", "."));
                  if (Number.isFinite(valor) && valor !== s.price) salvar(s, { price: valor });
                }} />
              </label>
              <label><span class="label">Minutos</span>
                <input class="field" inputMode="numeric" defaultValue={String(s.duration)} onBlur={(e) => {
                  const valor = Number((e.target as HTMLInputElement).value);
                  if (Number.isFinite(valor) && valor !== s.duration) salvar(s, { duration: valor });
                }} />
              </label>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
