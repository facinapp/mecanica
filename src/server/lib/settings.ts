/**
 * Configurações da oficina — Fase 1: padrões fixos no código.
 *
 * Horários: seg–sáb 08:00–18:00, domingo fechado, antecedência mínima
 * 60 min, intervalo entre atendimentos 30 min. A /agendar e a
 * disponibilidade leem daqui — nunca de horário fixo espalhado no código.
 * A edição pelo dono (expediente, folgas) chega na Fase 2, com a tabela
 * `configuracoes` e a rota de settings.
 */

export interface DiaHorario {
  aberto: boolean;
  inicio: string;
  fim: string;
}

export type Horarios = Record<string, DiaHorario>;

export interface Settings {
  nome: string;
  whatsapp: string;
  endereco: string;
  antecedencia_minima_min: number;
  intervalo_min: number;
  horarios: Horarios;
}

export const DIAS_SEMANA = [
  "Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira",
  "Quinta-feira", "Sexta-feira", "Sábado",
];

export function defaultHorarios(): Horarios {
  const horarios: Horarios = {};
  for (let d = 0; d <= 6; d++) {
    horarios[String(d)] = { aberto: d !== 0, inicio: "08:00", fim: "18:00" };
  }
  return horarios;
}

export function defaultSettings(): Settings {
  return {
    nome: "",
    whatsapp: "",
    endereco: "",
    antecedencia_minima_min: 60,
    intervalo_min: 30,
    horarios: defaultHorarios(),
  };
}

/** Horário do dia da semana (0 = domingo) segundo as configurações. */
export function horarioDoDia(settings: Settings, dateISO: string): DiaHorario {
  const [y, m, d] = dateISO.split("-").map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  return settings.horarios[String(dow)] ?? { aberto: false, inicio: "08:00", fim: "18:00" };
}
