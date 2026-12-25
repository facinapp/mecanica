/**
 * Plano da oficina e o contador de ordens criadas no mês.
 *
 * A métrica, depois do radar, é a ordem criada: a conta sobe quando a
 * ordem é gravada, uma vez por ordem. Entregar, cancelar ou mudar o
 * status não soma de novo. Cancelada continua na conta do mês, porque
 * a ordem chegou a existir.
 *
 * Ao bater o teto do grátis abre carência de 72h e nada para. Depois
 * disso só a abertura de ordem nova espera. Caixa, entrega, agenda já
 * marcada e leitura seguem.
 */
import { get, query, run } from "../db.ts";
import { agora, mesOficina } from "../../shared/calendario.ts";
import { PLANO_MECANICA } from "./plano-config.ts";

export type PlanoNome = "gratis" | "pago";
export type Degrau = "oficina" | "equipe";
export type EstadoUso = "folga" | "aviso" | "carencia" | "limite" | "pago";

export interface PlanoEstado {
  plano: PlanoNome;
  degrau: Degrau;
  origem: string;
  ciclo: string;
  ativado_em: string;
  expira_em: string;
  expirado: boolean;
  mes: string;
  uso: number;
  teto: number;
  estado: EstadoUso;
  carencia_ate: string;
  bloqueia_nova_os: boolean;
  mostrar_marca: boolean;
  marca_linha: string;
  usuarios_usados: number;
  usuarios_limite: number;
  usuarios_extras: number;
  recursos: {
    relatorios: boolean;
    caixa_periodo: boolean;
    recados: boolean;
    estoque_periodo: boolean;
    retornos: boolean;
  };
}

interface PlanoRow {
  plano: string;
  degrau: string;
  origem: string;
  ciclo: string;
  ativado_em: string;
  expira_em: string;
  usuarios_extras: number;
  carencia_inicio: string;
  carencia_ate: string;
  carencia_mes: string;
}

const LIMITE_MSG =
  "Não dá para abrir ordem nova neste mês. As 15 do grátis acabaram e as 72 horas de folga também. Ordem já aberta segue até a entrega.";

export function avisoAPartirDe(teto = PLANO_MECANICA.tetoOsCriadasMesGratis): number {
  return Math.ceil(teto * PLANO_MECANICA.avisoFracao);
}

export function classificarUso(input: {
  plano: PlanoNome;
  uso: number;
  teto: number;
  carenciaMes: string;
  carenciaAte: string;
  mes: string;
  now: Date;
}): { estado: EstadoUso; bloqueiaNovaOs: boolean } {
  if (input.plano === "pago") return { estado: "pago", bloqueiaNovaOs: false };
  if (input.uso < avisoAPartirDe(input.teto)) return { estado: "folga", bloqueiaNovaOs: false };
  if (input.uso < input.teto) return { estado: "aviso", bloqueiaNovaOs: false };
  const noMes = input.carenciaMes === input.mes && input.carenciaAte.length > 0;
  if (noMes && Date.parse(input.carenciaAte) > input.now.getTime()) {
    return { estado: "carencia", bloqueiaNovaOs: false };
  }
  if (noMes && Date.parse(input.carenciaAte) <= input.now.getTime()) {
    return { estado: "limite", bloqueiaNovaOs: true };
  }
  return { estado: "carencia", bloqueiaNovaOs: false };
}

async function lerLinha(tenant: string): Promise<PlanoRow | null> {
  return get<PlanoRow>(
    `SELECT plano, degrau, origem, ciclo, ativado_em, expira_em, usuarios_extras,
            carencia_inicio, carencia_ate, carencia_mes
     FROM tenant_plano WHERE tenant_id = ?`,
    [tenant],
  );
}

function planoEfetivo(row: PlanoRow | null, now: Date): { plano: PlanoNome; expirado: boolean; degrau: Degrau } {
  const degrau: Degrau = row?.degrau === "equipe" ? "equipe" : "oficina";
  if (row?.plano !== "pago") return { plano: "gratis", expirado: false, degrau };
  if (row.expira_em && Date.parse(row.expira_em) <= now.getTime()) {
    return { plano: "gratis", expirado: true, degrau };
  }
  return { plano: "pago", expirado: false, degrau };
}

export function limiteUsuarios(plano: PlanoNome, degrau: Degrau, extras: number): number {
  const extra = Math.max(0, extras);
  if (plano !== "pago") return PLANO_MECANICA.usuariosGratis;
  if (degrau === "equipe") return PLANO_MECANICA.usuariosInclusosEquipe + extra;
  return PLANO_MECANICA.usuariosInclusosOficina + extra;
}

export async function lerPlano(tenant: string, now = agora()): Promise<PlanoEstado> {
  const mes = mesOficina(now);
  const row = await lerLinha(tenant);
  const efetivo = planoEfetivo(row, now);
  const usoRow = await get<{ quantidade: number }>(
    "SELECT quantidade FROM uso_mensal WHERE tenant_id = ? AND mes = ?",
    [tenant, mes],
  );
  const uso = Number(usoRow?.quantidade ?? 0);
  const teto = PLANO_MECANICA.tetoOsCriadasMesGratis;
  const classe = classificarUso({
    plano: efetivo.plano,
    uso,
    teto,
    carenciaMes: row?.carencia_mes ?? "",
    carenciaAte: row?.carencia_ate ?? "",
    mes,
    now,
  });
  const usadosRow = await get<{ n: number }>(
    "SELECT COUNT(*) as n FROM tenant_contas WHERE tenant_id = ?",
    [tenant],
  );
  const extras = Number(row?.usuarios_extras ?? 0);
  const pago = efetivo.plano === "pago";
  const recursos = {
    relatorios: pago,
    caixa_periodo: pago,
    recados: pago,
    estoque_periodo: pago,
    retornos: pago,
  };
  return {
    plano: efetivo.plano,
    degrau: efetivo.degrau,
    origem: row?.origem || "manual",
    ciclo: row?.ciclo ?? "",
    ativado_em: row?.ativado_em ?? "",
    expira_em: row?.expira_em ?? "",
    expirado: efetivo.expirado,
    mes,
    uso,
    teto,
    estado: classe.estado,
    carencia_ate: row?.carencia_mes === mes ? (row?.carencia_ate ?? "") : "",
    bloqueia_nova_os: classe.bloqueiaNovaOs,
    mostrar_marca: !pago,
    marca_linha: pago ? "" : PLANO_MECANICA.marcaLinha,
    usuarios_usados: Number(usadosRow?.n ?? 0),
    usuarios_limite: limiteUsuarios(efetivo.plano, efetivo.degrau, extras),
    usuarios_extras: extras,
    recursos,
  };
}

async function abrirCarencia(tenant: string, mes: string, now: Date): Promise<void> {
  const inicio = now.toISOString();
  const ate = new Date(now.getTime() + PLANO_MECANICA.carenciaHoras * 3600 * 1000).toISOString();
  await run(
    `INSERT INTO tenant_plano (tenant_id, plano, degrau, origem, carencia_inicio, carencia_ate, carencia_mes, updated_at)
     VALUES (?, 'gratis', 'oficina', 'manual', ?, ?, ?, datetime('now'))
     ON CONFLICT(tenant_id) DO UPDATE SET
       carencia_inicio = excluded.carencia_inicio,
       carencia_ate = excluded.carencia_ate,
       carencia_mes = excluded.carencia_mes,
       updated_at = datetime('now')`,
    [tenant, inicio, ate, mes],
  );
}

/** True se esta ordem entrou na conta agora. A segunda chamada não soma. */
export async function registrarOsCriada(tenant: string, orderId: number, now = agora()): Promise<boolean> {
  const mes = mesOficina(now);
  // Uma instrução só: duas chamadas ao mesmo tempo não somam duas vezes.
  const r = await run(
    "INSERT OR IGNORE INTO uso_os (tenant_id, order_id, mes, criado_em) VALUES (?, ?, ?, ?)",
    [tenant, orderId, mes, now.toISOString()],
  );
  if (Number(r.changes ?? 0) === 0) return false;
  await somarUso(tenant, mes, now);
  return true;
}

/** Marca de OS da agenda pública que ainda não contou (o dono não aceitou). */
const PENDENTE = "pendente";

/**
 * OS criada pela agenda pública: fica anotada como pendente e não conta no
 * mês. Conta quando o dono a aceita (`aceitarOsPendente`). OS antiga, sem
 * linha em `uso_os` (de antes da migração 004), nunca passa a contar.
 */
export async function registrarOsPendente(tenant: string, orderId: number, now = agora()): Promise<void> {
  await run(
    "INSERT OR IGNORE INTO uso_os (tenant_id, order_id, mes, criado_em) VALUES (?, ?, ?, ?)",
    [tenant, orderId, PENDENTE, now.toISOString()],
  );
}

export async function osPendente(tenant: string, orderId: number): Promise<boolean> {
  return !!(await get("SELECT 1 AS x FROM uso_os WHERE tenant_id = ? AND order_id = ? AND mes = ?", [tenant, orderId, PENDENTE]));
}

/** O dono aceitou a OS pública: entra na conta do mês, uma vez só. */
export async function aceitarOsPendente(tenant: string, orderId: number, now = agora()): Promise<boolean> {
  const mes = mesOficina(now);
  const r = await run(
    "UPDATE uso_os SET mes = ?, criado_em = ? WHERE tenant_id = ? AND order_id = ? AND mes = ?",
    [mes, now.toISOString(), tenant, orderId, PENDENTE],
  );
  if (Number(r.changes ?? 0) === 0) return false;
  await somarUso(tenant, mes, now);
  return true;
}

async function somarUso(tenant: string, mes: string, now: Date): Promise<void> {
  await run(
    `INSERT INTO uso_mensal (tenant_id, mes, quantidade) VALUES (?, ?, 1)
     ON CONFLICT(tenant_id, mes) DO UPDATE SET quantidade = quantidade + 1`,
    [tenant, mes],
  );
  const uso = await get<{ quantidade: number }>(
    "SELECT quantidade FROM uso_mensal WHERE tenant_id = ? AND mes = ?",
    [tenant, mes],
  );
  const qtd = Number(uso?.quantidade ?? 0);
  if (qtd >= PLANO_MECANICA.tetoOsCriadasMesGratis) {
    const estado = await lerPlano(tenant, now);
    if (estado.plano === "gratis" && estado.carencia_ate === "") {
      const linha = await lerLinha(tenant);
      if (linha?.carencia_mes !== mes) await abrirCarencia(tenant, mes, now);
    }
  }
}

export async function podeAbrirOs(
  tenant: string,
  now = agora(),
): Promise<{ ok: true } | { ok: false; status: 403; error: string }> {
  const estado = await lerPlano(tenant, now);
  if (!estado.bloqueia_nova_os) {
    if (estado.plano === "gratis" && estado.uso >= estado.teto && estado.carencia_ate === "") {
      await abrirCarencia(tenant, estado.mes, now);
    }
    return { ok: true };
  }
  return { ok: false, status: 403, error: LIMITE_MSG };
}

export async function recursoPago(tenant: string, now = agora()): Promise<boolean> {
  const estado = await lerPlano(tenant, now);
  return estado.plano === "pago";
}

function isoMaisDias(now: Date, dias: number): string {
  return new Date(now.getTime() + dias * 24 * 3600 * 1000).toISOString();
}

export async function registrarPlanoManual(
  tenant: string,
  acao: "pago" | "equipe" | "avulso" | "anual" | "extra" | "gratis",
  now = agora(),
): Promise<PlanoEstado> {
  const atual = await lerLinha(tenant);
  const extras = Number(atual?.usuarios_extras ?? 0);
  if (acao === "extra") {
    await run(
      `INSERT INTO tenant_plano (tenant_id, plano, degrau, origem, usuarios_extras, updated_at)
       VALUES (?, 'gratis', 'oficina', 'manual', 1, datetime('now'))
       ON CONFLICT(tenant_id) DO UPDATE SET
         usuarios_extras = usuarios_extras + 1,
         origem = 'manual',
         updated_at = datetime('now')`,
      [tenant],
    );
    return lerPlano(tenant, now);
  }
  if (acao === "gratis") {
    await run(
      `INSERT INTO tenant_plano (tenant_id, plano, degrau, origem, ciclo, ativado_em, expira_em, updated_at)
       VALUES (?, 'gratis', 'oficina', 'manual', '', ?, '', datetime('now'))
       ON CONFLICT(tenant_id) DO UPDATE SET
         plano = 'gratis', degrau = 'oficina', origem = 'manual', ciclo = '',
         ativado_em = excluded.ativado_em, expira_em = '', updated_at = datetime('now')`,
      [tenant, now.toISOString()],
    );
    return lerPlano(tenant, now);
  }
  const degrau: Degrau = acao === "equipe" ? "equipe" : "oficina";
  const ciclo = acao === "avulso" ? "avulso" : acao === "anual" ? "anual" : "mensal";
  const expira = acao === "avulso"
    ? isoMaisDias(now, PLANO_MECANICA.diasMesAvulso)
    : acao === "anual"
      ? isoMaisDias(now, PLANO_MECANICA.diasAnual)
      : "";
  await run(
    `INSERT INTO tenant_plano (
       tenant_id, plano, degrau, origem, ciclo, ativado_em, expira_em, usuarios_extras, updated_at
     ) VALUES (?, 'pago', ?, 'manual', ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(tenant_id) DO UPDATE SET
       plano = 'pago',
       degrau = excluded.degrau,
       origem = 'manual',
       ciclo = excluded.ciclo,
       ativado_em = excluded.ativado_em,
       expira_em = excluded.expira_em,
       updated_at = datetime('now')`,
    [tenant, degrau, ciclo, now.toISOString(), expira, extras],
  );
  return lerPlano(tenant, now);
}

export async function podeNovoAcesso(tenant: string, now = agora()): Promise<{ ok: true; estado: PlanoEstado } | { ok: false; error: string }> {
  const estado = await lerPlano(tenant, now);
  if (estado.usuarios_usados >= estado.usuarios_limite) {
    return {
      ok: false,
      error: estado.plano === "pago"
        ? "Os acessos deste plano já estão em uso. Anotar um acesso extra é proposta, ainda sem cobrança."
        : "O grátis tem 1 acesso ao painel. O plano pago em estudo inclui 2. Ainda sem cobrança.",
    };
  }
  return { ok: true, estado };
}

export async function listarUsoDoMes(tenant: string, mes: string): Promise<number> {
  const row = await get<{ quantidade: number }>(
    "SELECT quantidade FROM uso_mensal WHERE tenant_id = ? AND mes = ?",
    [tenant, mes],
  );
  return Number(row?.quantidade ?? 0);
}

export async function ordensDoPeriodo(tenant: string, de: string, ate: string) {
  return query<Record<string, unknown>>(
    `SELECT o.id, o.identifier, o.scheduled_date, o.total_price, o.comissao_valor, o.forma_pagamento, o.status,
            c.name as client_name, v.plate, m.name as mechanic_name
     FROM orders o
     LEFT JOIN clients c ON c.id = o.client_id AND c.tenant_id = o.tenant_id
     LEFT JOIN vehicles v ON v.id = o.vehicle_id AND v.tenant_id = o.tenant_id
     LEFT JOIN mechanics m ON m.id = o.mechanic_id AND m.tenant_id = o.tenant_id
     WHERE o.tenant_id = ? AND o.status = 'entregue' AND o.scheduled_date >= ? AND o.scheduled_date <= ?
     ORDER BY o.scheduled_date, o.start_time`,
    [tenant, de, ate],
  );
}
