import { Hono } from "hono";
import { bindDatabase, d1Database, type Database } from "./db.ts";
import { ensureSeeded } from "./seed.ts";
import { resolveTenantId } from "./lib/tenancy.ts";
import { requireOwner } from "./lib/auth.ts";
import { registerPublicRoutes } from "./routes/public.ts";
import { registerOwnerRoutes } from "./routes/owner.ts";
import { registerPrivacidadeRoute } from "./routes/privacidade.ts";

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
    c.set("tenantId", resolveTenantId(c as never));
    await ensureSeeded();
    await next();
  });

  // Guarda do dono: TUDO em /api/* exige login do dono, EXCETO a agenda
  // pública e o status. /api/owner/* é estrito quando o Access está
  // configurado (o edge garante o header do Access nesses caminhos);
  // as demais rotas do dono ficam em modo piloto até o PIN da Fase 2.
  // Sem PIN configurado, requireOwner deixa passar (modo piloto); a
  // partir do momento em que o PIN existe, o painel inteiro fica atrás
  // do login. A /agendar e as páginas públicas NUNCA passam por aqui.
  app.use("/api/*", async (c, next) => {
    const path: string = c.req.path || "";
    const aberto =
      path.startsWith("/api/public/") ||
      path === "/api/health";
    if (aberto) { await next(); return; }
    const strict = path.startsWith("/api/owner/");
    const denied = await requireOwner(c as never, c.get("tenantId"), { strict });
    if (denied) return denied;
    await next();
  });

  app.get("/api/health", (c) => c.json({ ok: true, app: "facin-mecanica" }));
  registerPrivacidadeRoute(app as never);
  registerPublicRoutes(app as never);
  registerOwnerRoutes(app as never);

  app.get("/api/health", (c) => c.json({ ok: true, app: "facin-mecanica" }));

  return app;
}

export default createApp();
