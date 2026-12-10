import { useEffect, useState } from "preact/hooks";
import { api, type Order, type Part } from "../api.ts";
import { hojeOficina } from "../../shared/calendario.ts";
import { DiaStepper, Erro, Esqueleto, Titulo, Vazio } from "../ui.tsx";
import { OrderCard } from "../components/order-card.tsx";

const FILTROS = [
  { id: "", label: "Todas" },
  { id: "agendado", label: "Agendado" },
  { id: "em_execucao", label: "Em execução" },
  { id: "aguardando_peca", label: "Aguardando peça" },
  { id: "pronto", label: "Pronto" },
  { id: "entregue", label: "Entregue" },
  { id: "cancelado", label: "Cancelado" },
];

export function OrdensScreen() {
  const [dia, setDia] = useState(hojeOficina());
  const [filtro, setFiltro] = useState("");
  const [orders, setOrders] = useState<Order[]>([]);
  const [parts, setParts] = useState<Part[]>([]);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  function carregar() {
    setCarregando(true);
    setErro("");
    const status = filtro ? `&status=${filtro}` : "";
    Promise.all([
      api<{ orders: Order[] }>("GET", `/api/orders?data=${dia}${status}`),
      api<{ parts: Part[] }>("GET", "/api/parts"),
    ]).then(([o, p]) => { setOrders(o.orders); setParts(p.parts); })
      .catch((e) => setErro(e instanceof Error ? e.message : "Não consegui carregar as ordens."))
      .finally(() => setCarregando(false));
  }

  useEffect(() => { carregar(); }, [dia, filtro]);

  return (
    <div>
      <Titulo titulo="Ordens de serviço" lede="Do agendado até a entrega. A comissão trava quando o carro sai." />
      <div style="margin-top:16px"><DiaStepper iso={dia} onChange={setDia} /></div>
      <div class="chips" style="margin-top:12px">
        {FILTROS.map((f) => (
          <button key={f.id || "todas"} type="button" class="chip" aria-pressed={filtro === f.id} onClick={() => setFiltro(f.id)}>{f.label}</button>
        ))}
      </div>
      {erro && <div style="margin-top:12px"><Erro mensagem={erro} onTentar={carregar} /></div>}
      {carregando && <Esqueleto />}
      {!carregando && orders.length === 0 && (
        <div style="margin-top:12px"><Vazio titulo="Nada neste dia" texto="Mude o dia ou o filtro. O agendamento público cria a ordem aqui." /></div>
      )}
      <div class="stack">
        {!carregando && orders.map((o) => <OrderCard key={o.id} order={o} parts={parts} onChange={carregar} onErro={setErro} />)}
      </div>
    </div>
  );
}
