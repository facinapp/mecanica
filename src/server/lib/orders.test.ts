import test from "node:test";
import assert from "node:assert/strict";
import {
  canTransition, isCompletion, isValidFormaPagamento, orderStatusLabel,
  applyStockDecrement, applyStockReturn, summarizeCaixa,
} from "./orders.ts";

test("OS: transições válidas do fluxo da oficina", () => {
  assert.equal(canTransition("agendado", "em_execucao"), true);
  assert.equal(canTransition("agendado", "cancelado"), true);
  assert.equal(canTransition("em_execucao", "aguardando_peca"), true);
  assert.equal(canTransition("aguardando_peca", "em_execucao"), true);
  assert.equal(canTransition("aguardando_peca", "pronto"), true);
  assert.equal(canTransition("pronto", "entregue"), true);
});

test("OS: transições inválidas são recusadas", () => {
  assert.equal(canTransition("agendado", "entregue"), false);
  assert.equal(canTransition("agendado", "pronto"), false);
  assert.equal(canTransition("em_execucao", "entregue"), false);
  assert.equal(canTransition("entregue", "pronto"), false);
  assert.equal(canTransition("entregue", "cancelado"), false);
  assert.equal(canTransition("cancelado", "agendado"), false);
  assert.equal(canTransition("inexistente", "pronto"), false);
});

test("OS: rótulos em PT-BR", () => {
  assert.equal(orderStatusLabel("agendado"), "Agendado");
  assert.equal(orderStatusLabel("em_execucao"), "Em execução");
  assert.equal(orderStatusLabel("aguardando_peca"), "Aguardando peça");
  assert.equal(orderStatusLabel("pronto"), "Pronto");
  assert.equal(orderStatusLabel("entregue"), "Entregue");
  assert.equal(orderStatusLabel("cancelado"), "Cancelado");
});

test("OS: conclusão é `entregue` e exige forma de pagamento", () => {
  assert.equal(isCompletion("entregue"), true);
  assert.equal(isCompletion("pronto"), false);
  assert.equal(isValidFormaPagamento("pix"), true);
  assert.equal(isValidFormaPagamento("dinheiro"), true);
  assert.equal(isValidFormaPagamento("cartao"), true);
  assert.equal(isValidFormaPagamento("boleto"), false);
  assert.equal(isValidFormaPagamento(""), false);
  assert.equal(isValidFormaPagamento(undefined), false);
});

test("Peças: baixa de estoque nunca deixa negativo", () => {
  assert.equal(applyStockDecrement(24, 2), 22);
  assert.equal(applyStockDecrement(1, 1), 0);
  assert.equal(applyStockDecrement(1, 2), null);
  assert.equal(applyStockDecrement(0, 1), null);
  assert.equal(applyStockDecrement(5, 0), null);
  assert.equal(applyStockDecrement(5, -1), null);
  assert.equal(applyStockReturn(22, 2), 24);
});

test("Caixa do dia: soma por forma de pagamento e comissão por mecânico", () => {
  const resumo = summarizeCaixa([
    { forma_pagamento: "pix", total_price: 180, comissao_valor: 18, mechanic_name: "Paulo" },
    { forma_pagamento: "dinheiro", total_price: 320, comissao_valor: 32, mechanic_name: "Paulo" },
    { forma_pagamento: "pix", total_price: 150, comissao_valor: 0, mechanic_name: "Marcos" },
  ]);
  assert.equal(resumo.total, 650);
  assert.deepEqual(resumo.por_forma, { pix: 330, dinheiro: 320 });
  assert.equal(resumo.comissao_total, 50);
  assert.deepEqual(resumo.comissao_por_mecanico, { Paulo: 50, Marcos: 0 });
});

test("Caixa do dia: vazio soma zero", () => {
  const resumo = summarizeCaixa([]);
  assert.equal(resumo.total, 0);
  assert.deepEqual(resumo.por_forma, {});
  assert.equal(resumo.comissao_total, 0);
});
