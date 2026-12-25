/**
 * Configurações da oficina. O expediente padrão é seg–sáb 08:00–18:00,
 * domingo fechado. A edição do dono grava na tabela `configuracoes`.
 * A agenda lê daqui, nunca de horário espalhado no código.
 */
import { get, run } from "../db.ts";
import { weekdayIndex } from "../../shared/calendario.ts";
import { isValidTimeBR } from "../../shared/format.ts";
import { chavePixValida } from "../core/pix.ts";

export interface DiaHorario {
  aberto: boolean;
  inicio: string;
  fim: string;
}

export type Horarios = Record<string, DiaHorario>;

export interface Settings {
  nome: string;
  whatsapp: string;
  telefone: string;
  endereco: string;
  pix_chave: string;
  pix_nome: string;
  pix_cidade: string;
  email_controlador: string;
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
    telefone: "",
    endereco: "",
    pix_chave: "",
    pix_nome: "",
    pix_cidade: "",
    email_controlador: "",
    antecedencia_minima_min: 60,
    intervalo_min: 30,
    horarios: defaultHorarios(),
  };
}

/** Horário do dia da semana (0 = domingo) segundo as configurações. */
export function horarioDoDia(settings: Settings, dateISO: string): DiaHorario {
  const dow = weekdayIndex(dateISO);
  if (dow < 0) return { aberto: false, inicio: "08:00", fim: "18:00" };
  return settings.horarios[String(dow)] ?? { aberto: false, inicio: "08:00", fim: "18:00" };
}

const DIAS_CURTOS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** Frase do expediente para a página da oficina. Vazia se nenhum dia abre. */
export function resumoHorario(settings: Settings): string {
  const aberto = (d: number) => settings.horarios[String(d)]?.aberto;
  const igual = (d: number, inicio: string, fim: string) => {
    const h = settings.horarios[String(d)];
    return !!h?.aberto && h.inicio === inicio && h.fim === fim;
  };
  if ([1, 2, 3, 4, 5, 6].every((d) => igual(d, "08:00", "18:00")) && !aberto(0)) {
    return "Segunda a sábado, das 08:00 às 18:00. Domingo fechado.";
  }
  const linhas: string[] = [];
  for (let d = 0; d <= 6; d++) {
    const h = settings.horarios[String(d)];
    if (!h?.aberto) continue;
    const nome = DIAS_CURTOS[d];
    linhas.push(`${nome.charAt(0).toUpperCase()}${nome.slice(1)}, ${h.inicio} às ${h.fim}`);
  }
  return linhas.length ? `${linhas.join(". ")}.` : "";
}

interface ConfigRow {
  nome: string;
  whatsapp: string;
  telefone: string;
  endereco: string;
  pix_chave: string;
  pix_nome: string;
  pix_cidade: string;
  email_controlador: string;
  antecedencia_minima_min: number;
  intervalo_min: number;
  horarios: string;
}

function parseHorarios(raw: string | null | undefined): Horarios {
  const base = defaultHorarios();
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw) as Record<string, Partial<DiaHorario>>;
    for (let d = 0; d <= 6; d++) {
      const item = parsed[String(d)];
      if (!item) continue;
      const inicio = typeof item.inicio === "string" && isValidTimeBR(item.inicio) ? item.inicio : base[String(d)].inicio;
      const fim = typeof item.fim === "string" && isValidTimeBR(item.fim) ? item.fim : base[String(d)].fim;
      base[String(d)] = { aberto: item.aberto !== false && item.aberto !== 0 as unknown as boolean ? !!item.aberto : false, inicio, fim };
      if (item.aberto === undefined) base[String(d)].aberto = d !== 0;
    }
    return base;
  } catch {
    return base;
  }
}

export async function getSettings(tenant: string): Promise<Settings> {
  const row = await get<ConfigRow>(
    "SELECT nome, whatsapp, telefone, endereco, pix_chave, pix_nome, pix_cidade, email_controlador, antecedencia_minima_min, intervalo_min, horarios FROM configuracoes WHERE tenant_id = ?",
    [tenant],
  ).catch(() => null);
  if (!row) return defaultSettings();
  return {
    nome: row.nome ?? "",
    whatsapp: row.whatsapp ?? "",
    telefone: row.telefone ?? "",
    endereco: row.endereco ?? "",
    pix_chave: row.pix_chave ?? "",
    pix_nome: row.pix_nome ?? "",
    pix_cidade: row.pix_cidade ?? "",
    email_controlador: row.email_controlador ?? "",
    antecedencia_minima_min: Number(row.antecedencia_minima_min) || 60,
    intervalo_min: Number(row.intervalo_min) || 30,
    horarios: parseHorarios(row.horarios),
  };
}

export interface SettingsPatch {
  nome?: string;
  whatsapp?: string;
  telefone?: string;
  endereco?: string;
  pix_chave?: string;
  pix_nome?: string;
  pix_cidade?: string;
  email_controlador?: string;
  antecedencia_minima_min?: number;
  intervalo_min?: number;
  horarios?: Horarios;
}

export function validarHorarios(horarios: Horarios): string | null {
  for (let d = 0; d <= 6; d++) {
    const h = horarios[String(d)];
    if (!h) return "Informe o expediente de todos os dias.";
    if (!isValidTimeBR(h.inicio) || !isValidTimeBR(h.fim)) return "Use horários no formato HH:MM.";
    if (h.aberto && h.inicio >= h.fim) return `${DIAS_SEMANA[d]}: o fechamento precisa ser depois da abertura.`;
  }
  return null;
}

export async function saveSettings(tenant: string, patch: SettingsPatch): Promise<{ ok: true; settings: Settings } | { ok: false; error: string }> {
  const atual = await getSettings(tenant);
  const proximo: Settings = {
    ...atual,
    ...patch,
    horarios: patch.horarios ?? atual.horarios,
  };
  proximo.nome = proximo.nome.trim().slice(0, 80);
  proximo.endereco = proximo.endereco.trim().slice(0, 180);
  proximo.telefone = proximo.telefone.trim().slice(0, 20);
  proximo.whatsapp = proximo.whatsapp.trim().slice(0, 20);
  proximo.pix_chave = proximo.pix_chave.trim().slice(0, 77);
  proximo.pix_nome = proximo.pix_nome.trim().slice(0, 40);
  proximo.pix_cidade = proximo.pix_cidade.trim().slice(0, 40);
  proximo.email_controlador = proximo.email_controlador.trim().toLowerCase().slice(0, 120);
  if (proximo.nome.length > 0 && proximo.nome.length < 2) return { ok: false, error: "O nome da oficina precisa de pelo menos 2 letras." };
  if (!chavePixValida(proximo.pix_chave)) {
    return { ok: false, error: "Chave Pix inválida. Use CPF ou CNPJ (só números), celular com +55, e-mail ou a chave aleatória." };
  }
  const erroHora = validarHorarios(proximo.horarios);
  if (erroHora) return { ok: false, error: erroHora };
  if (proximo.intervalo_min < 15 || proximo.intervalo_min > 180) {
    return { ok: false, error: "O intervalo entre horários fica entre 15 e 180 minutos." };
  }
  await run(
    `INSERT INTO configuracoes (
      tenant_id, nome, whatsapp, telefone, endereco, pix_chave, pix_nome, pix_cidade,
      antecedencia_minima_min, intervalo_min, horarios, email_controlador, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(tenant_id) DO UPDATE SET
      nome = excluded.nome,
      whatsapp = excluded.whatsapp,
      telefone = excluded.telefone,
      endereco = excluded.endereco,
      pix_chave = excluded.pix_chave,
      pix_nome = excluded.pix_nome,
      pix_cidade = excluded.pix_cidade,
      antecedencia_minima_min = excluded.antecedencia_minima_min,
      intervalo_min = excluded.intervalo_min,
      horarios = excluded.horarios,
      email_controlador = excluded.email_controlador,
      updated_at = datetime('now')`,
    [
      tenant, proximo.nome, proximo.whatsapp, proximo.telefone, proximo.endereco,
      proximo.pix_chave, proximo.pix_nome, proximo.pix_cidade,
      proximo.antecedencia_minima_min, proximo.intervalo_min,
      JSON.stringify(proximo.horarios), proximo.email_controlador,
    ],
  );
  if (proximo.nome) {
    await run("UPDATE tenants SET nome = ? WHERE tenant_id = ?", [proximo.nome, tenant]).catch(() => undefined);
  }
  return { ok: true, settings: proximo };
}
