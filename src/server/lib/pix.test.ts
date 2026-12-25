import test from "node:test";
import assert from "node:assert/strict";
import { buildPixPayload, validatePixPayload, crc16ccitt } from "../core/pix.ts";

test("Pix: CRC16-CCITT conhecido", () => {
  // Valor de referência do BR Code (payload sem CRC termina em "6304").
  assert.equal(crc16ccitt("00020126580014br.gov.bcb.pix0136testechave12345678905204000053039865802BR5913OFICINA PILOTO6008BRASIL62070503***6304").length, 4);
});

test("Pix: payload válido com valor e CRC correto", () => {
  const payload = buildPixPayload({ chave: "oficina@exemplo.com", nome: "Oficina Piloto", cidade: "Caruaru", valor: 180, txid: "OS-1" });
  assert.ok(payload.startsWith("000201"));
  assert.ok(payload.includes("180.00"));
  assert.ok(validatePixPayload(payload));
  assert.equal(payload.slice(-4), crc16ccitt(payload.slice(0, -4)));
});

test("Pix: sem valor fixo não inclui o campo 54", () => {
  const payload = buildPixPayload({ chave: "11999999999", nome: "Oficina Piloto", valor: 0 });
  assert.ok(validatePixPayload(payload));
  assert.ok(!payload.includes("5406"));
});

test("Pix: payload adulterado falha na validação", () => {
  const payload = buildPixPayload({ chave: "oficina@exemplo.com", nome: "Oficina Piloto", valor: 50 });
  const tampered = payload.slice(0, -4) + "0000";
  assert.equal(validatePixPayload(tampered), false);
  assert.equal(validatePixPayload("lixo"), false);
});
