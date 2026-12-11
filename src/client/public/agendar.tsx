import { useEffect, useMemo, useState } from "preact/hooks";
import { api, type Mecanico, type OficinaPublica, type Servico } from "../api.ts";
import { formatBRL, formatPhoneBR, formatPlacaBR, isValidPhoneBR, isValidPlacaBR, formatISODateBR } from "../../shared/format.ts";
import { rotuloDia } from "../../shared/calendario.ts";
import { Erro, Esqueleto, Marca } from "../ui.tsx";

type Passo = 1 | 2 | 3;

export function Agendar(props: { slug?: string }) {
  const q = props.slug ? `?slug=${encodeURIComponent(props.slug)}` : "";
  const [passo, setPasso] = useState<Passo>(1);
  const [oficina, setOficina] = useState<OficinaPublica | null>(null);
  const [servicoId, setServicoId] = useState<number | null>(null);
  const [mecanicoId, setMecanicoId] = useState(0);
  const [dia, setDia] = useState("");
  const [horarios, setHorarios] = useState<string[]>([]);
  const [horario, setHorario] = useState("");
  const [carregandoHoras, setCarregandoHoras] = useState(false);
  const [avisoHoras, setAvisoHoras] = useState("");
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");
  const [placa, setPlaca] = useState("");
  const [marca, setMarca] = useState("");
  const [modelo, setModelo] = useState("");
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [sucesso, setSucesso] = useState<{ identifier: string; pix: string | null; whatsapp: string } | null>(null);

  const servico = useMemo(
    () => oficina?.servicos.find((s) => s.id === servicoId) ?? null,
    [oficina, servicoId],
  );

  function carregarOficina() {
    setCarregando(true);
    setErro("");
    const path = props.slug ? `/api/public/oficina/${encodeURIComponent(props.slug)}` : "/api/public/oficina";
    api<OficinaPublica>("GET", path)
      .then((o) => {
        setOficina(o);
        setDia((atual) => atual || o.dias[0] || "");
      })
      .catch((e) => setErro(e instanceof Error ? e.message : "Não consegui carregar a oficina."))
      .finally(() => setCarregando(false));
  }

  useEffect(() => { carregarOficina(); }, [props.slug]);

  useEffect(() => {
    if (passo !== 2 || !dia || !servicoId) return;
    let vivo = true;
    setCarregandoHoras(true);
    setAvisoHoras("");
    setHorarios([]);
    setHorario("");
    setErro("");
    const url = `/api/public/disponibilidade${q}${q ? "&" : "?"}data=${dia}&servico_ids=${servicoId}&mecanico_id=${mecanicoId}`;
    api<{ horarios: string[]; fechado?: boolean; aviso?: string }>("GET", url)
      .then((d) => {
        if (!vivo) return;
        setHorarios(d.horarios ?? []);
        setAvisoHoras(d.aviso || (d.fechado ? "A oficina não abre neste dia." : ""));
      })
      .catch((e) => { if (vivo) setErro(e instanceof Error ? e.message : "Não consegui ver os horários."); })
      .finally(() => { if (vivo) setCarregandoHoras(false); });
    return () => { vivo = false; };
  }, [passo, dia, servicoId, mecanicoId, q]);

  async function confirmar() {
    setErro("");
    if (nome.trim().length < 2) return setErro("Informe seu nome.");
    if (!isValidPhoneBR(telefone)) return setErro("Informe o telefone com DDD, ex.: (11) 99999-0000.");
    if (!isValidPlacaBR(placa)) return setErro("Informe a placa do veículo, ex.: ABC1D23.");
    if (!dia || !horario || !servicoId) return setErro("Volte e escolha o serviço, o dia e o horário.");
    setOcupado(true);
    try {
      const res = await api<{ order: { identifier: string }; pix: string | null; whatsapp: string }>("POST", "/api/public/agendamentos", {
        slug: props.slug,
        nome: nome.trim(),
        telefone,
        email: email.trim() || undefined,
        placa,
        marca: marca.trim() || undefined,
        modelo: modelo.trim() || undefined,
        servico_ids: [servicoId],
        mecanico_id: mecanicoId || null,
        data: dia,
        horario,
      });
      setSucesso({ identifier: res.order.identifier, pix: res.pix, whatsapp: res.whatsapp });
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui agendar. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  }

  if (sucesso && servico) {
    return (
      <div class="shell">
        <div class="pad">
          <div class="card" style="margin-top:28px;text-align:center">
            <p class="pill">Horário confirmado</p>
            <h1 class="titulo">Guarde o código {sucesso.identifier}</h1>
            <p class="lede">{servico.name}, {formatBRL(servico.price)}</p>
            <p class="lede">{formatISODateBR(dia)} às {horario}</p>
            <p class="lede">{nome} · {telefone}</p>
            <p class="lede">Veículo {placa.toUpperCase()}{marca ? ` ${marca} ${modelo}` : ""}</p>
            {sucesso.whatsapp && (
              <a class="btn-primary" style="margin-top:16px" href={sucesso.whatsapp} target="_blank" rel="noreferrer">Avisar a oficina no WhatsApp</a>
            )}
            {sucesso.pix && (
              <button type="button" class="btn-secondary" style="margin-top:10px" onClick={() => navigator.clipboard?.writeText(sucesso.pix!)}>
                Copiar Pix
              </button>
            )}
            <a class="btn-quiet" href={props.slug ? `/p/${props.slug}` : "/"}>Voltar</a>
            {oficina?.mostrar_marca !== false && (
              <p style="margin:16px 0 0;font-weight:650;color:#12663D">{oficina?.marca_linha || "Horário marcado pelo facin.app"}</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  const dias = oficina?.dias ?? [];
  const mecanicos: Mecanico[] = oficina?.mecanicos ?? [];
  const servicos: Servico[] = oficina?.servicos ?? [];

  return (
    <div class="shell">
      <header class="top">
        <div class="brand-row">
          {oficina?.mostrar_marca !== false && <Marca />}
          <div>
            {oficina?.mostrar_marca !== false && <p class="brand">facin.app</p>}
            <p class={oficina?.mostrar_marca === false ? "brand" : "shop"} style={oficina?.mostrar_marca === false ? "color:#181715" : ""}>{oficina?.nome || "Agendar"}</p>
          </div>
          <a href={props.slug ? `/p/${props.slug}` : "/"} style="margin-left:auto;color:#12663D;font-weight:650;text-decoration:none">Voltar</a>
        </div>
        <div class="passos" style="margin-top:12px">
          {["Serviço", "Horário", "Seus dados"].map((nomePasso, i) => (
            <span key={nomePasso} data-on={passo === i + 1 ? "1" : "0"} data-done={passo > i + 1 ? "1" : "0"}>{i + 1} {nomePasso}</span>
          ))}
        </div>
      </header>
      <div class="pad">
        {erro && <div style="margin-bottom:12px"><Erro mensagem={erro} onTentar={() => { setErro(""); if (!oficina) carregarOficina(); }} /></div>}
        {carregando && <Esqueleto linhas={4} />}

        {!carregando && passo === 1 && (
          <div>
            <h1 class="titulo">O que o carro precisa?</h1>
            <div class="stack">
              {servicos.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  class="card"
                  style={`text-align:left;cursor:pointer;border-color:${servicoId === s.id ? "#12663D" : "#D4CEC2"}`}
                  onClick={() => { setServicoId(s.id); setPasso(2); }}
                >
                  {s.category && <p class="pill">{s.category}</p>}
                  <p style="margin:8px 0 0;font-weight:700">{s.name}</p>
                  <p class="lede">{s.description}</p>
                  <p style="margin:8px 0 0;font-weight:650">{formatBRL(s.price)} · {s.duration} min</p>
                </button>
              ))}
              {servicos.length === 0 && <p class="lede">Nenhum serviço publicado ainda.</p>}
            </div>
          </div>
        )}

        {!carregando && passo === 2 && servico && (
          <div>
            <h1 class="titulo">Escolha o horário</h1>
            <p class="lede">{servico.name}, {formatBRL(servico.price)}, {servico.duration} min</p>
            <p class="label">Mecânico</p>
            <div class="chips">
              <button type="button" class="chip" aria-pressed={mecanicoId === 0} onClick={() => setMecanicoId(0)}>Qualquer</button>
              {mecanicos.map((m) => (
                <button key={m.id} type="button" class="chip" aria-pressed={mecanicoId === m.id} onClick={() => setMecanicoId(m.id)}>{m.name}</button>
              ))}
            </div>
            <p class="label">Dia</p>
            {dias.length === 0 && <p class="lede">A oficina não abriu nenhum dia na agenda.</p>}
            <div class="chips">
              {dias.map((d) => (
                <button key={d} type="button" class="chip" aria-pressed={dia === d} onClick={() => setDia(d)}>{rotuloDia(d)}</button>
              ))}
            </div>
            <p class="label">Horário</p>
            {carregandoHoras && <Esqueleto linhas={2} />}
            {!carregandoHoras && avisoHoras && <p class="aviso">{avisoHoras}</p>}
            {!carregandoHoras && !avisoHoras && horarios.length === 0 && dia && (
              <p class="lede">Nenhum horário livre neste dia. Escolha outro.</p>
            )}
            <div class="horas" style="margin-top:8px">
              {horarios.map((h) => (
                <button key={h} type="button" class="chip" aria-pressed={horario === h} onClick={() => setHorario(h)}>{h}</button>
              ))}
            </div>
            <div class="stack" style="grid-template-columns:1fr 1fr;margin-top:18px">
              <button type="button" class="btn-secondary" onClick={() => setPasso(1)}>Voltar</button>
              <button type="button" class="btn-primary" disabled={!horario} onClick={() => setPasso(3)}>Continuar</button>
            </div>
          </div>
        )}

        {!carregando && passo === 3 && servico && (
          <div>
            <h1 class="titulo">Seus dados</h1>
            <p class="lede">{servico.name}, {formatISODateBR(dia)} às {horario}</p>
            <label><span class="label">Nome completo</span>
              <input class="field" value={nome} onInput={(e) => setNome((e.target as HTMLInputElement).value)} placeholder="Seu nome" />
            </label>
            <label><span class="label">Telefone com DDD</span>
              <input class="field" inputMode="tel" value={telefone} placeholder="(00) 00000-0000" onInput={(e) => setTelefone(formatPhoneBR((e.target as HTMLInputElement).value))} />
            </label>
            <label><span class="label">E-mail (opcional)</span>
              <input class="field" inputMode="email" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} />
            </label>
            <label><span class="label">Placa</span>
              <input class="field" value={placa} placeholder="ABC1D23" onInput={(e) => setPlaca(formatPlacaBR((e.target as HTMLInputElement).value))} style="text-transform:uppercase;font-weight:700" />
            </label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
              <label><span class="label">Marca</span>
                <input class="field" value={marca} placeholder="Fiat" onInput={(e) => setMarca((e.target as HTMLInputElement).value)} />
              </label>
              <label><span class="label">Modelo</span>
                <input class="field" value={modelo} placeholder="Uno" onInput={(e) => setModelo((e.target as HTMLInputElement).value)} />
              </label>
            </div>
            <div class="stack" style="grid-template-columns:1fr 1fr">
              <button type="button" class="btn-secondary" onClick={() => setPasso(2)}>Voltar</button>
              <button type="button" class="btn-primary" disabled={ocupado} onClick={confirmar}>{ocupado ? "Agendando…" : "Confirmar"}</button>
            </div>
          </div>
        )}
        {oficina?.mostrar_marca !== false && (
          <p class="rodape">{oficina?.marca_linha || "Horário marcado pelo facin.app"}</p>
        )}
      </div>
    </div>
  );
}
