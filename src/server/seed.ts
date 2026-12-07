import { get, run } from "./db.ts";

/**
 * Seed do piloto — dados de EXEMPLO, em PT-BR, sem nada inventado como
 * real: mecânicos, serviços, peças, clientes e veículos com placa
 * Mercosul. Preços em R$ são de exemplo para o piloto; os reais entram
 * com o cadastro do dono. Roda na primeira request de cada isolate, só
 * enquanto a tabela está vazia — um redeploy nunca ressuscita uma linha
 * apagada, e o contador nunca é zerado.
 */

type MechanicSeed = [id: number, name: string, title: string, color: string, comissao: number];
type ServiceSeed = [id: number, name: string, description: string, duration: number, price: number, category: string];
type PartSeed = [id: number, name: string, brand: string, sku: string, price: number, cost: number, stock: number];
type ClientSeed = [id: number, name: string, phone: string];
type VehicleSeed = [id: number, clientId: number, brand: string, model: string, year: number, plate: string];

const MECHANICS: MechanicSeed[] = [
  [1, "Marcos", "Mecânico — Dono", "#15803d", 0],
  [2, "Paulo", "Mecânico", "#2563eb", 10],
  [3, "André", "Mecânico", "#d97706", 10],
  [4, "Tiago", "Auxiliar", "#7c3aed", 5],
];

const SERVICES: ServiceSeed[] = [
  [1, "Troca de óleo", "Troca do óleo do motor e do filtro de óleo.", 60, 180, "Revisão"],
  [2, "Revisão completa", "Revisão geral: óleo, filtros, freios, suspensão e fluidos.", 180, 450, "Revisão"],
  [3, "Freios", "Pastilhas, discos e fluido de freio: inspeção e troca.", 120, 320, "Freios"],
  [4, "Alinhamento + balanceamento", "Alinhamento 3D e balanceamento das quatro rodas.", 90, 160, "Suspensão"],
  [5, "Troca de filtro", "Filtro de ar, de combustível e de cabine.", 45, 120, "Revisão"],
  [6, "Troca de correia dentada", "Correia dentada + tensionador, com conferência do ponto.", 240, 650, "Motor"],
  [7, "Ar-condicionado", "Higienização, recarga de gás e troca do filtro de cabine.", 90, 280, "Conforto"],
  [8, "Diagnóstico eletrônico", "Scanner: leitura de falhas, sensores e módulos.", 60, 150, "Elétrica"],
];

const PARTS: PartSeed[] = [
  [1, "Óleo de motor 5W30 (1 L)", "Lubrax", "OL-5W30", 42, 28, 24],
  [2, "Filtro de óleo", "Mann", "FO-110", 35, 18, 18],
  [3, "Pastilha de freio dianteira", "Brembo", "PF-DIAN", 180, 110, 8],
  [4, "Filtro de ar", "Mann", "FA-220", 55, 30, 12],
  [5, "Filtro de combustível", "Mann", "FC-330", 48, 26, 10],
  [6, "Correia dentada", "Gates", "CD-440", 220, 140, 4],
  [7, "Fluido de freio DOT 4 (500 ml)", "Brembo", "FF-DOT4", 32, 18, 15],
  [8, "Vela de ignição", "NGK", "VG-550", 28, 15, 20],
];

const CLIENTS: ClientSeed[] = [
  [1, "João Silva", "(11) 98765-4321"],
  [2, "Maria Santos", "(11) 97654-3210"],
  [3, "Carlos Oliveira", "(21) 96543-2109"],
  [4, "Ana Souza", "(31) 95432-1098"],
];

const VEHICLES: VehicleSeed[] = [
  [1, 1, "Volkswagen", "Gol 1.0", 2018, "ABC1D23"],
  [2, 1, "Fiat", "Argo 1.3", 2021, "DEF2E45"],
  [3, 2, "Chevrolet", "Onix 1.0", 2020, "GHI3F67"],
  [4, 3, "Toyota", "Corolla 2.0", 2019, "JKL4G89"],
  [5, 4, "Hyundai", "HB20 1.0", 2022, "MNO5H12"],
];

async function seedIfEmpty(table: string, columns: string[], rows: readonly unknown[][]): Promise<void> {
  const existing = await get<{ count: number }>(`SELECT COUNT(*) as count FROM ${table}`);
  if ((existing?.count ?? 0) > 0) return;
  const placeholders = rows.map(() => `(${columns.map(() => "?").join(", ")})`).join(", ");
  await run(
    `INSERT OR IGNORE INTO ${table} (${columns.join(", ")}) VALUES ${placeholders}`,
    rows.flat(),
  );
}

/**
 * Idempotente. O seed só insere enquanto a tabela está vazia no D1
 * inteiro; as linhas de _meta são INSERT OR IGNORE, então um contador
 * existente nunca é zerado.
 */
export async function ensureSeeded(): Promise<void> {
  try {
    await run("INSERT OR IGNORE INTO _meta (key, value) VALUES ('order_counter', '0')");
    await run("INSERT OR IGNORE INTO _meta (key, value) VALUES ('order_prefix', 'OS')");
    await seedIfEmpty("mechanics", ["id", "name", "title", "color", "comissao_percent"], MECHANICS);
    await seedIfEmpty("services", ["id", "name", "description", "duration", "price", "category"], SERVICES);
    await seedIfEmpty("parts", ["id", "name", "brand", "sku", "price", "cost", "stock"], PARTS);
    await seedIfEmpty("clients", ["id", "name", "phone"], CLIENTS);
    await seedIfEmpty("vehicles", ["id", "client_id", "brand", "model", "year", "plate"], VEHICLES);
  } catch {
    // O seed nunca pode falhar uma request; tenta de novo na próxima.
  }
}
