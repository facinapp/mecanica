/**
 * Produção: o Access saiu da frente de /api/*. Sem o header
 * cf-access-jwt-assertion a API tem de responder, não 500.
 */
import test, { describe } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { createApp } from "./index.ts";
import { makeTestDb } from "./test-db.ts";
import { resetSchemaReadyForTests } from "./migrate.ts";
import { resetAccessCacheForTests, verifyAccessRequest } from "./lib/access.ts";

const ACCESS_ENV = {
  CF_ACCESS_TEAM_DOMAIN: "facin.cloudflareaccess.com",
  CF_ACCESS_AUD: "f389fcbe7ebd792a452ddded64064277d9503e6ee2f050215a000e80be9d4fef",
};

function base64url(data: Buffer): string {
  return data.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

describe("api sem o JWT do Access", { concurrency: false }, () => {
test("sem JWT do Access: pública 200, /api/auth/me e /api/owner 401, nunca 500", async () => {
  const { db } = makeTestDb();
  const app = createApp();
  const env = { DB: db as never, ...ACCESS_ENV };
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

test("JWT do Access presente e inválido não vira 500 e não abre o painel", async () => {
  resetAccessCacheForTests();
  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ keys: [] }), { status: 200 })) as typeof fetch;
  try {
    const { db } = makeTestDb();
    const app = createApp();
    const env = { DB: db as never, ...ACCESS_ENV };
    const headers = { "cf-access-jwt-assertion": "nao.e.jwt" };
    const pub = await app.request("/api/public/servicos", { headers }, env);
    const owner = await app.request("/api/owner/resumo", { headers }, env);
    assert.equal(pub.status, 200);
    assert.equal(owner.status, 401);
  } finally {
    globalThis.fetch = original;
    resetAccessCacheForTests();
  }
});

test("JWT do Access válido ainda é conferido e não substitui a conta da oficina", async () => {
  resetAccessCacheForTests();
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" }) as JsonWebKey;
  jwk.kid = "access-key-1";
  const agora = Math.floor(Date.now() / 1000);
  const header = base64url(Buffer.from(JSON.stringify({ alg: "RS256", kid: "access-key-1", typ: "JWT" })));
  const payload = base64url(Buffer.from(JSON.stringify({
    email: "dono@oficina.com",
    aud: ACCESS_ENV.CF_ACCESS_AUD,
    iss: `https://${ACCESS_ENV.CF_ACCESS_TEAM_DOMAIN}/`,
    exp: agora + 3600,
  })));
  const signature = sign(null, Buffer.from(`${header}.${payload}`), privateKey);
  const token = `${header}.${payload}.${base64url(signature)}`;

  const original = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })) as typeof fetch;
  try {
    const claims = await verifyAccessRequest({
      env: ACCESS_ENV,
      req: { header: (name) => (name === "cf-access-jwt-assertion" ? token : "") },
    });
    assert.equal(claims?.email, "dono@oficina.com");

    const { db } = makeTestDb();
    const app = createApp();
    const env = { DB: db as never, ...ACCESS_ENV };
    const owner = await app.request("/api/owner/resumo", { headers: { "cf-access-jwt-assertion": token } }, env);
    assert.equal(owner.status, 401);
    const pub = await app.request("/api/public/servicos", { headers: { "cf-access-jwt-assertion": token } }, env);
    assert.equal(pub.status, 200);
  } finally {
    globalThis.fetch = original;
    resetAccessCacheForTests();
  }
});

test("cookie CF_Authorization malformado não lança", async () => {
  resetAccessCacheForTests();
  const claims = await verifyAccessRequest({
    env: ACCESS_ENV,
    req: { header: (name) => (name === "cookie" ? "CF_Authorization=%E0%A4%A" : "") },
  });
  assert.equal(claims, null);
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
  const env = { DB: db as never, ...ACCESS_ENV };
  const res = await app.request("/api/public/servicos", {}, env);
  const text = await res.text();
  assert.equal(res.status, 200, text);
  assert.ok(chamadas > 0);
  const deNovo = await app.request("/api/health", {}, env);
  assert.equal(deNovo.status, 200);
});
});
