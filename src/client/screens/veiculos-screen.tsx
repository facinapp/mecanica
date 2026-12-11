import { useEffect, useMemo, useState } from "preact/hooks";
import { api, ErroApi, type Veiculo } from "../api.ts";
import { Erro, Esqueleto, Titulo, TravaPlano, Vazio } from "../ui.tsx";

export function VeiculosScreen() {
  const [lista, setLista] = useState<Veiculo[]>([]);
  const [busca, setBusca] = useState("");
  const [retornos, setRetornos] = useState<{ plate: string; name: string; whatsapp: string; texto: string }[] | null>(null);
  const [travaRetorno, setTravaRetorno] = useState(false);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  function carregar() {
    setCarregando(true);
    setErro("");
    api<{ vehicles: Veiculo[] }>("GET", "/api/vehicles")
      .then((d) => setLista(d.vehicles))
      .catch((e) => setErro(e instanceof Error ? e.message : "Não consegui carregar os veículos."))
      .finally(() => setCarregando(false));
    api<{ lista: { plate: string; name: string; whatsapp: string; texto: string }[] }>("GET", "/api/owner/retornos")
      .then((d) => { setRetornos(d.lista); setTravaRetorno(false); })
      .catch((e) => { if (e instanceof ErroApi && e.status === 403) setTravaRetorno(true); });
  }

  useEffect(() => { carregar(); }, []);
  const q = busca.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const visiveis = useMemo(() => (q ? lista.filter((v) => String(v.plate).includes(q)) : lista), [lista, q]);

  return (
    <div>
      <Titulo titulo="Veículos" lede="A placa é a chave. O agendamento cria o carro se a placa ainda não existir." />
      <label><span class="label">Buscar placa</span>
        <input class="field" value={busca} placeholder="ABC1D23" onInput={(e) => setBusca((e.target as HTMLInputElement).value)} style="text-transform:uppercase;font-weight:700" />
      </label>
      {erro && <div style="margin-top:12px"><Erro mensagem={erro} onTentar={carregar} /></div>}
      {carregando && <Esqueleto />}
      {!carregando && visiveis.length === 0 && (
        <div style="margin-top:12px"><Vazio titulo={q ? "Nenhuma placa assim" : "Nenhum veículo"} texto="A placa chega junto com o agendamento, no nome do cliente." /></div>
      )}
      <div class="stack">
        {visiveis.map((v) => (
          <article key={v.id} class="card">
            <p style="margin:0;font-weight:750;letter-spacing:.04em">{v.plate}</p>
            <p class="lede" style="margin:4px 0 0">{[v.brand, v.model, v.year].filter(Boolean).join(" ") || "Marca e modelo a completar"}</p>
          </article>
        ))}
      </div>
      <h2 class="titulo" style="font-size:1.2rem">Hora de voltar</h2>
      <p class="lede">O histórico por placa continua aberto. A lista de quem já pode revisar fica no plano pago.</p>
      {travaRetorno && <div style="margin-top:12px"><TravaPlano titulo="Revisão que volta" texto="Carros com a última visita antiga, e a mensagem pronta para o WhatsApp. O envio continua no seu celular." /></div>}
      {!travaRetorno && retornos && retornos.length === 0 && <p class="lede">Nenhum carro parado além do prazo.</p>}
      {!travaRetorno && retornos && retornos.length > 0 && (
        <div class="stack">
          {retornos.map((r) => (
            <article key={r.plate} class="card">
              <p style="margin:0;font-weight:700">{r.plate} · {r.name}</p>
              <p class="lede">{r.texto}</p>
              {r.whatsapp && <a class="btn-secondary" href={r.whatsapp} target="_blank" rel="noreferrer">Abrir no WhatsApp</a>}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
