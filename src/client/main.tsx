import { render } from "preact";
import { App } from "./app";
import { Agendar } from "./public/agendar";
import { Landing } from "./public/landing";
import { Vitrine } from "./public/vitrine";
import { NaoEncontrada } from "./public/nao-encontrada";
import "./styles.css";
import { voltarDoThelinkpays } from "./components/assinar-thelinkpays";

void voltarDoThelinkpays();

const path = window.location.pathname.replace(/\/+$/, "") || "/";

if (path === "/") {
  render(<Landing />, document.getElementById("app")!);
} else if (path === "/agendar") {
  render(<Agendar />, document.getElementById("app")!);
} else if (path.startsWith("/p/")) {
  const resto = path.slice("/p/".length);
  const [slug, sub] = resto.split("/");
  if (!slug) {
    render(<NaoEncontrada titulo="Não encontramos essa oficina" texto="O endereço pode ter mudado. Peça o link novo para a oficina." />, document.getElementById("app")!);
  } else if (!sub) {
    render(<Vitrine slug={slug} />, document.getElementById("app")!);
  } else if (sub === "agendar") {
    render(<Agendar slug={slug} />, document.getElementById("app")!);
  } else {
    render(<NaoEncontrada />, document.getElementById("app")!);
  }
} else if (path === "/painel" || path.startsWith("/painel/")) {
  render(<App />, document.getElementById("app")!);
} else {
  render(<NaoEncontrada />, document.getElementById("app")!);
}
