import { useEffect, useState } from "preact/hooks";
import { api, type Order, type Part, type PlanoVista } from "../api.ts";
import { formatBRL } from "../../shared/format.ts";
import { DiaStepper, Erro, Esqueleto, Titulo, Vazio } from "../ui.tsx";
import { hojeOficina } from "../../shared/calendario.ts";
import { OrderCard } from "../components/order-card.tsx";
import { FaixaPlano } from "../components/faixa-plano.tsx";

export function HojeScreen() {
  const [dia, setDia] = useState(hojeOficina());
  const [resumo, setResumo] = useState<any>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [parts, setParts] = useState<Part[]>([]);
  const [plano, setPlano] = useState<PlanoVista | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  function carregar() {
    setCarregando(true);
    setErro("");
    Promise.all([
      api<any>("GET", `/api/owner/resumo?data=${dia}`),
      api<{ orders: Order[] }>("GET", `/api/orders?data=${dia}`),
      api<{ parts: Part[] }>("GET", "/api/parts"),
      api<PlanoVista>("GET", "/api/owner/plano"),
    ]).then(([r, o, p, pl]) => {
      setResumo(r);
      setOrders(o.orders);
      setParts(p.parts);
      setPlano(pl);
    }).catch((e) => setErro(e instanceof Error ? e.message : "Não consegui carregar o dia."))
      .finally(() => setCarregando(false));
  }

  useEffect(() => { carregar(); }, [dia]);

  const abertas = orders.filter((o) => ["agendado", "em_execucao", "aguardando_peca", "pronto"].includes(o.status));
  const baixo = parts.filter((p) => p.stock <= p.low_stock_alert);

  return (
    <div>
      <Titulo titulo="Hoje na oficina" lede="Carros do dia, o que está em aberto e o que já entrou." />
      {plano && <FaixaPlano plano={plano} />}
      <div style="margin-top:16px"><DiaStepper iso={dia} onChange={setDia} /></div>
      {erro && <div style="margin-top:12px"><Erro mensagem={erro} onTentar={carregar} /></div>}
      {carregando && <Esqueleto />}
      {!carregando && resumo && (
        <div class="stack">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div class="card" style="background:#12663D;color:#F4F1EA;border:0">
              <p style="margin:0;font-size:.75rem;font-weight:650;opacity:.85">No dia</p>
              <p style="margin:6px 0 0;font-size:1.5rem;font-weight:700">{formatBRL(resumo.total_dia)}</p>
            </div>
            <div class="card">
              <p style="margin:0;font-size:.75rem;font-weight:650;color:#57534C">Em aberto</p>
              <p style="margin:6px 0 0;font-size:1.5rem;font-weight:700">{resumo.abertas}</p>
            </div>
          </div>
          {baixo.length > 0 && (
            <p class="aviso">Estoque baixo: {baixo.map((p) => `${p.name} (${p.stock})`).join(", ")}</p>
          )}
          {abertas.length === 0 && (
            <Vazio titulo="Nenhum carro neste dia" texto="Quando alguém agenda, a ordem aparece aqui." />
          )}
          {abertas.map((o) => <OrderCard key={o.id} order={o} parts={parts} onChange={carregar} onErro={setErro} />)}
        </div>
      )}
    </div>
  );
}
