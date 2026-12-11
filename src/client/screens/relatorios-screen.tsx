import { useEffect, useState } from "preact/hooks";
import { api, ErroApi, getToken } from "../api.ts";
import { formatBRL } from "../../shared/format.ts";
import { Erro, Esqueleto, Titulo, TravaPlano, Vazio } from "../ui.tsx";

interface Relatorio {
  de: string;
  ate: string;
  receita: number;
  por_mecanico: { mecanico: string; ordens: number; receita: number; comissao: number }[];
  por_servico: { servico: string; ordens: number; receita: number; minutos_medios: number }[];
}

export function RelatoriosScreen() {
  const [dados, setDados] = useState<Relatorio | null>(null);
  const [trava, setTrava] = useState(false);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  function carregar() {
    setCarregando(true);
    setErro("");
    setTrava(false);
    api<Relatorio>("GET", "/api/owner/relatorios")
      .then(setDados)
      .catch((e) => {
        if (e instanceof ErroApi && e.status === 403) setTrava(true);
        else setErro(e instanceof Error ? e.message : "Não consegui montar o relatório.");
      })
      .finally(() => setCarregando(false));
  }

  useEffect(() => { carregar(); }, []);

  async function exportar() {
    const res = await fetch("/api/owner/relatorios.csv", { headers: { authorization: `Bearer ${getToken()}` } });
    if (!res.ok) {
      setErro("Não consegui exportar os lançamentos.");
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "caixa.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  if (carregando) return <Esqueleto />;
  if (trava) {
    return (
      <div>
        <Titulo titulo="Relatórios" lede="Ordens entregues, receita e tempo de box." />
        <div style="margin-top:16px">
          <TravaPlano titulo="Relatório do mês" texto="Receita por mecânico, por serviço e o tempo médio reservado no box. A exportação do caixa entra junto." />
        </div>
      </div>
    );
  }
  if (erro || !dados) return <Erro mensagem={erro || "Não consegui montar o relatório."} onTentar={carregar} />;

  return (
    <div>
      <Titulo titulo="Relatórios" lede={`Entregas de ${dados.de.split("-").reverse().join("/")} a ${dados.ate.split("-").reverse().join("/")}.`} />
      <div class="card" style="margin-top:16px;background:#12663D;color:#F4F1EA;border:0">
        <p style="margin:0;font-size:.75rem;font-weight:700">Receita entregue</p>
        <p style="margin:6px 0 0;font-size:1.8rem;font-weight:750">{formatBRL(dados.receita)}</p>
      </div>
      <h2 class="titulo" style="font-size:1.2rem">Por mecânico</h2>
      <div class="stack">
        {dados.por_mecanico.length === 0 && <Vazio titulo="Nenhuma entrega no período" texto="Quando uma ordem fica Entregue, ela entra aqui." />}
        {dados.por_mecanico.map((m) => (
          <article key={m.mecanico} class="card">
            <p style="margin:0;font-weight:700">{m.mecanico}</p>
            <p class="lede" style="margin:4px 0 0">{m.ordens} entregas · {formatBRL(Number(m.receita))} · comissão {formatBRL(Number(m.comissao))}</p>
          </article>
        ))}
      </div>
      <h2 class="titulo" style="font-size:1.2rem">Por serviço</h2>
      <div class="stack">
        {dados.por_servico.map((s) => (
          <article key={s.servico} class="card">
            <p style="margin:0;font-weight:700">{s.servico}</p>
            <p class="lede" style="margin:4px 0 0">{s.ordens} entregas · {formatBRL(Number(s.receita))} · cerca de {Math.round(Number(s.minutos_medios))} min no box</p>
          </article>
        ))}
      </div>
      <button type="button" class="btn-secondary" style="margin-top:16px" onClick={exportar}>Exportar lançamentos</button>
    </div>
  );
}
