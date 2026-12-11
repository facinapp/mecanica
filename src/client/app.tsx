import { useEffect, useState } from "preact/hooks";
import { api, clearToken, getToken, setToken, setUnauthorizedHandler, type Sessao } from "./api.ts";
import { Esqueleto, Marca } from "./ui.tsx";
import { LoginScreen } from "./screens/login-screen.tsx";
import { PinScreen } from "./screens/pin-screen.tsx";
import { HojeScreen } from "./screens/hoje-screen.tsx";
import { OrdensScreen } from "./screens/ordens-screen.tsx";
import { VeiculosScreen } from "./screens/veiculos-screen.tsx";
import { ClientesScreen } from "./screens/clientes-screen.tsx";
import { PecasScreen } from "./screens/pecas-screen.tsx";
import { ServicosScreen } from "./screens/servicos-screen.tsx";
import { MecanicosScreen } from "./screens/mecanicos-screen.tsx";
import { CaixaScreen } from "./screens/caixa-screen.tsx";
import { AjustesScreen } from "./screens/ajustes-screen.tsx";
import { PlanoScreen } from "./screens/plano-screen.tsx";
import { RelatoriosScreen } from "./screens/relatorios-screen.tsx";
import { RecadosScreen } from "./screens/recados-screen.tsx";

type Aba = "hoje" | "ordens" | "veiculos" | "clientes" | "pecas" | "servicos" | "mecanicos" | "caixa" | "relatorios" | "recados" | "plano" | "ajustes";

const ABAS: { id: Aba; label: string }[] = [
  { id: "hoje", label: "Hoje" },
  { id: "ordens", label: "Ordens" },
  { id: "veiculos", label: "Veículos" },
  { id: "clientes", label: "Clientes" },
  { id: "pecas", label: "Peças" },
  { id: "servicos", label: "Serviços" },
  { id: "mecanicos", label: "Mecânicos" },
  { id: "caixa", label: "Caixa" },
  { id: "relatorios", label: "Relatórios" },
  { id: "recados", label: "Recados" },
  { id: "plano", label: "Plano" },
  { id: "ajustes", label: "Ajustes" },
];

export function App() {
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [pronto, setPronto] = useState(false);
  const [aba, setAba] = useState<Aba>("hoje");

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearToken();
      setSessao(null);
    });
    if (!getToken()) {
      setPronto(true);
      return;
    }
    api<Omit<Sessao, "token">>("GET", "/api/auth/me")
      .then((me) => setSessao({ ...me, token: getToken() }))
      .catch(() => { clearToken(); setSessao(null); })
      .finally(() => setPronto(true));
  }, []);

  function entrou(s: Sessao) {
    setToken(s.token);
    setSessao(s);
  }

  function sair() {
    clearToken();
    setSessao(null);
    setAba("hoje");
  }

  if (!pronto) {
    return <div class="shell"><div class="pad" style="padding-top:24px"><Esqueleto /></div></div>;
  }
  if (!sessao) return <LoginScreen onOk={entrou} />;
  if (!sessao.tem_pin) return <PinScreen onOk={() => setSessao({ ...sessao, tem_pin: true })} />;

  return (
    <div class="shell">
      <header class="top">
        <div class="brand-row">
          <Marca />
          <div>
            <p class="brand">facin.app</p>
            <p class="shop">{sessao.nome || "Oficina"}</p>
          </div>
        </div>
        <nav class="menu" aria-label="Módulos da oficina">
          {ABAS.map((item) => (
            <button key={item.id} type="button" aria-current={aba === item.id ? "page" : undefined} onClick={() => setAba(item.id)}>
              {item.label}
            </button>
          ))}
        </nav>
      </header>
      <main class="pad">
        {aba === "hoje" && <HojeScreen />}
        {aba === "ordens" && <OrdensScreen />}
        {aba === "veiculos" && <VeiculosScreen />}
        {aba === "clientes" && <ClientesScreen />}
        {aba === "pecas" && <PecasScreen />}
        {aba === "servicos" && <ServicosScreen />}
        {aba === "mecanicos" && <MecanicosScreen />}
        {aba === "caixa" && <CaixaScreen />}
        {aba === "relatorios" && <RelatoriosScreen />}
        {aba === "recados" && <RecadosScreen />}
        {aba === "plano" && <PlanoScreen />}
        {aba === "ajustes" && <AjustesScreen sessao={sessao} onSessao={setSessao} onSair={sair} />}
      </main>
    </div>
  );
}
