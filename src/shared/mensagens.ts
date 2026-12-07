/**
 * Mensagens por WhatsApp — disparo manual via wa.me, sem API paga.
 *
 * O facin NÃO envia sozinho: o dono toca "Enviar no WhatsApp" e o WhatsApp
 * abre no celular dele, com a mensagem pronta. Funções puras, usadas pelo
 * servidor e pelo painel.
 */
import { digitsOnly } from "./format.ts";

/** Primeiro nome — o que entra no lugar de {nome} na mensagem. */
export function primeiroNome(nome: string): string {
  return (nome ?? "").trim().split(/\s+/)[0] ?? "";
}

/**
 * Dígitos do telefone prontos para o wa.me: DDI 55 + DDD + número.
 * Sem DDD (só 8/9 dígitos) ou curto demais, devolve "" — sem link quebrado.
 */
export function normalizePhoneWaMe(phone: string): string {
  const d = digitsOnly(phone);
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if (d.length === 12 || d.length === 13) return d.startsWith("55") ? d : "";
  return "";
}

/** Link wa.me que abre a conversa com a mensagem pronta para enviar. */
export function waMeLink(phone: string, message: string): string {
  const digits = normalizePhoneWaMe(phone);
  if (!digits) return "";
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/** Data AAAA-MM-DD em DD/MM/AAAA, sem depender do locale. */
export function formatDataBR(dateISO: string): string {
  const [y, m, d] = (dateISO ?? "").split("-");
  return d && m && y ? `${d}/${m}/${y}` : dateISO;
}

/**
 * Mensagem de CONFIRMAÇÃO que o dono envia ao cliente (1 toque no painel):
 * "seu horário está confirmado". O envio acontece no WhatsApp do celular
 * do dono — o app só deixa a mensagem pronta.
 */
export function confirmacaoDonoMessage(opts: {
  shopName: string;
  clientName: string;
  serviceName: string;
  staffName: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  plate: string;
}): string {
  return (
    `Olá, ${primeiroNome(opts.clientName)}! Seu horário na ${opts.shopName} está confirmado:\n` +
    `${opts.serviceName} com ${opts.staffName}, dia ${formatDataBR(opts.date)} às ${opts.startTime} — veículo ${opts.plate}.\n` +
    `Te esperamos! Qualquer coisa, responde aqui.`
  );
}

/** Mensagem de LEMBRETE da véspera / do dia, enviada pelo dono. */
export function lembreteDonoMessage(opts: {
  shopName: string;
  clientName: string;
  serviceName: string;
  staffName: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  plate: string;
}): string {
  return (
    `Olá, ${primeiroNome(opts.clientName)}! Lembrete do seu horário na ${opts.shopName}:\n` +
    `${opts.serviceName} com ${opts.staffName}, dia ${formatDataBR(opts.date)} às ${opts.startTime} — veículo ${opts.plate}.\n` +
    `Qualquer coisa, responde aqui. Até lá!`
  );
}
