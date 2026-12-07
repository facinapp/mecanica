import test from "node:test";
import assert from "node:assert/strict";
import { waMeLink, normalizePhoneWaMe, confirmacaoDonoMessage } from "./mensagens.ts";

test("WhatsApp: link wa.me com DDI 55", () => {
  const link = waMeLink("(11) 98765-4321", "Olá!");
  assert.ok(link.startsWith("https://wa.me/5511987654321?text="));
  assert.ok(link.includes(encodeURIComponent("Olá!")));
});

test("WhatsApp: sem DDD não gera link quebrado", () => {
  assert.equal(waMeLink("98765-4321", "Olá!"), "");
  assert.equal(waMeLink("", "Olá!"), "");
  assert.equal(normalizePhoneWaMe("(11) 3333-4444"), "551133334444");
  assert.equal(normalizePhoneWaMe("5511987654321"), "5511987654321");
});

test("WhatsApp: mensagem de confirmação do dono em PT-BR", () => {
  const msg = confirmacaoDonoMessage({
    shopName: "Oficina Piloto",
    clientName: "João Silva",
    serviceName: "Troca de óleo",
    staffName: "Paulo",
    date: "2026-12-07",
    startTime: "09:00",
    plate: "ABC1D23",
  });
  assert.ok(msg.includes("João"));
  assert.ok(msg.includes("Troca de óleo"));
  assert.ok(msg.includes("07/12/2026"));
  assert.ok(msg.includes("09:00"));
  assert.ok(msg.includes("ABC1D23"));
});
