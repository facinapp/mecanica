import { useEffect, useState } from "preact/hooks";
import { api, type Order } from "../api.ts";
import { formatBRL, formatISODateBR } from "../../shared/format.ts";
import { hojeOficina } from "../../shared/calendario.ts";
import { DiaStepper, Erro, Esqueleto, Titulo, Vazio } from "../ui.tsx";

const FORMA: Record<string, string> = { pix: "Pix", dinheiro: "Dinheiro", cartao: "Cartão", sem_pagamento: "Sem forma" };

export function CaixaScreen() {
  const [dia, setDia] = useState(hojeOficina());
  const [dados, setDados] = useState<any>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  function carregar() {
    setCarregando(true);
    setErro("");
    setConfirmar(false);
    api<any>("GET", `/api/owner/caixa?data=${dia}`)
      .then(setDados)
      .catch((e) => setErro(e instanceof Error ? e.message : "Não consegui abrir o caixa."))
      .finally(() => setCarregando(false));
  }

  useEffect(() => { carregar(); }, [dia]);

  async function fechar() {
    try {
      await api("POST", "/api/owner/caixa/fechar", { data: dia });
      carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não consegui fechar o caixa.");
    }
  }

  const formas = Object.entries((dados?.caixa?.por_forma ?? {}) as Record<string, number>);
  const ordens: Order[] = dados?.orders ?? [];

  return (
    <div>
      <Titulo titulo="Caixa do dia" lede="Entra aqui o que foi entregue e pago. Fechar guarda o total do dia." />
      <div style="margin-top:16px"><DiaStepper iso={dia} onChange={setDia} /></div>
      {erro && <div style="margin-top:12px"><Erro mensagem={erro} onTentar={carregar} /></div>}
      {carregando && <Esqueleto />}
      {!carregando && dados && (
        <div class="stack">
          <div class="card" style="background:#12663D;color:#F4F1EA;border:0">
            <p style="margin:0;font-size:.8rem;font-weight:650;opacity:.85">Recebido em {formatISODateBR(dia)}</p>
            <p style="margin:6px 0 0;font-size:2rem;font-weight:750">{formatBRL(dados.caixa.total)}</p>
            {dados.fechado && <p style="margin:8px 0 0">Caixa fechado{dados.fechado_em ? ` · ${dados.fechado_em}` : ""}</p>}
          </div>
          {formas.length === 0 && <Vazio titulo="Nenhuma entrega paga" texto="O valor entra quando a ordem fica Entregue, com Pix, dinheiro ou cartão." />}
          {formas.map(([forma, valor]) => (
            <div key={forma} class="card" style="display:flex;justify-content:space-between">
              <span style="font-weight:650">{FORMA[forma] ?? forma}</span>
              <span style="font-weight:750">{formatBRL(valor)}</span>
            </div>
          ))}
          {ordens.map((o) => (
            <article key={o.id} class="card">
              <p style="margin:0;font-weight:700">{o.client_name} · {o.plate}</p>
              <p class="lede" style="margin:4px 0 0">{o.identifier} · {FORMA[o.forma_pagamento] ?? o.forma_pagamento} · {formatBRL(o.total_price)}</p>
            </article>
          ))}
          {!dados.fechado && !confirmar && (
            <button type="button" class="btn-primary" onClick={() => setConfirmar(true)}>Fechar o caixa</button>
          )}
          {!dados.fechado && confirmar && (
            <div class="card">
              <p style="margin:0;font-weight:650">Fechar com {formatBRL(dados.caixa.total)}?</p>
              <div class="stack" style="grid-template-columns:1fr 1fr">
                <button type="button" class="btn-secondary" onClick={() => setConfirmar(false)}>Voltar</button>
                <button type="button" class="btn-primary" onClick={fechar}>Confirmar</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
