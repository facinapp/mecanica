/**
 * Calendário da oficina. O relógio de parede é America/Sao_Paulo.
 * O Worker roda em UTC: comparar `Date#getHours()` com "08:00" apaga
 * a tarde inteira no horário do Brasil.
 */

export const OFICINA_TZ = "America/Sao_Paulo";

let relogio: () => Date = () => new Date();

/** Instante que a oficina considera "agora". Os testes travam o relógio aqui. */
export function agora(): Date {
  return relogio();
}

export function definirRelogioParaTestes(fn: (() => Date) | null): void {
  relogio = fn ?? (() => new Date());
}

const SEMANA_CURTA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** Mês civil da oficina, `AAAA-MM`, no fuso de São Paulo. */
export function mesOficina(now: Date = agora()): string {
  return hojeOficina(now).slice(0, 7);
}

export function hojeOficina(now: Date = agora()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: OFICINA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const ano = parts.find((p) => p.type === "year")?.value ?? "1970";
  const mes = parts.find((p) => p.type === "month")?.value ?? "01";
  const dia = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${ano}-${mes}-${dia}`;
}

/** Minutos desde a meia-noite no relógio da oficina. */
export function minutosOficina(now: Date = agora()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: OFICINA_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  let hora = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minuto = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  if (hora === 24) hora = 0;
  return hora * 60 + minuto;
}

/** Dia da semana de uma data de calendário (0 = domingo), sem fuso. */
export function weekdayIndex(dateISO: string): number {
  const [y, m, d] = dateISO.split("-").map(Number);
  if (!y || !m || !d) return -1;
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function rotuloDia(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  if (!m) return iso;
  const w = weekdayIndex(iso);
  const curta = SEMANA_CURTA[w] ?? "";
  return `${curta} ${m[3]}/${m[2]}`;
}

export interface DiaAberto {
  aberto: boolean;
}

/** Próximos dias em que a oficina abre, começando por hoje no fuso da oficina. */
export function proximosDiasAbertos(
  horarios: Record<string, DiaAberto>,
  quantidade = 12,
  now: Date = agora(),
): string[] {
  const out: string[] = [];
  let cursor = hojeOficina(now);
  for (let i = 0; i < 28 && out.length < quantidade; i++) {
    const dow = weekdayIndex(cursor);
    if (dow >= 0 && horarios[String(dow)]?.aberto) out.push(cursor);
    cursor = addDaysISO(cursor, 1);
  }
  return out;
}
