import test from "node:test";
import assert from "node:assert/strict";
import {
  formatPhoneBR, isValidPhoneBR, formatDateBR, parseDateBR, formatISODateBR,
  formatTimeBR, isValidTimeBR, formatPlacaBR, isValidPlacaBR, normalizePlacaBR,
  formatBRL,
} from "./format.ts";

test("Telefone BR: máscara e validação com DDD", () => {
  assert.equal(formatPhoneBR("11987654321"), "(11) 98765-4321");
  assert.equal(formatPhoneBR("1133334444"), "(11) 3333-4444");
  assert.equal(isValidPhoneBR("(11) 98765-4321"), true);
  assert.equal(isValidPhoneBR("(11) 3333-4444"), true);
  assert.equal(isValidPhoneBR("98765-4321"), false); // sem DDD
  assert.equal(isValidPhoneBR("(11) 9876-432"), false);
  assert.equal(isValidPhoneBR(""), false);
});

test("Data BR: máscara DD/MM/AAAA e parse com calendário real", () => {
  assert.equal(formatDateBR("06122026"), "06/12/2026");
  assert.equal(parseDateBR("06/12/2026"), "2026-12-06");
  assert.equal(parseDateBR("31/02/2026"), null);
  assert.equal(parseDateBR("06/13/2026"), null);
  assert.equal(formatISODateBR("2026-12-06"), "06/12/2026");
});

test("Hora BR: máscara 24h", () => {
  assert.equal(formatTimeBR("0930"), "09:30");
  assert.equal(isValidTimeBR("09:30"), true);
  assert.equal(isValidTimeBR("24:00"), false);
  assert.equal(isValidTimeBR("9:30"), false);
});

test("Placa BR: máscara Mercosul e antiga, validação", () => {
  assert.equal(formatPlacaBR("abc1d23"), "ABC-1D23");
  assert.equal(formatPlacaBR("abc1234"), "ABC-1234");
  assert.equal(isValidPlacaBR("ABC1D23"), true);
  assert.equal(isValidPlacaBR("ABC-1D23"), true);
  assert.equal(isValidPlacaBR("ABC1234"), true);
  assert.equal(isValidPlacaBR("ABC-1234"), true);
  assert.equal(isValidPlacaBR("AB12D34"), false);
  assert.equal(isValidPlacaBR("ABC1D2"), false);
  assert.equal(normalizePlacaBR("abc-1d23"), "ABC1D23");
});

test("Valores em R$", () => {
  assert.ok(formatBRL(180).includes("180,00"));
});
