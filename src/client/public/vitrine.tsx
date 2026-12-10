import { useEffect, useState } from "preact/hooks";
import { api, type OficinaPublica } from "../api.ts";
import { Erro, Esqueleto } from "../ui.tsx";
import { NaoEncontrada } from "./nao-encontrada.tsx";
import { OficinaView } from "./oficina-view.tsx";

export function Vitrine(props: { slug: string }) {
  const [oficina, setOficina] = useState<OficinaPublica | null>(null);
  const [erro, setErro] = useState("");
  const [sumiu, setSumiu] = useState(false);
  const [carregando, setCarregando] = useState(true);

  function carregar() {
    setCarregando(true);
    setErro("");
    setSumiu(false);
    api<OficinaPublica>("GET", `/api/public/oficina/${encodeURIComponent(props.slug)}`)
      .then(setOficina)
      .catch(async (e) => {
        const msg = e instanceof Error ? e.message : "";
        if (/não encontramos/i.test(msg)) setSumiu(true);
        else setErro(msg || "Não consegui carregar a oficina.");
      })
      .finally(() => setCarregando(false));
  }

  useEffect(() => { carregar(); }, [props.slug]);

  if (carregando) {
    return <div class="shell"><div class="pad" style="padding-top:24px"><Esqueleto linhas={4} /></div></div>;
  }
  if (sumiu) {
    return (
      <NaoEncontrada
        titulo="Não encontramos essa oficina"
        texto="O endereço pode ter mudado. Peça o link novo para a oficina."
      />
    );
  }
  if (erro || !oficina) {
    return <div class="shell"><div class="pad" style="padding-top:24px"><Erro mensagem={erro || "Não consegui carregar a oficina."} onTentar={carregar} /></div></div>;
  }
  return <OficinaView oficina={oficina} agendarHref={`/p/${props.slug}/agendar`} />;
}
