/**
 * Detecção de conflito de agenda — matemática pura de intervalos, sem
 * banco, para poder testar as regras diretamente.
 *
 * Intervalos são semi-abertos `[start, end)`: um serviço das 10:00 às
 * 11:00 e outro das 11:00 às 12:00 NÃO conflitam — o próximo veículo entra
 * no minuto em que o anterior sai.
 *
 * Horas são `HH:MM` no relógio do dia da oficina. Minutos contados da
 * meia-noite.
 */

export type Interval = { start: number; end: number };

/** Algo que já ocupa o dia de um mecânico. */
export type Busy = {
  kind: "order" | "blocked";
  start_time: string;
  end_time: string;
  /** Quem segura o horário: nome do cliente, ou o motivo do bloqueio. */
  label: string;
};

/** `"09:30"` -> `570`. Devolve `null` para qualquer coisa que não parseie. */
export function toMinutes(time: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time ?? "");
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Dois intervalos semi-abertos compartilham algum minuto? */
export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * Tudo em `busy` que colide com `[start_time, end_time)`.
 *
 * Um candidato que não parseia, ou que não anda para frente, é tratado
 * como sem conflitos: é o chamador quem deve rejeitá-lo, e responder
 * "não conflita com nada" é mais seguro do que responder a partir de um
 * intervalo sem sentido.
 */
export function findConflicts(start_time: string, end_time: string, busy: Busy[]): Busy[] {
  const start = toMinutes(start_time);
  const end = toMinutes(end_time);
  if (start === null || end === null || end <= start) return [];
  return busy.filter((b) => {
    const bs = toMinutes(b.start_time);
    const be = toMinutes(b.end_time);
    if (bs === null || be === null || be <= bs) return false;
    return overlaps({ start, end }, { start: bs, end: be });
  });
}

/**
 * A mensagem do 409 — escrita para se agir, não só para ler: quem agenda
 * em nome do dono recebe os horários ocupados e as duas saídas, para
 * oferecer outro horário em vez de devolver a falha.
 */
export function describeConflicts(staffName: string, conflicts: Busy[]): string {
  const who = staffName || "Esse mecânico";
  const list = conflicts
    .map((c) => `${c.start_time}-${c.end_time} (${c.label})`)
    .join(", ");
  return `${who} está ocupado em ${list}. Escolha outro horário ou mecânico.`;
}

/** Soma minutos a um `HH:MM`, enrolando em 24h. */
export function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + minutes;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
