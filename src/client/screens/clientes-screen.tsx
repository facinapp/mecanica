import { useEffect, useState } from "preact/hooks";
import { api, type Cliente } from "../api.ts";
import { Erro, Esqueleto, Titulo, Vazio } from "../ui.tsx";

export function ClientesScreen() {
  const [lista, setLista] = useState<Cliente[]>([]);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  function carregar() {
    setCarregando(true);
    setErro("");
    api<{ clients: Cliente[] }>("GET", "/api/clients")
      .then((d) => setLista(d.clients))
      .catch((e) => setErro(e instanceof Error ? e.message : "Não consegui carregar os clientes."))
      .finally(() => setCarregando(false));
  }

  useEffect(() => { carregar(); }, []);

  return (
    <div>
      <Titulo titulo="Clientes" lede="Nome e telefone de quem deixa o carro. O agendamento cria o cadastro." />
      {erro && <div style="margin-top:12px"><Erro mensagem={erro} onTentar={carregar} /></div>}
      {carregando && <Esqueleto />}
      {!carregando && lista.length === 0 && (
        <div style="margin-top:12px"><Vazio titulo="Nenhum cliente ainda" texto="Quando alguém agenda, o nome e o telefone aparecem aqui." /></div>
      )}
      <div class="stack">
        {lista.map((c) => (
          <article key={c.id} class="card">
            <p style="margin:0;font-weight:700">{c.name}</p>
            <p class="lede" style="margin:4px 0 0">{c.phone || "Sem telefone"}</p>
          </article>
        ))}
      </div>
    </div>
  );
}
