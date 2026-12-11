import type { PlanoVista } from "../api.ts";

const TOM: Record<PlanoVista["estado"], string> = {
  folga: "background:#E3F1EA;color:#0D4F2F",
  aviso: "background:#FBF0D9;color:#78440A",
  carencia: "background:#FBF0D9;color:#78440A",
  limite: "background:#FBE6E4;color:#8B1D1D",
  pago: "background:#12663D;color:#F4F1EA",
};

export function textoPlano(p: PlanoVista): string {
  if (p.estado === "pago") return `Plano pago registrado. ${p.uso} ordens novas neste mês, sem teto.`;
  if (p.estado === "aviso") return `${p.uso} de ${p.teto} ordens novas neste mês. O grátis está perto do fim.`;
  if (p.estado === "carencia") return `Chegou nas ${p.teto} ordens novas. Por 72 horas ainda dá para abrir ordem.`;
  if (p.estado === "limite") return "As 72 horas acabaram. Ordem já aberta segue até a entrega. Ordem nova volta no próximo mês.";
  return `${p.uso} de ${p.teto} ordens novas neste mês.`;
}

export function FaixaPlano(props: { plano: PlanoVista }) {
  const p = props.plano;
  return (
    <div class="card" style={`margin-top:14px;${TOM[p.estado]}`}>
      <p style="margin:0;font-size:.75rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase">
        {p.estado === "pago" ? "Plano pago" : "Grátis"}
      </p>
      <p style="margin:6px 0 0;font-weight:650">{textoPlano(p)}</p>
      {p.estado !== "pago" && (
        <div style="margin-top:10px;height:8px;border-radius:999px;background:rgba(24,23,21,.12);overflow:hidden">
          <div style={`height:100%;width:${Math.min(100, Math.round((p.uso / p.teto) * 100))}%;background:#12663D`} />
        </div>
      )}
    </div>
  );
}
