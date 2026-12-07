/** Cliente HTTP mínimo do facin-mecanica (fetch + JSON). */

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Erro ${res.status}`);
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
}

export interface Mecanico {
  id: number;
  name: string;
  title: string;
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
