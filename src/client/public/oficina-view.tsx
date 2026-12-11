import type { OficinaPublica } from "../api.ts";
import { formatBRL } from "../../shared/format.ts";
import { Marca } from "../ui.tsx";

export function OficinaView(props: { oficina: OficinaPublica; agendarHref: string }) {
  const o = props.oficina;
  const mapa = o.endereco
    ? `https://maps.google.com/maps?q=${encodeURIComponent(o.endereco)}&z=16&output=embed`
    : "";
  return (
    <div class="shell">
      <header class="top">
        <div class="brand-row">
          {o.mostrar_marca !== false && <Marca />}
          <div>
            {o.mostrar_marca !== false && <p class="brand">facin.app</p>}
            <p class={o.mostrar_marca === false ? "brand" : "shop"} style={o.mostrar_marca === false ? "color:#181715" : ""}>{o.nome}</p>
          </div>
        </div>
      </header>
      <div class="pad">
        <p class="pill">Oficina</p>
        <h1 class="titulo">{o.nome}</h1>
        <p class="lede">Escolha o serviço, o mecânico e o horário. Sem aplicativo.</p>
        <a class="btn-primary" style="margin-top:18px" href={props.agendarHref}>Agendar horário</a>
        {o.whatsapp_link && (
          <a class="btn-secondary" style="margin-top:10px" href={o.whatsapp_link} target="_blank" rel="noreferrer">
            Chamar no WhatsApp
          </a>
        )}

        {o.servicos.length > 0 && (
          <>
            <h2 class="titulo" style="font-size:1.35rem;margin-top:28px">Serviços</h2>
            <div class="stack">
              {o.servicos.map((s) => (
                <a key={s.id} class="card" href={props.agendarHref} style="text-decoration:none;color:inherit">
                  {s.category && <p class="pill">{s.category}</p>}
                  <p style="margin:8px 0 0;font-weight:700;font-size:1.05rem">{s.name}</p>
                  {s.description && <p class="lede">{s.description}</p>}
                  <p style="margin:10px 0 0;font-weight:650">{formatBRL(s.price)} · {s.duration} min</p>
                </a>
              ))}
            </div>
          </>
        )}

        {(o.endereco || o.telefone || o.horario_resumo) && (
          <div class="card stack" style="margin-top:16px">
            <p style="margin:0;font-weight:700">A oficina</p>
            {o.horario_resumo && <p class="lede" style="margin:0">{o.horario_resumo}</p>}
            {o.endereco && <p class="lede" style="margin:0">{o.endereco}</p>}
            {o.telefone && <p class="lede" style="margin:0"><a href={`tel:${o.telefone.replace(/\s/g, "")}`}>{o.telefone}</a></p>}
          </div>
        )}

        {mapa && (
          <div style="margin-top:12px">
            <iframe class="mapa" title={`Mapa de ${o.nome}`} src={mapa} loading="lazy" referrerpolicy="no-referrer-when-downgrade" />
            <a class="btn-quiet" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.endereco)}`} target="_blank" rel="noreferrer">
              Abrir no mapa
            </a>
          </div>
        )}

        {o.mecanicos.length > 0 && (
          <>
            <h2 class="titulo" style="font-size:1.35rem;margin-top:8px">Quem cuida do carro</h2>
            <div class="chips" style="margin-top:12px">
              {o.mecanicos.map((m) => (
                <span key={m.id} class="chip" style="cursor:default">{m.name}{m.title ? `, ${m.title}` : ""}</span>
              ))}
            </div>
          </>
        )}
      </div>
      <footer class="rodape">
        {o.mostrar_marca !== false && o.marca_linha && <p style="margin:0 0 8px;font-weight:650;color:#12663D">{o.marca_linha}</p>}
        <a href="/painel">Área da oficina</a>
        {" · "}
        <a href={o.slug ? `/privacidade?slug=${encodeURIComponent(o.slug)}` : "/privacidade"}>Privacidade</a>
      </footer>
    </div>
  );
}
