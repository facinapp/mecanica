/** Lembrete e confirmação por WhatsApp — só link `wa.me`, sem API paga. */
import { waMeLink } from "../../shared/mensagens.ts";

export function buildWhatsAppLink(phone: string, message: string): string {
  return waMeLink(phone, message);
}

export function reminderMessage(opts: {
  shopName: string;
  clientName: string;
  serviceName: string;
  staffName: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  plate: string;
}): string {
  const [y, m, d] = opts.date.split("-");
  const dateBR = `${d}/${m}/${y}`;
  return (
    `Olá, ${opts.clientName}! Lembrete do seu horário na ${opts.shopName}:\n` +
    `${opts.serviceName} com ${opts.staffName}, dia ${dateBR} às ${opts.startTime} — veículo ${opts.plate}.\n` +
    `Qualquer coisa, responde aqui. Até lá!`
  );
}

/** Texto que o cliente envia para a oficina para confirmar o horário. */
export function confirmMessage(opts: {
  clientName: string;
  serviceName: string;
  staffName: string;
  date: string;
  startTime: string;
  plate: string;
}): string {
  const [y, m, d] = opts.date.split("-");
  return (
    `Olá! Sou ${opts.clientName} e quero confirmar meu horário: ` +
    `${opts.serviceName} com ${opts.staffName}, dia ${d}/${m}/${y} às ${opts.startTime} — veículo ${opts.plate}.`
  );
}
