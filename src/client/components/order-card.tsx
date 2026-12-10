import { useState } from "preact/hooks";
import { api, type Order, type Part } from "../api.ts";
import { formatBRL, formatISODateBR } from "../../shared/format.ts";

const STATUS: Record<string, string> = {
  agendado: "background:#E3F1EA;color:#0D4F2F",
  em_execucao: "background:#FBF0D9;color:#78440A",
  aguardando_peca: "background:#FBF0D9;color:#78440A",
  pronto: "background:#E3F1EA;color:#0D4F2F",
  entregue: "background:#E7E2D7;color:#4A4640",
  cancelado: "background:#FBE6E4;color:#8B1D1D",
};

const PROXIMO: Record<string, { status: string; label: string }[]> = {
  agendado: [{ status: "em_execucao", label: "Iniciar" }, { status: "cancelado", label: "Cancelar" }],
  em_execucao: [{ status: "pronto", label: "Pronto" }, { status: "aguardando_peca", label: "Aguardando peça" }, { status: "cancelado", label: "Cancelar" }],
  aguardando_peca: [{ status: "em_execucao", label: "Voltar ao serviço" }, { status: "pronto", label: "Pronto" }],
  pronto: [{ status: "entregue", label: "Entregar" }, { status: "cancelado", label: "Cancelar" }],
};

export function OrderCard(props: { order: Order; parts: Part[]; onChange: () => void; onErro: (msg: string) => void }) {
  const o = props.order;
  const [aberto, setAberto] = useState(false);
  const [forma, setForma] = useState("pix");
  const [peca, setPeca] = useState(0);
  const [qtd, setQtd] = useState(1);
  const [detalhe, setDetalhe] = useState<Order | null>(null);

  async function mudar(status: string) {
    const body: Record<string, string> = { status };
    if (status === "entregue") body.forma_pagamento = forma;
    try {
      await api("PATCH", `/api/orders/${o.id}/status`, body);
      props.onChange();
    } catch (e) {
      props.onErro(e instanceof Error ? e.message : "Não consegui mudar o status.");
    }
  }

  async function abrir() {
    if (aberto) { setAberto(false); return; }
    try {
      const d = await api<{ order: Order }>("GET", `/api/orders/${o.id}`);
      setDetalhe(d.order);
      setAberto(true);
    } catch (e) {
      props.onErro(e instanceof Error ? e.message : "Não consegui abrir a ordem.");
    }
  }

  async function addPeca() {
    if (!peca) return props.onErro("Escolha a peça.");
    try {
      await api("POST", `/api/orders/${o.id}/pecas`, { part_id: peca, quantity: qtd || 1 });
      props.onChange();
      setAberto(false);
    } catch (e) {
      props.onErro(e instanceof Error ? e.message : "Não consegui lançar a peça.");
    }
  }

  const vista = detalhe ?? o;
  return (
    <article class="card">
      <div style="display:flex;justify-content:space-between;gap:8px">
        <div>
          <p style="margin:0;font-weight:700;color:#12663D">{o.identifier} · {o.plate}</p>
          <p style="margin:4px 0 0;font-weight:700">{o.client_name}</p>
          <p class="lede" style="margin:0">{o.vehicle_brand} {o.vehicle_model} {o.service_names}</p>
          <p class="lede" style="margin:0">{formatISODateBR(o.scheduled_date)} · {o.start_time} às {o.end_time} · {o.mechanic_name || "mecânico a definir"}</p>
        </div>
        <span class="pill" style={STATUS[o.status] ?? ""}>{o.status_label}</span>
      </div>
      <p style="margin:10px 0 0;font-weight:700">{formatBRL(o.total_price)}</p>
      {o.status === "pronto" && (
        <select class="field" style="margin-top:10px" value={forma} onChange={(e) => setForma((e.target as HTMLSelectElement).value)}>
          <option value="pix">Pix</option>
          <option value="dinheiro">Dinheiro</option>
          <option value="cartao">Cartão</option>
        </select>
      )}
      <div class="chips" style="margin-top:10px">
        {(PROXIMO[o.status] ?? []).map((a) => (
          <button key={a.status} type="button" class="chip" onClick={() => mudar(a.status)}>{a.label}</button>
        ))}
        <button type="button" class="chip" onClick={abrir}>{aberto ? "Fechar" : "Detalhe"}</button>
      </div>
      {aberto && detalhe && (
        <div style="margin-top:12px">
          <p style="margin:0;font-weight:650">Serviços</p>
          <ul>
            {(vista.services ?? []).map((s) => <li key={s.id}>{s.name}, {formatBRL(s.price)}</li>)}
            {(vista.services ?? []).length === 0 && <li>Nenhum serviço.</li>}
          </ul>
          <p style="margin:0;font-weight:650">Peças</p>
          <ul>
            {(vista.parts ?? []).map((p) => <li key={p.id}>{p.name} × {p.quantity}</li>)}
            {(vista.parts ?? []).length === 0 && <li>Nenhuma peça.</li>}
          </ul>
          {o.status !== "entregue" && o.status !== "cancelado" && (
            <div style="display:grid;grid-template-columns:1fr 72px;gap:8px">
              <select class="field" value={peca} onChange={(e) => setPeca(Number((e.target as HTMLSelectElement).value))}>
                <option value={0}>Adicionar peça</option>
                {props.parts.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.stock})</option>)}
              </select>
              <input class="field" type="number" min={1} value={qtd} onInput={(e) => setQtd(Number((e.target as HTMLInputElement).value))} />
            </div>
          )}
          {o.status !== "entregue" && o.status !== "cancelado" && (
            <button type="button" class="btn-secondary" style="margin-top:8px" onClick={addPeca}>Lançar peça</button>
          )}
        </div>
      )}
    </article>
  );
}
