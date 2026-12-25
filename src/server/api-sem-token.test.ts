/**
 * Sem o token da conta, a API pública responde e a do dono dá 401,
 * nunca 500. O Cloudflare Access foi removido: não autentica nada.
 */
import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { resetSchemaReadyForTests } from "./migrate.ts";

describe("api sem o token da conta", { concurrency: false }, () => {
test("sem token: pública 200, /api/auth/me e /api/owner 401, nunca 500", async () => {
  const { db } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never };
  const hit = async (path: string, headers?: Record<string, string>) => {
    const res = await app.request(path, { headers: headers ?? {} }, env);
    const text = await res.text();
    return { status: res.status, text };
  };

  const pub = await hit("/api/public/servicos");
  assert.equal(pub.status, 200, pub.text);
  assert.ok(pub.text.includes("servicos"));

  const me = await hit("/api/auth/me");
  assert.equal(me.status, 401, me.text);
  assert.equal(me.status === 500, false);

  const owner = await hit("/api/owner/resumo");
  assert.equal(owner.status, 401, owner.text);

  const health = await hit("/api/health");
  assert.equal(health.status, 200, health.text);
});

test("ensureSchema em banco já migrado não derruba /api/public/servicos", async () => {
  resetSchemaReadyForTests();
  const { db } = makeTestDb();
  const original = db.exec.bind(db);
  let chamadas = 0;
  db.exec = async (sql: string) => {
    chamadas += 1;
    if (/CREATE|ALTER/i.test(sql)) throw new Error("index idx_tenants already exists");
    return original(sql);
  };
  const app = createApp();
  const env = { DB: db as never };
  const res = await app.request("/api/public/servicos", {}, env);
  const text = await res.text();
  assert.equal(res.status, 200, text);
  assert.ok(chamadas > 0);
  const deNovo = await app.request("/api/health", {}, env);
  assert.equal(deNovo.status, 200);
});
});
