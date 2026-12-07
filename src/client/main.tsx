import { render } from "preact";
import { App } from "./app";
import { Agendar } from "./public/agendar";
import { Landing } from "./public/landing";
import "./styles.css";

// Superfícies (Fase 1):
//   /          landing da oficina (vitrine + agendamento)
//   /agendar   agenda pública em 3 passos
//   /painel    painel do dono (Fase 1: aberto, sem PIN — o login chega na Fase 2)
const path = window.location.pathname;
if (path.startsWith("/agendar")) {
  render(<Agendar />, document.getElementById("app")!);
} else if (path === "/" || path === "") {
  render(<Landing />, document.getElementById("app")!);
} else {
  render(<App />, document.getElementById("app")!);
}
