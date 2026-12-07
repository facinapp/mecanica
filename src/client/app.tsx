import { useEffect, useMemo, useState } from "preact/hooks";
import { api, type Order, type Part, type Servico, type Mecanico } from "./api.ts";
import { formatBRL, formatISODateBR, formatDateBR, parseDateBR } from "../shared/format.ts";

type View = "hoje" | "os" | "veiculos" | "pecas" | "servicos" | "mecanicos" | "caixa";

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const STATUS_STYLE: Record<string, string> = {
  agendado: "bg-blue-100 text-blue-800",
  em_execucao: "bg-amber-100 text-amber-800",
  aguardando_peca: "bg-orange-100 text-orange-800",
  pronto: "bg-emerald-100 text-emerald-800",
  entregue: "bg-stone-200 text-stone-700",
  cancelado: "bg-red-100 text-red-800",
};

const NEXT_ACTION: Record<string, { status: string; label: string }[]> = {
  agendado: [{ status: "em_execucao", label: "Iniciar" }, { status: "cancelado", label: "Cancelar" }],
  em_execucao: [{ status: "pronto", label: "Pronto" }, { status: "aguardando_peca", label: "Aguardando peça" }, { status: "cancelado", label: "Cancelar" }],
  aguardando_peca: [{ status: "em_execucao", label: "Voltar à execução" }, { status: "pronto", label: "Pronto" }],
  pronto: [{ status: "entregue", label: "Entregar" }, { status: "cancelado", label: "Cancelar" }],
  entregue: [],
  cancelado: [],
};

export function App() {
  const [view, setView] = useState<View>("hoje");
  const [orders, setOrders] = useState<Order[]>([]);
  const [parts, setParts] = useState<Part[]>([]);
  const [services, setServices] = useState<Servico[]>([]);
  const [mechanics, setMechanics] = useState<Mecanico[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [resumo, setResumo] = useState<any>(null);
  const [caixa, setCaixa] = useState<any>(null);
  const [dateBR, setDateBR] = useState(formatISODateBR(todayISO()));
  const [filtroStatus, setFiltroStatus] = useState("");
  const [buscaPlaca, setBuscaPlaca] = useState("");
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [forma, setForma] = useState<Record<number, string>>({});
  const [pecaSel, setPecaSel] = useState<Record<number, number>>({});
  const [pecaQtd, setPecaQtd] = useState<Record<number, number>>({});
  const [detailId, setDetailId] = useState<number | null>(null);

  const dateISO = parseDateBR(dateBR) ?? todayISO();

  async function load() {
    setErro("");
    try {
      const [o, p, s, m, v, r, cx] = await Promise.all([
        api<{ orders: Order[] }>("GET", `/api/orders?data=${dateISO}`),
        api<{ parts: Part[] }>("GET", "/api/parts"),
        api<{ services: Servico[] }>("GET", "/api/services"),
        api<{ mechanics: Mecanico[] }>("GET", "/api/mechanics"),
        api<{ vehicles: any[] }>("GET", "/api/vehicles"),
        api<any>("GET", `/api/owner/resumo?data=${dateISO}`),
        api<any>("GET", `/api/owner/caixa?data=${dateISO}`),
      ]);
      setOrders(o.orders);
      setParts(p.parts);
      setServices(s.services);
      setMechanics(m.mechanics);
      setVehicles(v.vehicles);
      setResumo(r);
      setCaixa(cx);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao carregar.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { load(); }, [dateISO]);

  async function mudarStatus(order: Order, status: string) {
    const body: Record<string, string> = { status };
    if (status === "entregue") {
      const f = forma[order.id] || "pix";
      body.forma_pagamento = f;
    }
    try {
      await api("PATCH", `/api/orders/${order.id}/status`, body);
      await load();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao mudar o status.");
    }
  }

  async function addPeca(order: Order) {
    const partId = pecaSel[order.id];
    const qty = pecaQtd[order.id] || 1;
    if (!partId) return setErro("Escolha a peça para adicionar à OS.");
    try {
      await api("POST", `/api/orders/${order.id}/pecas`, { part_id: partId, quantity: qty });
      await load();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao adicionar a peça.");
    }
  }

  const abertas = useMemo(() => orders.filter((o) => ["agendado", "em_execucao", "aguardando_peca"].includes(o.status)), [orders]);
  const filtradas = useMemo(() => (filtroStatus ? orders.filter((o) => o.status === filtroStatus) : orders), [orders, filtroStatus]);
  const veiculosFiltrados = useMemo(() => {
    const q = buscaPlaca.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!q) return vehicles;
    return vehicles.filter((v) => String(v.plate ?? "").includes(q));
  }, [vehicles, buscaPlaca]);
  const baixoEstoque = parts.filter((p) => p.stock <= p.low_stock_alert);

  const nav: { id: View; label: string }[] = [
    { id: "hoje", label: "Hoje" },
    { id: "os", label: "Ordens de serviço" },
    { id: "veiculos", label: "Veículos" },
    { id: "pecas", label: "Peças" },
    { id: "servicos", label: "Serviços" },
    { id: "mecanicos", label: "Mecânicos" },
    { id: "caixa", label: "Caixa do dia" },
  ];

  async function toggleDetail(order: Order) {
    if (detailId === order.id) { setDetailId(null); return; }
    try {
      const d = await api<{ order: Order }>("GET", `/api/orders/${order.id}`);
      setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, ...d.order } : o)));
      setDetailId(order.id);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao abrir o detalhe.");
    }
  }

  function orderCard(o: Order) {
    const actions = NEXT_ACTION[o.status] ?? [];
    const detail = detailId === o.id;
    return (
      <article key={o.id} class="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-sm font-bold text-pine">{o.identifier} · {o.plate}</p>
            <p class="mt-1 text-lg font-bold">{o.client_name}</p>
            <p class="text-sm text-stone-warm">{o.vehicle_brand} {o.vehicle_model} · {o.service_names}</p>
            <p class="mt-1 text-sm">{formatISODateBR(o.scheduled_date)} às {o.start_time}–{o.end_time} · {o.mechanic_name ?? "—"}</p>
          </div>
          <span class={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${STATUS_STYLE[o.status] ?? "bg-stone-200"}`}>{o.status_label}</span>
        </div>
        <p class="mt-3 text-lg font-bold">{formatBRL(o.total_price)}</p>
        {o.status === "pronto" && (
          <select value={forma[o.id] || "pix"} onChange={(e) => setForma({ ...forma, [o.id]: (e.target as HTMLSelectElement).value })} class="mt-3 h-12 w-full rounded-xl border border-stone-300 bg-white px-3 font-semibold">
            <option value="pix">Pix</option>
            <option value="dinheiro">Dinheiro</option>
            <option value="cartao">Cartão</option>
          </select>
        )}
        <div class="mt-3 flex flex-wrap gap-2">
          {actions.map((a) => (
            <button key={a.status} onClick={() => mudarStatus(o, a.status)} class="min-h-12 rounded-xl bg-pine px-4 font-bold text-white">
              {a.label}
            </button>
          ))}
          <button onClick={() => toggleDetail(o)} class="min-h-12 rounded-xl bg-white px-4 font-bold ring-1 ring-stone-300">
            {detail ? "Fechar detalhe" : "Detalhe"}
          </button>
        </div>
        {detail && (
          <div class="mt-4 rounded-xl bg-cream p-4 text-sm">
            <p class="font-bold">Serviços</p>
            <ul class="mt-1 list-disc pl-5">
              {(o.services ?? []).map((s) => <li key={s.id}>{s.name} — {formatBRL(s.price)} · {s.duration} min</li>)}
              {(o.services ?? []).length === 0 && <li>Nenhum serviço registrado.</li>}
            </ul>
            <p class="mt-3 font-bold">Peças</p>
            <ul class="mt-1 list-disc pl-5">
              {(o.parts ?? []).map((p) => <li key={p.id}>{p.name} × {p.quantity} — {formatBRL(p.price * p.quantity)}</li>)}
              {(o.parts ?? []).length === 0 && <li>Nenhuma peça.</li>}
            </ul>
            {o.status !== "entregue" && o.status !== "cancelado" && (
              <div class="mt-3 flex gap-2">
                <select value={pecaSel[o.id] ?? ""} onChange={(e) => setPecaSel({ ...pecaSel, [o.id]: Number((e.target as HTMLSelectElement).value) })} class="h-12 flex-1 rounded-xl border border-stone-300 bg-white px-3">
                  <option value="">Adicionar peça…</option>
                  {parts.map((p) => <option key={p.id} value={p.id}>{p.name} — {formatBRL(p.price)} (estoque {p.stock})</option>)}
                </select>
                <input type="number" min={1} value={pecaQtd[o.id] ?? 1} onInput={(e) => setPecaQtd({ ...pecaQtd, [o.id]: Number((e.target as HTMLInputElement).value) })} class="h-12 w-20 rounded-xl border border-stone-300 bg-white px-3 text-center font-bold" />
                <button onClick={() => addPeca(o)} class="min-h-12 rounded-xl bg-pine px-4 font-bold text-white">Adicionar</button>
              </div>
            )}
            {o.notes && <p class="mt-3 text-stone-warm">Obs.: {o.notes}</p>}
          </div>
        )}
      </article>
    );
  }

  return (
    <div class="min-h-dvh">
      <header class="sticky top-0 z-10 border-b border-stone-200 bg-cream/95 backdrop-blur">
        <div class="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <p class="text-xl font-extrabold tracking-tight text-pine">facin<span class="text-ink">.app</span></p>
          <p class="text-sm font-semibold text-stone-warm">Oficina Piloto · painel do dono</p>
        </div>
        <nav class="mx-auto flex max-w-5xl gap-2 overflow-x-auto px-5 pb-3">
          {nav.map((n) => (
            <button key={n.id} onClick={() => setView(n.id)} class={`min-h-11 shrink-0 rounded-full px-4 text-sm font-bold ${view === n.id ? "bg-pine text-white" : "bg-white ring-1 ring-stone-300"}`}>
              {n.label}
            </button>
          ))}
        </nav>
      </header>

      <main class="mx-auto max-w-5xl px-5 py-6">
        {erro && <p class="mb-4 rounded-2xl bg-red-50 p-4 text-sm font-semibold text-red-800">{erro}</p>}
        {carregando && <p class="text-stone-warm">Carregando…</p>}

        <div class="mb-5 flex items-center gap-3">
          <label class="text-sm font-bold">Dia (DD/MM/AAAA)</label>
          <input value={dateBR} inputMode="numeric" onInput={(e) => setDateBR(formatDateBR((e.target as HTMLInputElement).value))} class="h-12 w-40 rounded-xl border border-stone-300 bg-white px-3 font-semibold" />
          <a href="/agendar" class="ml-auto min-h-12 rounded-xl bg-pine px-4 py-3 font-bold text-white">+ Nova OS</a>
        </div>

        {view === "hoje" && resumo && (
          <div>
            <div class="grid grid-cols-3 gap-3">
              <div class="rounded-2xl bg-pine p-5 text-white">
                <p class="text-xs font-bold uppercase tracking-wide text-green-100">Total do dia</p>
                <p class="font-display mt-1 text-3xl font-bold">{formatBRL(resumo.total_dia)}</p>
              </div>
              <div class="rounded-2xl border border-stone-200 bg-white p-5">
                <p class="text-xs font-bold uppercase tracking-wide text-stone-warm">OS abertas</p>
                <p class="font-display mt-1 text-3xl font-bold">{resumo.abertas}</p>
              </div>
              <div class="rounded-2xl border border-stone-200 bg-white p-5">
                <p class="text-xs font-bold uppercase tracking-wide text-stone-warm">Recebido (entregues)</p>
                <p class="font-display mt-1 text-3xl font-bold">{formatBRL(resumo.caixa?.total ?? 0)}</p>
              </div>
            </div>
            {baixoEstoque.length > 0 && (
              <p class="mt-4 rounded-2xl bg-amber-50 p-4 text-sm font-semibold text-amber-800">
                Estoque baixo: {baixoEstoque.map((p) => `${p.name} (${p.stock})`).join(", ")}
              </p>
            )}
            <h2 class="mt-8 text-xl font-bold">Próximas OS</h2>
            <div class="mt-3 grid gap-3">
              {abertas.map(orderCard)}
              {abertas.length === 0 && <p class="text-stone-warm">Nenhuma OS aberta neste dia.</p>}
            </div>
          </div>
        )}

        {view === "os" && (
          <div>
            <div class="flex flex-wrap gap-2">
              {["", "agendado", "em_execucao", "aguardando_peca", "pronto", "entregue", "cancelado"].map((s) => (
                <button key={s || "todas"} onClick={() => setFiltroStatus(s)} class={`min-h-11 rounded-full px-4 text-sm font-bold ${filtroStatus === s ? "bg-pine text-white" : "bg-white ring-1 ring-stone-300"}`}>
                  {s === "" ? "Todas" : s.replace("_", " ")}
                </button>
              ))}
            </div>
            <div class="mt-4 grid gap-3">{filtradas.map(orderCard)}</div>
            {filtradas.length === 0 && <p class="mt-4 text-stone-warm">Nenhuma OS neste dia.</p>}
          </div>
        )}

        {view === "veiculos" && (
          <div>
            <input value={buscaPlaca} placeholder="Buscar por placa…" onInput={(e) => setBuscaPlaca((e.target as HTMLInputElement).value)} class="h-14 w-full rounded-2xl border border-stone-300 bg-white px-4 text-lg font-semibold uppercase" />
            <div class="mt-4 grid gap-3">
              {veiculosFiltrados.map((v) => {
                const hist = orders.filter((o) => o.plate === v.plate);
                return (
                  <div key={v.id} class="rounded-2xl border border-stone-200 bg-white p-5">
                    <p class="text-lg font-bold">{v.plate} — {v.brand} {v.model} {v.year ?? ""}</p>
                    <p class="text-sm text-stone-warm">{hist.length} OS neste dia · cliente #{v.client_id}</p>
                  </div>
                );
              })}
              {veiculosFiltrados.length === 0 && <p class="text-stone-warm">Nenhum veículo com essa placa.</p>}
            </div>
            <p class="mt-4 text-sm text-stone-warm">O histórico completo por placa (todas as OS) chega com o filtro por veículo — por enquanto a lista mostra as OS do dia selecionado.</p>
          </div>
        )}

        {view === "pecas" && (
          <div class="grid gap-3">
            {parts.map((p) => (
              <div key={p.id} class={`rounded-2xl border bg-white p-5 ${p.stock <= p.low_stock_alert ? "border-amber-400" : "border-stone-200"}`}>
                <div class="flex items-start justify-between">
                  <div>
                    <p class="text-lg font-bold">{p.name}</p>
                    <p class="text-sm text-stone-warm">{p.brand} · {p.sku} · {formatBRL(p.price)}</p>
                  </div>
                  <p class={`text-2xl font-bold ${p.stock <= p.low_stock_alert ? "text-amber-700" : ""}`}>{p.stock} un.</p>
                </div>
                {p.stock <= p.low_stock_alert && <p class="mt-2 text-sm font-bold text-amber-700">⚠ Estoque baixo (alerta em {p.low_stock_alert})</p>}
              </div>
            ))}
          </div>
        )}

        {view === "servicos" && (
          <div class="grid gap-3">
            {services.map((s) => (
              <div key={s.id} class="rounded-2xl border border-stone-200 bg-white p-5">
                <p class="text-lg font-bold">{s.name}</p>
                <p class="text-sm text-stone-warm">{s.description}</p>
                <p class="mt-1 font-semibold">{formatBRL(s.price)} · {s.duration} min · {s.category}</p>
              </div>
            ))}
          </div>
        )}

        {view === "mecanicos" && (
          <div class="grid gap-3">
            {mechanics.map((m) => (
              <div key={m.id} class="rounded-2xl border border-stone-200 bg-white p-5">
                <p class="text-lg font-bold">{m.name}</p>
                <p class="text-sm text-stone-warm">{m.title}</p>
              </div>
            ))}
          </div>
        )}

        {view === "caixa" && caixa && (
          <div>
            <div class="rounded-2xl bg-pine p-6 text-white">
              <p class="text-xs font-bold uppercase tracking-wide text-green-100">Recebido em {formatISODateBR(dateISO)}</p>
              <p class="font-display mt-1 text-4xl font-bold">{formatBRL(caixa.caixa.total)}</p>
            </div>
            <div class="mt-4 grid gap-3">
              {Object.entries(caixa.caixa.por_forma as Record<string, number>).map(([formaPg, valor]) => (
                <div key={formaPg} class="flex justify-between rounded-2xl border border-stone-200 bg-white p-5">
                  <p class="font-bold capitalize">{formaPg}</p>
                  <p class="font-bold">{formatBRL(valor)}</p>
                </div>
              ))}
              {Object.keys(caixa.caixa.por_forma).length === 0 && <p class="text-stone-warm">Nenhuma OS entregue neste dia.</p>}
            </div>
            <h2 class="mt-8 text-xl font-bold">Comissão por mecânico</h2>
            <div class="mt-3 grid gap-3">
              {Object.entries(caixa.caixa.comissao_por_mecanico as Record<string, number>).map(([nome, valor]) => (
                <div key={nome} class="flex justify-between rounded-2xl border border-stone-200 bg-white p-5">
                  <p class="font-bold">{nome}</p>
                  <p class="font-bold">{formatBRL(valor)}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      <footer class="border-t border-stone-200 py-6 text-center text-sm text-stone-warm">
        <p>facin.app — painel da oficina · <a href="/privacidade" class="underline underline-offset-4">Política de Privacidade</a></p>
      </footer>
    </div>
  );
}
