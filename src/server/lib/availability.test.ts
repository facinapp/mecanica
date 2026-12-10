import test from "node:test";
import assert from "node:assert/strict";
import { buildHorarios } from "./availability.ts";
import { defaultSettings } from "./settings.ts";

/**
 * 10/12/2026, 15:30 em São Paulo = 18:30 UTC.
 * O relógio UTC do Worker (18h + 1h de antecedência) passava das 18:00
 * e devolvia lista vazia com a oficina ainda aberta.
 */
test("disponibilidade: tarde em São Paulo ainda tem horário, mesmo com o Worker em UTC", () => {
  const now = new Date("2026-12-10T18:30:00.000Z");
  const settings = defaultSettings();
  const hoje = buildHorarios({
    dateISO: "2026-12-10",
    durationMin: 60,
    settings,
    busy: [[]],
    now,
  });
  assert.equal(hoje.fechado, false);
  assert.ok(hoje.horarios.includes("16:30"), hoje.horarios.join(","));
  assert.ok(hoje.horarios.includes("17:00"));
  assert.equal(hoje.horarios.includes("15:00"), false);
  assert.equal(hoje.horarios.includes("08:00"), false);

  const amanha = buildHorarios({
    dateISO: "2026-12-11",
    durationMin: 60,
    settings,
    busy: [[]],
    now,
  });
  assert.ok(amanha.horarios.includes("08:00"));
  assert.ok(amanha.horarios.includes("09:00"));

  const domingo = buildHorarios({
    dateISO: "2026-12-13",
    durationMin: 60,
    settings,
    busy: [[]],
    now,
  });
  assert.equal(domingo.fechado, true);
  assert.deepEqual(domingo.horarios, []);
});

test("disponibilidade: duração vinda como texto não zera a lista", () => {
  const now = new Date("2026-12-11T12:00:00.000Z");
  const lista = buildHorarios({
    dateISO: "2026-12-14",
    durationMin: Number("60"),
    settings: defaultSettings(),
    busy: [[]],
    now,
  });
  assert.ok(lista.horarios.length > 0);
  assert.ok(lista.horarios.includes("09:00"));
});
