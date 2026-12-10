import { get, run } from "./db.ts";

/**
 * Seed de exemplo em PT-BR. O piloto (tenant default) leva clientes e
 * veículos. Oficina nova recebe o mesmo catálogo (serviços, peças,
 * mecânicos) em linhas próprias, sem os clientes de outra oficina.
 */

type Row = Record<string, string | number | null>;

const MECHANICS: Row[] = [
  { name: "Marcos", title: "Mecânico e dono", color: "#12663D", comissao_percent: 0 },
  { name: "Paulo", title: "Mecânico", color: "#0D4F2F", comissao_percent: 10 },
  { name: "André", title: "Mecânico", color: "#3F6B4E", comissao_percent: 10 },
  { name: "Tiago", title: "Auxiliar", color: "#8A6A32", comissao_percent: 5 },
];

const SERVICES: Row[] = [
  { name: "Troca de óleo", description: "Troca do óleo do motor e do filtro de óleo.", duration: 60, price: 180, category: "Revisão" },
  { name: "Revisão completa", description: "Revisão geral: óleo, filtros, freios, suspensão e fluidos.", duration: 180, price: 450, category: "Revisão" },
  { name: "Freios", description: "Pastilhas, discos e fluido de freio: inspeção e troca.", duration: 120, price: 320, category: "Freios" },
  { name: "Alinhamento e balanceamento", description: "Alinhamento e balanceamento das quatro rodas.", duration: 90, price: 160, category: "Suspensão" },
  { name: "Troca de filtro", description: "Filtro de ar, de combustível e de cabine.", duration: 45, price: 120, category: "Revisão" },
  { name: "Troca de correia dentada", description: "Correia dentada e tensionador.", duration: 240, price: 650, category: "Motor" },
  { name: "Ar-condicionado", description: "Higienização, recarga de gás e troca do filtro de cabine.", duration: 90, price: 280, category: "Conforto" },
  { name: "Diagnóstico eletrônico", description: "Leitura de falhas e sensores.", duration: 60, price: 150, category: "Elétrica" },
];

const PARTS: Row[] = [
  { name: "Óleo de motor 5W30 (1 L)", brand: "Lubrax", sku: "OL-5W30", price: 42, cost: 28, stock: 24 },
  { name: "Filtro de óleo", brand: "Mann", sku: "FO-110", price: 35, cost: 18, stock: 18 },
  { name: "Pastilha de freio dianteira", brand: "Brembo", sku: "PF-DIAN", price: 180, cost: 110, stock: 8 },
  { name: "Filtro de ar", brand: "Mann", sku: "FA-220", price: 55, cost: 30, stock: 12 },
  { name: "Filtro de combustível", brand: "Mann", sku: "FC-330", price: 48, cost: 26, stock: 10 },
  { name: "Correia dentada", brand: "Gates", sku: "CD-440", price: 220, cost: 140, stock: 4 },
  { name: "Fluido de freio DOT 4 (500 ml)", brand: "Brembo", sku: "FF-DOT4", price: 32, cost: 18, stock: 15 },
  { name: "Vela de ignição", brand: "NGK", sku: "VG-550", price: 28, cost: 15, stock: 20 },
];

const CLIENTS: Row[] = [
  { name: "João Silva", phone: "(11) 98765-4321" },
  { name: "Maria Santos", phone: "(11) 97654-3210" },
  { name: "Carlos Oliveira", phone: "(21) 96543-2109" },
  { name: "Ana Souza", phone: "(31) 95432-1098" },
];

const VEHICLES: Row[] = [
  { client_index: 0, brand: "Volkswagen", model: "Gol 1.0", year: 2018, plate: "ABC1D23" },
  { client_index: 0, brand: "Fiat", model: "Argo 1.3", year: 2021, plate: "DEF2E45" },
  { client_index: 1, brand: "Chevrolet", model: "Onix 1.0", year: 2020, plate: "GHI3F67" },
  { client_index: 2, brand: "Toyota", model: "Corolla 2.0", year: 2019, plate: "JKL4G89" },
  { client_index: 3, brand: "Hyundai", model: "HB20 1.0", year: 2022, plate: "MNO5H12" },
];

async function insertRow(table: string, row: Row): Promise<number> {
  const cols = Object.keys(row);
  const vals = cols.map((c) => row[c]);
  const inserted = await run(
    `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
    vals,
  );
  return Number(inserted.lastInsertRowid);
}

/**
 * Catálogo inicial da oficina. `comClientes` só no piloto: uma oficina
 * nova não herda nome, telefone nem placa de outra.
 */
export async function seedTenant(tenant: string, comClientes: boolean): Promise<void> {
  const jaTem = await get<{ count: number }>(
    "SELECT COUNT(*) as count FROM services WHERE tenant_id = ?",
    [tenant],
  );
  if ((jaTem?.count ?? 0) > 0) return;

  for (const m of MECHANICS) {
    await insertRow("mechanics", { tenant_id: tenant, ...m, active: 1 });
  }
  for (const s of SERVICES) {
    await insertRow("services", { tenant_id: tenant, ...s, color: "#12663D", active: 1 });
  }
  for (const p of PARTS) {
    await insertRow("parts", { tenant_id: tenant, ...p, low_stock_alert: 5 });
  }
  if (!comClientes) return;
  const clientIds: number[] = [];
  for (const c of CLIENTS) {
    clientIds.push(await insertRow("clients", { tenant_id: tenant, ...c, email: "" }));
  }
  for (const v of VEHICLES) {
    const { client_index, ...rest } = v;
    await insertRow("vehicles", {
      tenant_id: tenant,
      client_id: clientIds[Number(client_index)],
      ...rest,
    });
  }
}

async function ensureDefaultTenant(): Promise<void> {
  const existing = await get<{ tenant_id: string }>("SELECT tenant_id FROM tenants WHERE tenant_id = 'default'");
  if (existing) return;
  let slug = "oficina-piloto";
  const taken = await get<{ slug: string }>("SELECT slug FROM tenants WHERE slug = ?", [slug]);
  if (taken) slug = "oficina-piloto-2";
  await run(
    "INSERT INTO tenants (tenant_id, nome, slug) VALUES ('default', 'Oficina Piloto', ?)",
    [slug],
  );
}

/**
 * Idempotente. O catálogo do piloto só entra enquanto a oficina default
 * não tem serviço. Um redeploy não ressuscita linha apagada.
 */
export async function ensureSeeded(): Promise<void> {
  try {
    await run("INSERT OR IGNORE INTO _meta (key, value) VALUES ('order_counter', '0')");
    await run("INSERT OR IGNORE INTO _meta (key, value) VALUES ('order_prefix', 'OS')");
    await ensureDefaultTenant();
    await seedTenant("default", true);
  } catch {
    // O seed nunca pode derrubar uma request.
  }
}
