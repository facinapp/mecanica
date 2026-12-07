/**
 * Regras de domínio da Ordem de Serviço — funções puras, sem banco.
 *
 * Status (adaptados da base `oficina-mecanica`, que usava
 * "Aguardando aprovação / Orçamento aprovado / Em andamento / Concluído /
 * Entregue / Cancelado"):
 *   - "Aguardando aprovação" virou `agendado` — o agendamento público já
 *     nasce como OS agendada, sem etapa de aprovação separada;
 *   - "Orçamento aprovado" foi dobrado em `agendado -> em_execucao`;
 *   - `aguardando_peca` é novo (a oficina para o serviço esperando peça);
 *   - "Concluído" virou `pronto` (serviço pronto, aguardando retirada);
 *   - a conclusão financeira é `entregue`: é nela que a comissão do
 *     mecânico é travada e a forma de pagamento é exigida.
 */

export const ORDER_STATUSES = [
  "agendado",
  "em_execucao",
  "aguardando_peca",
  "pronto",
  "entregue",
  "cancelado",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  agendado: "Agendado",
  em_execucao: "Em execução",
  aguardando_peca: "Aguardando peça",
  pronto: "Pronto",
  entregue: "Entregue",
  cancelado: "Cancelado",
};

export function orderStatusLabel(status: string): string {
  return (ORDER_STATUS_LABELS as Record<string, string>)[status] ?? status;
}

const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  agendado: ["em_execucao", "cancelado"],
  em_execucao: ["aguardando_peca", "pronto", "cancelado"],
  aguardando_peca: ["em_execucao", "pronto", "cancelado"],
  pronto: ["entregue", "cancelado"],
  entregue: [],
  cancelado: [],
};

/** Uma OS pode ir de `from` para `to`? Terminais não saem do lugar. */
export function canTransition(from: string, to: string): boolean {
  const allowed = (TRANSITIONS as Record<string, string[]>)[from];
  if (!allowed) return false;
  return allowed.includes(to);
}

/** `entregue` é a conclusão financeira: trava comissão, exige pagamento. */
export function isCompletion(status: string): boolean {
  return status === "entregue";
}

/** Formas de pagamento aceitas na conclusão da OS. */
export const FORMAS_PAGAMENTO = ["pix", "dinheiro", "cartao"] as const;

export function isValidFormaPagamento(value: string | undefined | null): boolean {
  return !!value && (FORMAS_PAGAMENTO as readonly string[]).includes(value);
}

/**
 * Baixa de estoque de peças — pura, para testar sem banco.
 * Devolve o novo estoque, ou `null` quando a baixa deixaria o estoque
 * negativo (a rota responde 409 e NÃO mexe no banco).
 */
export function applyStockDecrement(currentStock: number, quantity: number): number | null {
  if (!Number.isInteger(quantity) || quantity <= 0) return null;
  const next = currentStock - quantity;
  return next < 0 ? null : next;
}

/** Devolução de estoque (remover peça da OS / cancelar OS): soma de volta. */
export function applyStockReturn(currentStock: number, quantity: number): number {
  return currentStock + quantity;
}

export interface CaixaRow {
  forma_pagamento: string;
  total_price: number;
  comissao_valor: number;
}

export interface CaixaResumo {
  total: number;
  por_forma: Record<string, number>;
  comissao_total: number;
  comissao_por_mecanico: Record<string, number>;
}

/**
 * Caixa do dia — soma OS entregues do dia por forma de pagamento e a
 * comissão por mecânico. Entrada: linhas já filtradas (tenant + data +
 * status entregue). Nunca inventa valor: soma o que está no banco.
 */
export function summarizeCaixa(rows: (CaixaRow & { mechanic_name?: string | null })[]): CaixaResumo {
  const resumo: CaixaResumo = { total: 0, por_forma: {}, comissao_total: 0, comissao_por_mecanico: {} };
  for (const r of rows) {
    const total = r.total_price ?? 0;
    const comissao = r.comissao_valor ?? 0;
    resumo.total += total;
    resumo.por_forma[r.forma_pagamento || "sem_pagamento"] =
      (resumo.por_forma[r.forma_pagamento || "sem_pagamento"] ?? 0) + total;
    resumo.comissao_total += comissao;
    if (r.mechanic_name) {
      resumo.comissao_por_mecanico[r.mechanic_name] =
        (resumo.comissao_por_mecanico[r.mechanic_name] ?? 0) + comissao;
    }
  }
  return resumo;
}
