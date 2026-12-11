import type { ComponentChildren } from "preact";
import { addDaysISO, hojeOficina, rotuloDia } from "../shared/calendario.ts";

export function Marca() {
  return (
    <span class="mark" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
        <path d="M4 14.5c2.2-1.2 3.4-3.6 3.2-6.2.8.3 1.6.4 2.4.2 1.6 2.2 4.2 3.4 7.2 3.1" stroke="#F4F1EA" stroke-width="1.8" stroke-linecap="round"/>
        <circle cx="6.2" cy="7.2" r="1.5" fill="#F4F1EA"/>
        <path d="M3 17.5h16" stroke="#F4F1EA" stroke-width="1.8" stroke-linecap="round"/>
      </svg>
    </span>
  );
}

export function Titulo(props: { titulo: string; lede?: string }) {
  return (
    <header>
      <h1 class="titulo">{props.titulo}</h1>
      {props.lede && <p class="lede">{props.lede}</p>}
    </header>
  );
}

export function Cartao(props: { children: ComponentChildren; class?: string }) {
  return <article class={`card ${props.class ?? ""}`}>{props.children}</article>;
}

export function Vazio(props: { titulo: string; texto: string; acao?: ComponentChildren }) {
  return (
    <div class="card">
      <p style="margin:0;font-weight:650">{props.titulo}</p>
      <p class="lede">{props.texto}</p>
      {props.acao && <div style="margin-top:14px">{props.acao}</div>}
    </div>
  );
}

export function Esqueleto(props: { linhas?: number }) {
  const n = props.linhas ?? 3;
  return (
    <div class="stack" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} class="skeleton" style={`height:${i === 0 ? 88 : 72}px`} />
      ))}
    </div>
  );
}

export function Erro(props: { mensagem: string; onTentar: () => void }) {
  return (
    <div class="erro">
      <p style="margin:0;font-weight:650">{props.mensagem}</p>
      <button type="button" class="btn-secondary" style="margin-top:12px;background:#FAF8F4" onClick={props.onTentar}>
        Tentar de novo
      </button>
    </div>
  );
}

export function Campo(props: {
  label: string;
  value: string;
  onInput: (value: string) => void;
  type?: string;
  inputMode?: "text" | "numeric" | "tel" | "email" | "decimal";
  placeholder?: string;
  autoComplete?: string;
}) {
  return (
    <label>
      <span class="label">{props.label}</span>
      <input
        class="field"
        type={props.type ?? "text"}
        inputMode={props.inputMode}
        placeholder={props.placeholder}
        autocomplete={props.autoComplete}
        value={props.value}
        onInput={(e) => props.onInput((e.target as HTMLInputElement).value)}
      />
    </label>
  );
}

export function TravaPlano(props: { titulo: string; texto: string }) {
  return (
    <article class="card">
      <p class="pill">No plano pago</p>
      <p style="margin:10px 0 0;font-weight:700">{props.titulo}</p>
      <p class="lede">{props.texto}</p>
      <p class="lede">Proposta em estudo. Ainda sem cobrança. O registro fica em Plano.</p>
    </article>
  );
}

export function DiaStepper(props: { iso: string; onChange: (iso: string) => void }) {
  const hoje = hojeOficina();
  return (
    <div class="stepper">
      <button type="button" aria-label="Dia anterior" onClick={() => props.onChange(addDaysISO(props.iso, -1))}>‹</button>
      <div class="card" style="padding:10px 12px;text-align:center">
        <p style="margin:0;font-weight:700">{props.iso === hoje ? "Hoje" : rotuloDia(props.iso)}</p>
        <p style="margin:2px 0 0;color:#57534C;font-size:.8rem">{props.iso.split("-").reverse().join("/")}</p>
      </div>
      <button type="button" aria-label="Próximo dia" onClick={() => props.onChange(addDaysISO(props.iso, 1))}>›</button>
    </div>
  );
}
