import { useEffect, useState } from "preact/hooks";
import { api, ErroApi, type Part } from "../api.ts";
import { formatBRL } from "../../shared/format.ts";
import { Erro, Esqueleto, Titulo, TravaPlano, Vazio } from "../ui.tsx";

export function PecasScreen() {
  const [lista, setLista] = useState<Part[]>([]);
  const [nome, setNome] = useState("");
  const [preco, setPreco] = useState("");
  const [estoque, setEstoque] = useState("1");
  const [giro, setGiro] = useState<{ name: string; giro: number; stock: number; sugerido?: number }[] | null>(null);
  const [compra, setCompra] = useState<{ name: string; sugerido: number }[]>([]);
  const [travaGiro, setTravaGiro] = useState(false);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  function carregar() {
    setCarregando(true);
    setErro("");
    api<{ parts: Part[] }>("GET", "/api/parts")
      .then((d) => setLista(d.parts))
      .catch((e) => setErro(e instanceof Error ? e.message : "Não consegui carregar as peças."))
      .finally(() => setCarregando(false));
    api<{ giro: { name: string; giro: number; stock: number }[]; compra: { name: string; sugerido: number }[] }>("GET", "/api/owner/estoque-periodo")
      .then((d) => { setGiro(d.giro); setCompra(d.compra); setTravaGiro(false); })
      .catch((e) => { if (e instanceof ErroApi && e.status === 403) setTravaGiro(true); });
  }

  useEffect(() => { carregar(); }, []);

  async function criar(e: Event) {
    e.preventDefault();
    if (nome.trim().length < 2) return setErro("Informe o nome da peça.");
    try {
      await api("POST", "/api/parts", {
        name: nome.trim(),
        price: Number(preco.replace(",", ".")) || 0,
        stock: Number(estoque) || 0,
      });
      setNome("");
      setPreco("");
      carregar();
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não consegui incluir a peça.");
    }
  }

  return (
    <div>
      <Titulo titulo="Peças" lede="O estoque baixa quando a peça entra na ordem. Cancelar devolve." />
      <form onSubmit={criar} class="card" style="margin-top:16px">
        <p style="margin:0;font-weight:700">Incluir peça</p>
        <label><span class="label">Nome</span><input class="field" value={nome} onInput={(e) => setNome((e.target as HTMLInputElement).value)} /></label>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <label><span class="label">Preço</span><input class="field" inputMode="decimal" value={preco} onInput={(e) => setPreco((e.target as HTMLInputElement).value)} /></label>
          <label><span class="label">Estoque</span><input class="field" inputMode="numeric" value={estoque} onInput={(e) => setEstoque((e.target as HTMLInputElement).value)} /></label>
        </div>
        <button class="btn-primary" style="margin-top:12px" type="submit">Salvar peça</button>
      </form>
      {erro && <div style="margin-top:12px"><Erro mensagem={erro} onTentar={carregar} /></div>}
      {carregando && <Esqueleto />}
      {!carregando && lista.length === 0 && <div style="margin-top:12px"><Vazio titulo="Estoque vazio" texto="Inclua as peças que a oficina usa nas ordens." /></div>}
      <div class="stack">
        {lista.map((p) => {
          const baixo = p.stock <= p.low_stock_alert;
          return (
            <article key={p.id} class="card" style={baixo ? "border-color:#D6A146" : ""}>
              <div style="display:flex;justify-content:space-between;gap:8px">
                <div>
                  <p style="margin:0;font-weight:700">{p.name}</p>
                  <p class="lede" style="margin:4px 0 0">{p.brand} {p.sku} · {formatBRL(p.price)}</p>
                </div>
                <p style={`margin:0;font-size:1.4rem;font-weight:750;color:${baixo ? "#78440A" : "#181715"}`}>{p.stock}</p>
              </div>
              {baixo && <p class="aviso" style="margin:10px 0 0">Estoque baixo. O alerta é em {p.low_stock_alert}.</p>}
            </article>
          );
        })}
      </div>
      <h2 class="titulo" style="font-size:1.2rem">Giro do mês</h2>
      {travaGiro && <TravaPlano titulo="Peças do período" texto="Quanto saiu em cada ordem e a lista do que comprar. O estoque do dia continua aqui no grátis." />}
      {!travaGiro && giro && giro.length === 0 && <p class="lede">Nenhuma peça lançada em ordem neste mês.</p>}
      {!travaGiro && compra.length > 0 && (
        <div class="stack">
          {compra.map((p) => (
            <article key={p.name} class="card">
              <p style="margin:0;font-weight:700">{p.name}</p>
              <p class="lede" style="margin:4px 0 0">Sugestão de compra: {p.sugerido}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
