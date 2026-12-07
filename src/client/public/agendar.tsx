import { useEffect, useMemo, useState } from "preact/hooks";
import { api, type Servico, type Mecanico } from "../api.ts";
import {
  formatBRL, formatPhoneBR, formatPlacaBR, formatDateBR, parseDateBR,
  formatISODateBR, isValidPhoneBR, isValidPlacaBR,
} from "../../shared/format.ts";

type Step = 1 | 2 | 3;

function isoToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function isoPlus(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return isoOf(d);
}

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function Agendar() {
  const [step, setStep] = useState<Step>(1);
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [mecanicos, setMecanicos] = useState<Mecanico[]>([]);
  const [servicoId, setServicoId] = useState<number | null>(null);
  const [mecanicoId, setMecanicoId] = useState<number>(0);
  const [dateBR, setDateBR] = useState(formatISODateBR(isoPlus(1)));
  const [horarios, setHorarios] = useState<string[]>([]);
  const [horario, setHorario] = useState<string>("");
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");
  const [placa, setPlaca] = useState("");
  const [marca, setMarca] = useState("");
  const [modelo, setModelo] = useState("");
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(false);
  const [sucesso, setSucesso] = useState<{ identifier: string; pix: string | null; whatsapp: string } | null>(null);

  const servico = useMemo(() => servicos.find((s) => s.id === servicoId) ?? null, [servicos, servicoId]);
  const dateISO = parseDateBR(dateBR);

  useEffect(() => {
    api<{ servicos: Servico[] }>("GET", "/api/public/servicos").then((d) => setServicos(d.servicos)).catch(() => setErro("Não consegui carregar os serviços. Tente de novo."));
    api<{ mecanicos: Mecanico[] }>("GET", "/api/public/mecanicos").then((d) => setMecanicos(d.mecanicos)).catch(() => {});
  }, []);

  useEffect(() => {
    if (step !== 2 || !dateISO || !servicoId) return;
    setHorarios([]);
    setHorario("");
    api<{ horarios: string[] }>("GET", `/api/public/disponibilidade?data=${dateISO}&servico_ids=${servicoId}&mecanico_id=${mecanicoId}`)
      .then((d) => setHorarios(d.horarios))
      .catch((e) => setErro(e.message));
  }, [step, dateISO, servicoId, mecanicoId]);

  async function confirmar() {
    setErro("");
    if (nome.trim().length < 2) return setErro("Informe seu nome.");
    if (!isValidPhoneBR(telefone)) return setErro("Informe o telefone com DDD, ex.: (11) 99999-0000.");
    if (!isValidPlacaBR(placa)) return setErro("Informe a placa do veículo, ex.: ABC1D23.");
    if (!dateISO || !horario || !servicoId) return setErro("Volte e escolha o serviço, a data e o horário.");
    setCarregando(true);
    try {
      const res = await api<{ order: { identifier: string }; pix: string | null; whatsapp: string }>("POST", "/api/public/agendamentos", {
        nome: nome.trim(),
        telefone,
        email: email.trim() || undefined,
        placa,
        marca: marca.trim() || undefined,
        modelo: modelo.trim() || undefined,
        servico_ids: [servicoId],
        mecanico_id: mecanicoId || null,
        data: dateISO,
        horario,
      });
      setSucesso({ identifier: res.order.identifier, pix: res.pix, whatsapp: res.whatsapp });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui agendar. Tente de novo.");
    } finally {
      setCarregando(false);
    }
  }

  const passos = ["Serviço", "Horário", "Seus dados"];

  if (sucesso) {
    return (
      <div class="mx-auto max-w-lg px-5 py-10">
        <div class="rounded-3xl bg-white p-8 text-center shadow-sm ring-1 ring-stone-200">
          <p class="text-5xl">✓</p>
          <h1 class="font-display mt-4 text-3xl font-bold">Horário confirmado!</h1>
          <p class="mt-2 text-stone-warm">
            Seu código é <strong class="text-ink">{sucesso.identifier}</strong>. Guarde para consultar ou remarcar.
          </p>
          <div class="mt-6 rounded-2xl bg-cream p-4 text-left text-sm leading-relaxed">
            <p><strong>{servico?.name}</strong></p>
            <p class="mt-1">{formatBRL(servico?.price ?? 0)}</p>
            <p class="mt-1">{formatISODateBR(dateISO ?? "")} às {horario}</p>
            <p class="mt-1">{nome}</p>
            <p class="mt-1">{telefone}</p>
            <p class="mt-1">Veículo {placa.toUpperCase()}{marca ? ` ${marca} ${modelo}` : ""}</p>
          </div>
          {sucesso.whatsapp && (
            <a href={sucesso.whatsapp} target="_blank" rel="noreferrer" class="mt-6 flex min-h-14 items-center justify-center rounded-2xl bg-pine px-6 font-bold text-white">
              Receber lembrete no WhatsApp
            </a>
          )}
          {sucesso.pix && (
            <button
              class="mt-3 flex min-h-14 w-full items-center justify-center rounded-2xl border-2 border-pine px-6 font-bold text-pine-dark"
              onClick={() => navigator.clipboard?.writeText(sucesso.pix!)}
            >
              Copiar Pix
            </button>
          )}
          <a href="/" class="mt-6 inline-block font-semibold text-pine underline underline-offset-4">Voltar ao início</a>
        </div>
      </div>
    );
  }

  return (
    <div class="mx-auto min-h-dvh max-w-lg px-5 py-6">
      <header class="flex items-center justify-between">
        <a href="/" class="text-xl font-extrabold tracking-tight text-pine">facin<span class="text-ink">.app</span></a>
        <a href="/" class="text-sm font-semibold text-stone-warm">Voltar</a>
      </header>

      <div class="mt-6 flex gap-2">
        {passos.map((label, i) => (
          <div key={label} class={`flex-1 rounded-full py-2 text-center text-xs font-bold ${step === i + 1 ? "bg-pine text-white" : step > i + 1 ? "bg-green-100 text-pine-dark" : "bg-stone-200 text-stone-warm"}`}>
            {i + 1} {label}
          </div>
        ))}
      </div>

      {erro && <p class="mt-4 rounded-2xl bg-red-50 p-4 text-sm font-semibold text-red-800">{erro}</p>}

      {step === 1 && (
        <div class="mt-6">
          <h1 class="font-display text-3xl font-bold">O que seu carro precisa?</h1>
          <div class="mt-4 grid gap-3">
            {servicos.map((s) => (
              <button
                key={s.id}
                onClick={() => { setServicoId(s.id); setStep(2); }}
                class={`rounded-2xl border-2 bg-white p-5 text-left shadow-sm transition ${servicoId === s.id ? "border-pine" : "border-stone-200"}`}
              >
                <p class="text-xs font-bold uppercase tracking-wide text-pine">{s.category}</p>
                <p class="mt-1 text-lg font-bold">{s.name}</p>
                <p class="mt-1 text-sm text-stone-warm">{s.description}</p>
                <p class="mt-2 font-semibold">{formatBRL(s.price)}, {s.duration} min</p>
              </button>
            ))}
            {servicos.length === 0 && <p class="text-stone-warm">Carregando serviços…</p>}
          </div>
        </div>
      )}

      {step === 2 && servico && (
        <div class="mt-6">
          <h1 class="font-display text-3xl font-bold">Escolha o horário</h1>
          <p class="mt-1 text-stone-warm">{servico.name}, {formatBRL(servico.price)}, {servico.duration} min</p>

          <label class="mt-6 block text-sm font-bold">Mecânico</label>
          <div class="mt-2 flex flex-wrap gap-2">
            <button onClick={() => setMecanicoId(0)} class={`min-h-12 rounded-full px-4 font-semibold ${mecanicoId === 0 ? "bg-pine text-white" : "bg-white ring-1 ring-stone-300"}`}>Qualquer mecânico</button>
            {mecanicos.map((m) => (
              <button key={m.id} onClick={() => setMecanicoId(m.id)} class={`min-h-12 rounded-full px-4 font-semibold ${mecanicoId === m.id ? "bg-pine text-white" : "bg-white ring-1 ring-stone-300"}`}>{m.name}</button>
            ))}
          </div>

          <label class="mt-6 block text-sm font-bold">Data (DD/MM/AAAA)</label>
          <input
            value={dateBR}
            inputMode="numeric"
            placeholder="DD/MM/AAAA"
            onInput={(e) => setDateBR(formatDateBR((e.target as HTMLInputElement).value))}
            class="mt-2 h-14 w-full rounded-2xl border border-stone-300 bg-white px-4 text-lg font-semibold"
          />

          <label class="mt-6 block text-sm font-bold">Horário</label>
          <div class="mt-2 grid grid-cols-3 gap-2">
            {horarios.map((h) => (
              <button
                key={h}
                onClick={() => setHorario(h)}
                class={`min-h-12 rounded-2xl font-bold ${horario === h ? "bg-pine text-white" : "bg-white ring-1 ring-stone-300"}`}
              >
                {h}
              </button>
            ))}
            {horarios.length === 0 && <p class="col-span-3 text-sm text-stone-warm">Nenhum horário livre neste dia. Tente outra data.</p>}
          </div>

          <div class="mt-8 flex gap-3">
            <button onClick={() => setStep(1)} class="min-h-14 flex-1 rounded-2xl bg-white font-bold ring-1 ring-stone-300">Voltar</button>
            <button
              disabled={!horario}
              onClick={() => setStep(3)}
              class="min-h-14 flex-1 rounded-2xl bg-pine font-bold text-white disabled:opacity-40"
            >
              Continuar
            </button>
          </div>
        </div>
      )}

      {step === 3 && servico && (
        <div class="mt-6">
          <h1 class="font-display text-3xl font-bold">Seus dados</h1>
          <p class="mt-1 text-stone-warm">{servico.name}, {formatISODateBR(dateISO ?? "")} às {horario}</p>

          <label class="mt-6 block text-sm font-bold">Nome completo *</label>
          <input value={nome} onInput={(e) => setNome((e.target as HTMLInputElement).value)} placeholder="Seu nome" class="mt-2 h-14 w-full rounded-2xl border border-stone-300 bg-white px-4 text-lg" />

          <label class="mt-4 block text-sm font-bold">Telefone (WhatsApp) com DDD *</label>
          <input value={telefone} inputMode="tel" placeholder="(00) 00000-0000" onInput={(e) => setTelefone(formatPhoneBR((e.target as HTMLInputElement).value))} class="mt-2 h-14 w-full rounded-2xl border border-stone-300 bg-white px-4 text-lg" />

          <label class="mt-4 block text-sm font-bold">E-mail (opcional)</label>
          <input value={email} inputMode="email" placeholder="voce@email.com" onInput={(e) => setEmail((e.target as HTMLInputElement).value)} class="mt-2 h-14 w-full rounded-2xl border border-stone-300 bg-white px-4 text-lg" />

          <label class="mt-4 block text-sm font-bold">Placa do veículo *</label>
          <input value={placa} placeholder="ABC1D23" onInput={(e) => setPlaca(formatPlacaBR((e.target as HTMLInputElement).value))} class="mt-2 h-14 w-full rounded-2xl border border-stone-300 bg-white px-4 text-lg font-semibold uppercase" />

          <div class="mt-4 grid grid-cols-2 gap-3">
            <div>
              <label class="block text-sm font-bold">Marca</label>
              <input value={marca} onInput={(e) => setMarca((e.target as HTMLInputElement).value)} placeholder="Fiat" class="mt-2 h-14 w-full rounded-2xl border border-stone-300 bg-white px-4" />
            </div>
            <div>
              <label class="block text-sm font-bold">Modelo</label>
              <input value={modelo} onInput={(e) => setModelo((e.target as HTMLInputElement).value)} placeholder="Uno" class="mt-2 h-14 w-full rounded-2xl border border-stone-300 bg-white px-4" />
            </div>
          </div>

          <div class="mt-8 flex gap-3">
            <button onClick={() => setStep(2)} class="min-h-14 flex-1 rounded-2xl bg-white font-bold ring-1 ring-stone-300">Voltar</button>
            <button disabled={carregando} onClick={confirmar} class="min-h-14 flex-1 rounded-2xl bg-pine font-bold text-white disabled:opacity-40">
              {carregando ? "Agendando…" : "Confirmar horário"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
