import { useEffect, useState } from "preact/hooks";
import { api, ErroApi } from "../api.ts";
import { Erro, Esqueleto, Titulo, TravaPlano, Vazio } from "../ui.tsx";

interface Recado {
  tipo: string;
  titulo: string;
  texto: string;
  whatsapp: string;
  cliente: string;
  placa: string;
}

export function RecadosScreen() {
  const [lista, setLista] = useState<Recado[]>([]);
  const [trava, setTrava] = useState(false);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  function carregar() {
    setCarregando(true);
    setErro("");
    setTrava(false);
    api<{ recados: Recado[] }>("GET", "/api/owner/recados")
      .then((d) => setLista(d.recados))
      .catch((e) => {
        if (e instanceof ErroApi && e.status === 403) setTrava(true);
        else setErro(e instanceof Error ? e.message : "Não consegui montar os recados.");
      })
      .finally(() => setCarregando(false));
  }

  useEffect(() => { carregar(); }, []);

  if (carregando) return <Esqueleto />;
  if (trava) {
    return (
      <div>
        <Titulo titulo="Recados" lede="Mensagem pronta. O envio sai do seu WhatsApp." />
        <div style="margin-top:16px">
          <TravaPlano titulo="Fila num toque" texto="Confirmação, lembrete e aviso de carro pronto numa lista só. O botão abre o WhatsApp. Nada é enviado sozinho." />
        </div>
      </div>
    );
  }

  return (
    <div>
      <Titulo titulo="Recados" lede="Toque para abrir o WhatsApp com o texto pronto. O envio é manual." />
      {erro && <div style="margin-top:12px"><Erro mensagem={erro} onTentar={carregar} /></div>}
      {!carregando && lista.length === 0 && (
        <div style="margin-top:16px"><Vazio titulo="Nenhum recado agora" texto="Entram aqui os horários ainda não feitos e os carros prontos para buscar." /></div>
      )}
      <div class="stack">
        {lista.map((r, i) => (
          <article key={`${r.tipo}-${r.placa}-${i}`} class="card">
            <p class="pill">{r.titulo}</p>
            <p style="margin:8px 0 0;font-weight:700">{r.cliente} · {r.placa}</p>
            <p class="lede">{r.texto}</p>
            {r.whatsapp
              ? <a class="btn-primary" style="margin-top:12px" href={r.whatsapp} target="_blank" rel="noreferrer">Abrir no WhatsApp</a>
              : <p class="lede">Sem telefone com DDD para abrir o WhatsApp.</p>}
          </article>
        ))}
      </div>
    </div>
  );
}
