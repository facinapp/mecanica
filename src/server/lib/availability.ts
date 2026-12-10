/**
 * Horários livres de um dia. Função pura: o relógio entra como `now`
 * para o teste travar o instante em que o UTC do Worker esvaziava a tarde.
 */
import { addMinutes, findConflicts, toMinutes, type Busy } from "../scheduling.ts";
import { horarioDoDia, type Settings } from "./settings.ts";
import { hojeOficina, minutosOficina } from "../../shared/calendario.ts";

export function buildHorarios(input: {
  dateISO: string;
  durationMin: number;
  settings: Settings;
  busy: Busy[][];
  now: Date;
}): { horarios: string[]; fechado: boolean } {
  const dia = horarioDoDia(input.settings, input.dateISO);
  if (!dia.aberto) return { horarios: [], fechado: true };
  const duration = Number(input.durationMin);
  if (!Number.isFinite(duration) || duration <= 0) return { horarios: [], fechado: false };
  const openMin = toMinutes(normalizarHora(dia.inicio));
  const closeMin = toMinutes(normalizarHora(dia.fim));
  if (openMin === null || closeMin === null || closeMin <= openMin) return { horarios: [], fechado: true };
  if (input.busy.length === 0) return { horarios: [], fechado: false };

  const minStart = input.dateISO === hojeOficina(input.now)
    ? minutosOficina(input.now) + input.settings.antecedencia_minima_min
    : 0;

  const horarios: string[] = [];
  const passo = input.settings.intervalo_min > 0 ? input.settings.intervalo_min : 30;
  for (let start = openMin; start + duration <= closeMin; start += passo) {
    if (start < minStart) continue;
    const hh = `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`;
    const end = addMinutes(hh, duration);
    const free = input.busy.some((lista) => findConflicts(hh, end, lista).length === 0);
    if (free) horarios.push(hh);
  }
  return { horarios, fechado: false };
}

/** "08:00:00" (como o SQLite às vezes devolve) vira "08:00". */
export function normalizarHora(value: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(value ?? "");
  if (!m) return value ?? "";
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}
