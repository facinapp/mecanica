import test from "node:test";
import assert from "node:assert/strict";
import { findConflicts, toMinutes, overlaps, addMinutes } from "./scheduling.ts";

test("Agendamento: intervalos encostados não conflitam", () => {
  assert.equal(overlaps({ start: 540, end: 600 }, { start: 600, end: 660 }), false);
  assert.equal(overlaps({ start: 540, end: 601 }, { start: 600, end: 660 }), true);
});

test("Agendamento: conflito parcial e contido", () => {
  const busy = [{ kind: "order" as const, start_time: "09:00", end_time: "10:00", label: "João" }];
  assert.equal(findConflicts("09:30", "10:30", busy).length, 1);
  assert.equal(findConflicts("10:00", "11:00", busy).length, 0);
  assert.equal(findConflicts("08:00", "09:00", busy).length, 0);
  assert.equal(findConflicts("09:00", "10:00", busy).length, 1);
  assert.equal(findConflicts("08:30", "09:30", busy).length, 1);
});

test("Agendamento: intervalo inválido não gera conflito falso", () => {
  const busy = [{ kind: "order" as const, start_time: "09:00", end_time: "10:00", label: "João" }];
  assert.deepEqual(findConflicts("10:00", "09:00", busy), []);
  assert.deepEqual(findConflicts("xx", "10:00", busy), []);
});

test("Agendamento: toMinutes e soma de minutos", () => {
  assert.equal(toMinutes("09:30"), 570);
  assert.equal(toMinutes("18:00"), 1080);
  assert.equal(toMinutes("24:00"), null);
  assert.equal(toMinutes("09:60"), null);
  assert.equal(addMinutes("09:00", 60), "10:00");
  assert.equal(addMinutes("09:30", 180), "12:30");
});
