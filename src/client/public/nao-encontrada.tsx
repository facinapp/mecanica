import { Marca } from "../ui.tsx";

export function NaoEncontrada(props: { titulo?: string; texto?: string }) {
  return (
    <div class="shell">
      <div class="pad">
        <div class="brand-row" style="margin-top:28px">
          <Marca />
          <p class="brand">facin.app</p>
        </div>
        <h1 class="titulo" style="margin-top:28px">{props.titulo ?? "Não encontramos essa página"}</h1>
        <p class="lede">{props.texto ?? "O endereço pode ter mudado. Peça o link novo para a oficina."}</p>
        <a class="btn-primary" style="margin-top:22px" href="/">Voltar ao início</a>
      </div>
    </div>
  );
}
