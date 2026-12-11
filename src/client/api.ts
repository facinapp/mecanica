/** Cliente HTTP da oficina. Erro de rede nunca aparece em inglês. */

const TOKEN_KEY = "facin.mecanica.token";

export function getToken(): string {
  try { return localStorage.getItem(TOKEN_KEY) ?? ""; } catch { return ""; }
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

let aoNaoAutorizado = () => {};

export function setUnauthorizedHandler(fn: () => void): void {
  aoNaoAutorizado = fn;
}

const SEM_SESSAO = ["/api/auth/login", "/api/auth/cadastro", "/api/auth/pin", "/api/auth/ativar", "/api/auth/recuperar", "/api/auth/status"];

export class ErroApi extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json" };
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error("Não consegui falar com a oficina. Verifique a conexão e tente de novo.");
  }
  const data = await res.json().catch(() => ({} as { error?: string }));
  const login = SEM_SESSAO.some((p) => path === p || path.startsWith(`${p}?`));
  if (res.status === 401 && !login) aoNaoAutorizado();
  if (!res.ok) {
    const msg = data.error;
    const texto = !msg || /failed to fetch|network|unexpected token/i.test(msg)
      ? "Não deu certo agora. Tente de novo."
      : msg;
    throw new ErroApi(res.status, texto);
  }
  return data as T;
}

export interface Servico {
  id: number;
  name: string;
  description: string;
  duration: number;
  price: number;
  category: string;
  active?: number;
}

export interface Mecanico {
  id: number;
  name: string;
  title: string;
  phone?: string;
  comissao_percent?: number;
  active?: number;
}

export interface Cliente {
  id: number;
  name: string;
  phone: string;
  email: string;
  notes: string;
}

export interface Veiculo {
  id: number;
  plate: string;
  brand: string;
  model: string;
  year: number | null;
  client_id: number;
}

export interface Order {
  id: number;
  identifier: string;
  status: string;
  status_label: string;
  scheduled_date: string;
  start_time: string;
  end_time: string;
  total_price: number;
  forma_pagamento: string;
  comissao_valor: number;
  notes: string;
  client_name?: string;
  client_phone?: string;
  plate?: string;
  vehicle_brand?: string;
  vehicle_model?: string;
  mechanic_name?: string | null;
  service_names?: string | null;
  services?: { id: number; service_id: number; name: string; price: number; duration: number }[];
  parts?: { id: number; part_id: number; name: string; quantity: number; price: number }[];
}

export interface Part {
  id: number;
  name: string;
  brand: string;
  sku: string;
  price: number;
  cost: number;
  stock: number;
  low_stock_alert: number;
}

export interface DiaHorario {
  aberto: boolean;
  inicio: string;
  fim: string;
}

export interface Configuracoes {
  nome: string;
  whatsapp: string;
  telefone: string;
  endereco: string;
  pix_chave: string;
  pix_nome: string;
  pix_cidade: string;
  email_controlador: string;
  antecedencia_minima_min: number;
  intervalo_min: number;
  horarios: Record<string, DiaHorario>;
}

export interface OficinaPublica {
  encontrada: boolean;
  slug: string;
  nome: string;
  endereco: string;
  telefone: string;
  whatsapp: string;
  whatsapp_link: string;
  horarios: Record<string, DiaHorario>;
  horario_resumo: string;
  dias: string[];
  servicos: Servico[];
  mecanicos: Mecanico[];
  mostrar_marca?: boolean;
  marca_linha?: string;
  error?: string;
}

export interface PlanoVista {
  plano: "gratis" | "pago";
  degrau: "oficina" | "equipe";
  estado: "folga" | "aviso" | "carencia" | "limite" | "pago";
  mes: string;
  uso: number;
  teto: number;
  carencia_ate: string;
  bloqueia_nova_os: boolean;
  mostrar_marca: boolean;
  marca_linha: string;
  usuarios_usados: number;
  usuarios_limite: number;
  usuarios_extras: number;
  expirado: boolean;
  aviso_preco?: string;
  proposta?: { id: string; nome: string; detalhe: string; valor: string; anual: string }[];
  recursos: {
    relatorios: boolean;
    caixa_periodo: boolean;
    recados: boolean;
    estoque_periodo: boolean;
    retornos: boolean;
  };
}

export interface Sessao {
  token: string;
  tenant: string;
  nome: string;
  slug: string;
  email?: string;
  tem_pin: boolean;
}
