import { Hono } from "hono";
import { bindDatabase, d1Database, type Database } from "./db.ts";
import { ensureSeeded } from "./seed.ts";
import { ensureSchema } from "./migrate.ts";
import { resolveTenantId } from "./lib/tenancy.ts";
import { requireOwner } from "./lib/auth.ts";
import { verifyAccessRequest } from "./lib/access.ts";
import { registerPublicRoutes } from "./routes/public.ts";
import { registerOwnerRoutes } from "./routes/owner.ts";
import { registerPrivacidadeRoute } from "./routes/privacidade.ts";
import { authRoutes } from "./routes/auth.ts";
import { registerPlanoRoutes } from "./routes/plano.ts";
import { configurarThelinkpays } from "./lib/thelinkpays.ts";
import { thelinkpaysRoutes } from "./routes/thelinkpays.ts";

export type Env = {
  Bindings: {
    DB: D1Database;
    FACIN_TENANT_ID?: string;
    FACIN_SHOP_NAME?: string;
    FACIN_PIX_CHAVE?: string;
    FACIN_PIX_NOME?: string;
    FACIN_PIX_CIDADE?: string;
    FACIN_WHATSAPP?: string;
    CF_ACCESS_TEAM_DOMAIN?: string;
    CF_ACCESS_AUD?: string;
  };
  Variables: {
    tenantId: string;
  };
};

export function createApp(): Hono<Env> {
  const app = new Hono<Env>();

  // Liga o banco do pedido (D1 no Worker; adaptador de teste nos testes)
  // e semeia os dados de exemplo na primeira request.
  app.use("*", async (c, next) => {
    const raw = c.env.DB as unknown;
    if (raw && typeof (raw as Database).all === "function") {
      bindDatabase(raw as Database);
    } else {
      bindDatabase(d1Database(c.env.DB));
    }
    try {
      await ensureSchema();
    } catch (err) {
      console.error("ensureSchema:", String((err as Error)?.message ?? err));
    }
    configurarThelinkpays(c.env as never);
    await ensureSeeded();
    c.set("tenantId", resolveTenantId(c as never));
    await next();
  });

  // O Access protege as páginas /painel*. As APIs do dono exigem o token
  // da conta (e-mail/senha ou PIN). Sem token, 401. A agenda pública,
  // o cadastro e o login ficam de fora.
  const abertos = new Set([
    "/api/health",
    "/api/auth/login",
    "/api/auth/cadastro",
    "/api/auth/pin",
    "/api/auth/ativar",
    "/api/auth/recuperar",
    "/api/auth/status",
  ]);
  app.use("/api/*", async (c, next) => {
    // O Access protege /painel*. Sem o JWT, não é erro: a API segue
    // para a conta da oficina. Com JWT, a assinatura ainda é conferida.
    try {
      await verifyAccessRequest(c as never);
    } catch { /* token ausente ou inválido não derruba a request */ }
    const path: string = c.req.path || "";
    if (path.startsWith("/api/public/") || abertos.has(path)) {
      await next();
      return;
    }
    const owner = await requireOwner(c as never);
    if (!owner) return c.json({ error: "Não autorizado. Entre com a conta da oficina." }, 401);
    c.set("tenantId", owner.tenant);
    await next();
  });

  app.get("/api/health", (c) => c.json({ ok: true, app: "facin-mecanica" }));
  registerPrivacidadeRoute(app as never);
  registerPublicRoutes(app as never);
  registerOwnerRoutes(app as never);
  app.route("/", thelinkpaysRoutes as never);
  registerPlanoRoutes(app as never);
  app.route("/", authRoutes);

  return app;
}

export default createApp();
