import { useEffect, useState } from "preact/hooks";
import { api, type OficinaPublica } from "../api.ts";
import { Erro, Esqueleto } from "../ui.tsx";
import { OficinaView } from "./oficina-view.tsx";

export function Landing() {
  const [oficina, setOficina] = useState<OficinaPublica | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);

  function carregar() {
    setCarregando(true);
    setErro("");
    api<OficinaPublica>("GET", "/api/public/oficina")
      .then(setOficina)
      .catch((e) => setErro(e instanceof Error ? e.message : "Não consegui carregar a oficina."))
      .finally(() => setCarregando(false));
  }

  useEffect(() => { carregar(); }, []);

  if (carregando) {
    return <div class="shell"><div class="pad" style="padding-top:24px"><Esqueleto linhas={4} /></div></div>;
  }
  if (erro || !oficina) {
    return <div class="shell"><div class="pad" style="padding-top:24px"><Erro mensagem={erro || "Não consegui carregar a oficina."} onTentar={carregar} /></div></div>;
  }
  return <OficinaView oficina={oficina} agendarHref="/agendar" />;
}
