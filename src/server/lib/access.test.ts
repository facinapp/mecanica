/**
 * Cloudflare Access — JWT RS256, puro, sem rede (espelho do §7 da
 * barbearia, fase 3). Gera uma chave RSA só para o teste e confere que
 * a verificação aceita o JWT válido e recusa audiência errada, emissor
 * errado, expirado e assinatura adulterada.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { verifyAccessJwt } from "./access.ts";

function base64url(data: Buffer): string {
  return data.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

test("access: JWT RS256 válido passa; assinatura, audiência, emissor e expiração são conferidos", async () => {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = publicKey.export({ format: "jwk" }) as JsonWebKey;
  jwk.kid = "access-key-1";
  const team = "facin.cloudflareaccess.com";
  const aud = "f389fcbe7ebd792a452ddded64064277d9503e6ee2f050215a000e80be9d4fef";
  const agora = Math.floor(Date.now() / 1000);
  const assinar = (claims: Record<string, unknown>): string => {
    const header = base64url(Buffer.from(JSON.stringify({ alg: "RS256", kid: "access-key-1", typ: "JWT" })));
    const payload = base64url(Buffer.from(JSON.stringify(claims)));
    const sig = sign(null, Buffer.from(`${header}.${payload}`), privateKey);
    return `${header}.${payload}.${base64url(sig)}`;
  };
  const bom = assinar({ email: "dono@oficina.com", aud, iss: `https://${team}/`, exp: agora + 3600 });
  const ok = await verifyAccessJwt(bom, { keys: [jwk] }, team, aud);
  assert.ok(ok);
  assert.equal(ok?.email, "dono@oficina.com");
  // Audiência errada, emissor errado e expirado são recusados.
  assert.equal(await verifyAccessJwt(assinar({ email: "dono@oficina.com", aud: "outra", iss: `https://${team}/`, exp: agora + 3600 }), { keys: [jwk] }, team, aud), null);
  assert.equal(await verifyAccessJwt(assinar({ email: "dono@oficina.com", aud, iss: "https://outro/", exp: agora + 3600 }), { keys: [jwk] }, team, aud), null);
  assert.equal(await verifyAccessJwt(assinar({ email: "dono@oficina.com", aud, iss: `https://${team}/`, exp: agora - 10 }), { keys: [jwk] }, team, aud), null);
  // Assinatura adulterada é recusada.
  const partes = bom.split(".");
  assert.equal(await verifyAccessJwt(`${partes[0]}.${partes[1]}.${base64url(Buffer.from("assinatura-falsa"))}`, { keys: [jwk] }, team, aud), null);
  // Sem e-mail não vale como login do dono.
  assert.equal(await verifyAccessJwt(assinar({ aud, iss: `https://${team}/`, exp: agora + 3600 }), { keys: [jwk] }, team, aud), null);
});
