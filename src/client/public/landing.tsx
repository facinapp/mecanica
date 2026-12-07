import { useEffect, useState } from "preact/hooks";
import { api, type Servico, type Mecanico } from "../api.ts";
import { formatBRL } from "../../shared/format.ts";

export function Landing() {
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [mecanicos, setMecanicos] = useState<Mecanico[]>([]);

  useEffect(() => {
    api<{ servicos: Servico[] }>("GET", "/api/public/servicos").then((d) => setServicos(d.servicos)).catch(() => {});
    api<{ mecanicos: Mecanico[] }>("GET", "/api/public/mecanicos").then((d) => setMecanicos(d.mecanicos)).catch(() => {});
  }, []);

  return (
    <div class="min-h-dvh">
      <header class="mx-auto flex max-w-3xl items-center justify-between px-5 py-5">
        <p class="text-xl font-extrabold tracking-tight text-pine">facin<span class="text-ink">.app</span></p>
        <a href="/painel" class="text-sm font-semibold text-stone-warm underline underline-offset-4">Área da oficina</a>
      </header>

      <main class="mx-auto max-w-3xl px-5 pb-16">
        <p class="mt-6 inline-block rounded-full bg-green-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-pine-dark">
          Oficina mecânica
        </p>
        <h1 class="font-display mt-4 text-5xl leading-[1.05] font-bold tracking-tight">
          Agende seu horário — facin.app
        </h1>
        <p class="mt-4 text-lg leading-relaxed text-stone-warm">
          Revisão, troca de óleo, freios, alinhamento. Escolha o serviço, o mecânico e o horário —
          em menos de 1 minuto, sem aplicativo e sem cadastro.
        </p>
        <a
          href="/agendar"
          class="mt-8 flex min-h-14 items-center justify-center rounded-2xl bg-pine px-6 text-lg font-bold text-white shadow-lg shadow-green-900/20 transition hover:bg-pine-dark"
        >
          Agendar meu horário →
        </a>

        <h2 class="mt-14 text-2xl font-bold tracking-tight">Serviços</h2>
        <div class="mt-4 grid gap-3 sm:grid-cols-2">
          {servicos.map((s) => (
            <a key={s.id} href="/agendar" class="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm transition hover:shadow-md">
              <p class="text-xs font-bold uppercase tracking-wide text-pine">{s.category}</p>
              <p class="mt-1 text-lg font-bold">{s.name}</p>
              <p class="mt-1 text-sm leading-relaxed text-stone-warm">{s.description}</p>
              <p class="mt-3 text-sm font-semibold">
                {formatBRL(s.price)} <span class="font-normal text-stone-warm">· {s.duration} min</span>
              </p>
            </a>
          ))}
          {servicos.length === 0 && <p class="text-stone-warm">Carregando serviços…</p>}
        </div>

        <h2 class="mt-14 text-2xl font-bold tracking-tight">Quem cuida do seu carro</h2>
        <div class="mt-4 flex flex-wrap gap-2">
          {mecanicos.map((m) => (
            <span key={m.id} class="rounded-full border border-stone-200 bg-white px-4 py-2 text-sm font-semibold">
              {m.name} <span class="font-normal text-stone-warm">· {m.title}</span>
            </span>
          ))}
        </div>

        <div class="mt-14 rounded-2xl bg-pine p-6 text-white">
          <p class="font-display text-2xl font-bold">Sem surpresa no preço.</p>
          <p class="mt-2 text-green-100">
            O valor é o do serviço escolhido, e a ordem de serviço nasce do seu agendamento —
            com placa, mecânico e horário confirmados.
          </p>
          <a href="/agendar" class="mt-4 inline-block rounded-xl bg-white px-5 py-3 font-bold text-pine-dark">
            Agendar agora
          </a>
        </div>
      </main>

      <footer class="border-t border-stone-200 py-6 text-center text-sm text-stone-warm">
        <p>facin.app — agendamento e gestão para oficinas mecânicas.</p>
        <p class="mt-1"><a href="/privacidade" class="underline underline-offset-4">Política de Privacidade</a></p>
      </footer>
    </div>
  );
}
