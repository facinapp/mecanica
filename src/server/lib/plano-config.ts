/**
 * Único lugar dos números do plano da oficina.
 * Tudo que é valor é PROPOSTA, até a decisão do dono do facin.
 * Não há cobrança automática nesta etapa.
 *
 * O radar de mercado vence o teto e a métrica do plano antigo:
 * contam ordens criadas no mês, não ordens entregues.
 * O pacote de volume de OS não entra.
 */

export const PLANO_MECANICA = {
  tetoOsCriadasMesGratis: 15,
  avisoFracao: 0.8,
  carenciaHoras: 72,
  usuariosGratis: 1,
  usuariosInclusosOficina: 2,
  usuariosInclusosEquipe: 6,
  diasMesAvulso: 30,
  diasAnual: 365,
  diasRetorno: 90,
  marcaLinha: "Horário marcado pelo facin.app",
  propostaCentavos: {
    pagoMensal: 4990,
    pagoAnualPorMes: 3990,
    equipeMensal: 8990,
    equipeAnualPorMes: 7190,
    usuarioExtraMensal: 1490,
    mesAvulso: 5990,
  },
} as const;

export function reaisDeCentavos(centavos: number): string {
  return (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function propostasDoPlano() {
  const p = PLANO_MECANICA.propostaCentavos;
  return [
    { id: "pago", nome: "Plano pago", detalhe: "Ordens novas sem teto, 2 acessos e a marca sai da página.", valor: `${reaisDeCentavos(p.pagoMensal)} por mês`, anual: `${reaisDeCentavos(p.pagoAnualPorMes)} por mês no anual` },
    { id: "equipe", nome: "Oficina equipe", detalhe: "Até 6 acessos, comissão por mecânico e giro de peças.", valor: `${reaisDeCentavos(p.equipeMensal)} por mês`, anual: `${reaisDeCentavos(p.equipeAnualPorMes)} por mês no anual` },
    { id: "avulso", nome: "Mês avulso", detalhe: "Os recursos do plano pago por 30 dias, sem mensalidade.", valor: reaisDeCentavos(p.mesAvulso), anual: "" },
    { id: "extra", nome: "Acesso extra", detalhe: "Mais uma pessoa no painel, enquanto estiver anotado.", valor: `${reaisDeCentavos(p.usuarioExtraMensal)} por mês`, anual: "" },
  ];
}
