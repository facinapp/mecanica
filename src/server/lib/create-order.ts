/**
 * Criação de OS — usada pela agenda pública e pelo painel do dono.
 *
 * Valida nome + telefone (com DDD) + placa, resolve cliente e veículo
 * pela placa, aloca mecânico livre quando nenhum foi escolhido, aplica o
 * anti-conflito e grava a OS com status `agendado`. Preço nunca é
 * inventado: soma dos serviços cadastrados pelo dono.
 */
import { get, query, run } from "../db.ts";
import { digitsOnly, isValidPhoneBR, isValidPlacaBR, normalizePlacaBR, isValidTimeBR } from "../../shared/format.ts";
import { agora, hojeOficina, minutosOficina } from "../../shared/calendario.ts";
import { addMinutes, findConflicts, describeConflicts, type Busy } from "../scheduling.ts";
import { nextOrderIdentifier } from "./identifiers.ts";
import { getSettings, horarioDoDia } from "./settings.ts";
import { normalizarHora } from "./availability.ts";
import { podeAbrirOs, registrarOsCriada, registrarOsPendente } from "./plano.ts";

export interface CreateOrderInput {
  nome: string;
  telefone: string;
  email?: string;
  placa: string;
  marca?: string;
  modelo?: string;
  ano?: number;
  servico_ids: number[];
  mecanico_id?: number | null;
  data: string; // YYYY-MM-DD
  horario: string; // HH:MM
  notes?: string;
}

export type CreateOrderResult =
  | { ok: true; order: Record<string, unknown> }
  | { ok: false; status: 400 | 403 | 409 | 429; error: string; conflicts?: Busy[] };

/**
 * Chamado depois de validar tudo (formulário, horário livre, plano) e antes
 * de gravar a primeira linha. A agenda pública conta aqui o limite por IP:
 * erro de formulário ou horário ocupado não gastam a vez de ninguém.
 */
export type AntesDeGravar = () => Promise<{ status: 429; error: string } | null>;

function isPastDate(dateISO: string, now: Date): boolean {
  return dateISO < hojeOficina(now);
}

/**
 * Horários ocupados do mecânico. Na agenda pública (`anonimo`), o rótulo
 * nunca traz o nome de outro cliente: quem agenda vê só "outro agendamento".
 */
async function busyForMechanic(mechanicId: number, date: string, tenant: string, anonimo: boolean): Promise<Busy[]> {
  const rows = await query<{ start_time: string; end_time: string; client_name: string | null }>(
    `SELECT o.start_time, o.end_time, c.name as client_name
     FROM orders o LEFT JOIN clients c ON c.id = o.client_id AND c.tenant_id = o.tenant_id
     WHERE o.tenant_id = ? AND o.mechanic_id = ? AND o.scheduled_date = ? AND o.status != 'cancelado'`,
    [tenant, mechanicId, date],
  );
  return rows.map((r): Busy => ({
    kind: "order",
    start_time: r.start_time,
    end_time: r.end_time,
    label: (!anonimo && r.client_name) || "outro agendamento",
  }));
}

export async function createOrder(
  tenant: string,
  input: CreateOrderInput,
  opts: { publico?: boolean; antesDeGravar?: AntesDeGravar } = {},
): Promise<CreateOrderResult> {
  const anonimo = opts.publico === true;
  const nome = (input.nome ?? "").trim();
  if (nome.length < 2) return { ok: false, status: 400, error: "Informe o nome completo." };
  if (!isValidPhoneBR(input.telefone ?? "")) {
    return { ok: false, status: 400, error: "Informe o telefone com DDD, ex.: (11) 99999-0000." };
  }
  if (!isValidPlacaBR(input.placa ?? "")) {
    return { ok: false, status: 400, error: "Informe a placa do veículo, ex.: ABC1D23." };
  }
  const ids = Array.isArray(input.servico_ids) ? input.servico_ids.filter((n) => Number.isInteger(n)) : [];
  if (ids.length === 0) return { ok: false, status: 400, error: "Escolha ao menos um serviço." };
  const now = agora();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.data ?? "") || isPastDate(input.data, now)) {
    return { ok: false, status: 400, error: "Escolha uma data válida, de hoje em diante." };
  }
  if (!isValidTimeBR(input.horario ?? "")) {
    return { ok: false, status: 400, error: "Escolha um horário válido." };
  }

  const settings = await getSettings(tenant);
  const dia = horarioDoDia(settings, input.data);
  if (!dia.aberto) return { ok: false, status: 400, error: "A oficina não abre neste dia." };
  const inicio = normalizarHora(dia.inicio);
  const fim = normalizarHora(dia.fim);
  const startMin = Number(input.horario.slice(0, 2)) * 60 + Number(input.horario.slice(3, 5));
  const openMin = Number(inicio.slice(0, 2)) * 60 + Number(inicio.slice(3, 5));
  const closeMin = Number(fim.slice(0, 2)) * 60 + Number(fim.slice(3, 5));
  if (startMin < openMin || startMin >= closeMin) {
    return { ok: false, status: 400, error: `Horário fora do expediente (${inicio} às ${fim}).` };
  }
  if (input.data === hojeOficina(now) && startMin < minutosOficina(now) + settings.antecedencia_minima_min) {
    return { ok: false, status: 400, error: "Escolha um horário com pelo menos 1 hora de antecedência." };
  }

  const services = await query<{ id: number; name: string; duration: number; price: number }>(
    `SELECT id, name, duration, price FROM services WHERE tenant_id = ? AND active = 1 AND id IN (${ids.map(() => "?").join(",")})`,
    [tenant, ...ids],
  );
  if (services.length !== ids.length) {
    return { ok: false, status: 400, error: "Um dos serviços escolhidos não existe ou está inativo." };
  }
  const byId = new Map(services.map((s) => [s.id, s]));
  const ordered = ids.map((id) => byId.get(id)!);
  const totalDuration = ordered.reduce((acc, s) => acc + Number(s.duration), 0);
  const totalPrice = ordered.reduce((acc, s) => acc + Number(s.price), 0);
  const endTime = addMinutes(input.horario, totalDuration);
  if (Number(endTime.slice(0, 2)) * 60 + Number(endTime.slice(3, 5)) > closeMin) {
    return { ok: false, status: 400, error: "O serviço termina depois do fechamento. Escolha um horário mais cedo." };
  }

  // Mecânico: o escolhido, ou o primeiro livre ("qualquer mecânico").
  const mechanics = await query<{ id: number; name: string }>(
    "SELECT id, name FROM mechanics WHERE tenant_id = ? AND active = 1 ORDER BY id ASC",
    [tenant],
  );
  // Candidatos: o escolhido, ou os livres em ordem ("qualquer mecânico").
  // A conferência abaixo é só para responder rápido; quem garante que o
  // horário não vai para dois é o INSERT condicional mais adiante.
  const candidatos: Array<{ id: number; name: string }> = [];
  if (input.mecanico_id) {
    const escolhido = mechanics.find((m) => m.id === input.mecanico_id) ?? null;
    if (!escolhido) return { ok: false, status: 400, error: "Mecânico não encontrado." };
    const conflicts = findConflicts(input.horario, endTime, await busyForMechanic(escolhido.id, input.data, tenant, anonimo));
    if (conflicts.length > 0) {
      return { ok: false, status: 409, error: describeConflicts(escolhido.name, conflicts), conflicts };
    }
    candidatos.push(escolhido);
  } else {
    for (const m of mechanics) {
      const conflicts = findConflicts(input.horario, endTime, await busyForMechanic(m.id, input.data, tenant, anonimo));
      if (conflicts.length === 0) candidatos.push(m);
    }
  }
  const OCUPADO = "Nenhum mecânico livre neste horário. Escolha outro horário.";
  if (candidatos.length === 0) return { ok: false, status: 409, error: OCUPADO };

  // Plano antes de gravar cliente ou veículo: bloqueado, nada fica órfão.
  const liberado = await podeAbrirOs(tenant, now);
  if (!liberado.ok) return liberado;

  if (opts.antesDeGravar) {
    const barrado = await opts.antesDeGravar();
    if (barrado) return { ok: false, ...barrado };
  }

  const phoneDigits = digitsOnly(input.telefone);
  const plate = normalizePlacaBR(input.placa);

  // Veículo pela placa: se já existe, é ele (e o cliente dele); senão cria.
  const existingVehicle = await get<{ id: number; client_id: number }>(
    "SELECT id, client_id FROM vehicles WHERE tenant_id = ? AND plate = ?",
    [tenant, plate],
  );
  let clientId: number;
  let vehicleId: number;
  if (existingVehicle) {
    clientId = existingVehicle.client_id;
    vehicleId = existingVehicle.id;
  } else {
    const clients = await query<{ id: number; phone: string }>(
      "SELECT id, phone FROM clients WHERE tenant_id = ?",
      [tenant],
    );
    const byPhone = clients.find((c) => digitsOnly(c.phone) === phoneDigits);
    if (byPhone) {
      clientId = byPhone.id;
    } else {
      const inserted = await run(
        "INSERT INTO clients (tenant_id, name, email, phone) VALUES (?, ?, ?, ?)",
        [tenant, nome, (input.email ?? "").trim(), input.telefone.trim()],
      );
      clientId = Number(inserted.lastInsertRowid);
    }
    const v = await run(
      "INSERT INTO vehicles (tenant_id, client_id, brand, model, year, plate) VALUES (?, ?, ?, ?, ?, ?)",
      [tenant, clientId, (input.marca ?? "").trim(), (input.modelo ?? "").trim(), input.ano ?? null, plate],
    );
    vehicleId = Number(v.lastInsertRowid);
  }

  // INSERT condicional: grava só se o mecânico continua sem OS que encoste
  // no intervalo, numa instrução só. Dois pedidos ao mesmo tempo para o
  // mesmo horário: o segundo não grava (changes = 0) e tenta o próximo
  // mecânico livre, ou responde 409.
  let mechanic: { id: number; name: string } | null = null;
  let orderId = 0;
  for (const m of candidatos) {
    const identifier = await nextOrderIdentifier(tenant);
    const inserted = await run(
      `INSERT INTO orders (tenant_id, identifier, client_id, vehicle_id, mechanic_id, status,
         scheduled_date, start_time, end_time, total_price, notes)
       SELECT ?, ?, ?, ?, ?, 'agendado', ?, ?, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM orders o
         WHERE o.tenant_id = ? AND o.mechanic_id = ? AND o.scheduled_date = ? AND o.status != 'cancelado'
           AND substr(o.start_time, 1, 5) < ? AND substr(o.end_time, 1, 5) > ?
       )`,
      [tenant, identifier, clientId, vehicleId, m.id, input.data, input.horario, endTime, totalPrice, (input.notes ?? "").trim(),
        tenant, m.id, input.data, endTime, input.horario],
    );
    if (Number(inserted.changes ?? 0) > 0) {
      mechanic = m;
      orderId = Number(inserted.lastInsertRowid);
      break;
    }
  }
  if (!mechanic) {
    const nome = input.mecanico_id ? candidatos[0].name : "";
    return { ok: false, status: 409, error: nome ? `${nome} acabou de ser reservado neste horário. Escolha outro horário.` : OCUPADO };
  }
  // OS do dono conta já. A da agenda pública só conta quando o dono a põe
  // em andamento (PATCH /api/orders/:id/status): pedidos de fora, mesmo
  // falsos, não gastam a cota do grátis nem travam a oficina.
  if (anonimo) await registrarOsPendente(tenant, orderId, now);
  else await registrarOsCriada(tenant, orderId, now);
  for (const s of ordered) {
    await run(
      "INSERT INTO order_services (tenant_id, order_id, service_id, price, duration) VALUES (?, ?, ?, ?, ?)",
      [tenant, orderId, s.id, s.price, s.duration],
    );
  }
  const order = await get<Record<string, unknown>>("SELECT * FROM orders WHERE id = ? AND tenant_id = ?", [orderId, tenant]);
  return { ok: true, order: { ...(order ?? {}), mechanic_name: mechanic.name } };
}
