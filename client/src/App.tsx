import { useEffect, useRef, useState, type ReactNode } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, setFailureNoticeText } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

setFailureNoticeText(
  (_error, message) => `Algo deu errado: ${message}. Tente de novo.`,
);

type CatalogItem = ApiResponse<typeof api, "listCatalog">["items"][number];
type InstalledItem = ApiResponse<typeof api, "listInstalled">["items"][number];
type JobItem = ApiResponse<typeof api, "listJobs">["jobs"][number];
type CategoryRow = ApiResponse<typeof api, "listCategories">["categories"][number];
type CategoryRun = NonNullable<ApiResponse<typeof api, "getCategoryInstall">["run"]>;
type CategoryRunItem = CategoryRun["items"][number];

type CatalogFilter = "all" | "not_installed" | "installed" | "recommended" | "blocked" | "hidden";

// ---------------------------------------------------------------------------
// Rótulos e formatação
// ---------------------------------------------------------------------------

const CATEGORY_LABELS: Record<string, string> = {
  general: "Geral",
  design: "Design",
  data: "Dados",
  "ai-agents": "Agentes de IA",
  development: "Desenvolvimento",
  productivity: "Produtividade",
  security: "Segurança",
  business: "Negócios",
  "ai-research": "Pesquisa em IA",
  writing: "Escrita",
  scientific: "Científico",
  media: "Mídia",
  "web-dev": "Web Dev",
  testing: "Testes",
  mobile: "Mobile",
  marketing: "Marketing",
  devops: "DevOps",
  "dev-tools": "Ferramentas Dev",
  "business-marketing": "Negócios e Marketing",
  "creative-design": "Design Criativo",
  "enterprise-communication": "Comunicação Corporativa",
  "web-development": "Desenvolvimento Web",
  career: "Carreira",
  "document-processing": "Documentos",
  "workflow-automation": "Automação de Fluxo",
  "everyday-assistant": "Assistente do Dia a Dia",
  "unit-testing": "Testes Unitários",
  database: "Banco de Dados",
  railway: "Railway",
  utilities: "Utilidades",
  curviate: "Curviate",
  "e2e-testing": "Testes E2E",
  "bdd-testing": "Testes BDD",
  "ai-maestro": "AI Maestro",
  operations: "Operações",
  pocketbase: "PocketBase",
  sentry: "Sentry",
  doordash: "DoorDash",
  "web-data": "Dados Web",
  frontend: "Frontend",
  "mobile-testing": "Testes Mobile",
  video: "Vídeo",
  git: "Git",
  "granular-workflow-bundle": "Pacotes de Fluxo",
  framework: "Frameworks",
  "workflow-bundle": "Pacotes de Fluxo",
  analytics: "Analytics",
  muse: "Muse",
  "open-banking-io": "Open Banking",
  sports: "Esportes",
  backend: "Backend",
  "cloud-testing": "Testes em Nuvem",
  "engineering / code quality": "Engenharia e Qualidade",
  tech: "Tecnologia",
  "test-automation": "Automação de Testes",
  "visual-testing": "Testes Visuais",
  outras: "Outras (fora do Awesome)",
};

function categoryLabel(category: string): string {
  return (
    CATEGORY_LABELS[category] ??
    category
      .split("-")
      .map((w) => (w ? w[0]!.toUpperCase() + w.slice(1) : w))
      .join(" ")
  );
}

const nf = new Intl.NumberFormat("pt-BR");

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "agora há pouco";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  return `há ${d} d`;
}

// ---------------------------------------------------------------------------
// Ícones (SVG inline)
// ---------------------------------------------------------------------------

function Icon({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

const I = {
  search: "M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z",
  download: "M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5M4 20h16",
  trash: "M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m3 0l-.8 12.2A2 2 0 0 1 15.2 21H8.8a2 2 0 0 1-2-1.8L6 7",
  check: "M4 12.5l5 5L20 6.5",
  x: "M6 6l12 12M18 6L6 18",
  chevL: "M14.5 5.5L8 12l6.5 6.5",
  chevR: "M9.5 5.5L16 12l-6.5 6.5",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2",
  alert: "M12 3l10 17H2zM12 10v4m0 3.5v.5",
  star: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z",
  zap: "M13 2L4.5 13.5H11L9.5 22 19 10h-6.5z",
  hand: "M8 11V5.5a1.5 1.5 0 0 1 3 0V10m0-5.5v-1a1.5 1.5 0 0 1 3 0V10m0-4.5a1.5 1.5 0 0 1 3 0V12m0-3a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-7 7h-1.3a7 7 0 0 1-5.4-2.5L4 15.6a1.6 1.6 0 0 1 2.6-1.7L8 15.5",
  layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
  eyeOff:
    "M3 3l18 18M10.6 5.1A9.8 9.8 0 0 1 12 5c5 0 8.5 4.5 10 7-.5 1-1.4 2.3-2.7 3.5M6.6 6.9C4.9 8.3 3.6 10 2 12c1.5 2.5 5 7 10 7 1.5 0 2.9-.4 4.1-1M9.9 9.9a3 3 0 0 0 4.2 4.2",
  eye: "M2 12c1.5-2.5 5-7 10-7s8.5 4.5 10 7c-1.5 2.5-5 7-10 7S3.5 14.5 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  shield: "M12 3l7 2.8V11c0 4.6-3 7.7-7 9.2C8 18.7 5 15.6 5 11V5.8zM9.2 11.6l2 2 3.8-4.4",
};

// ---------------------------------------------------------------------------
// Selos
// ---------------------------------------------------------------------------

function Badge({
  tone,
  children,
}: {
  tone: "green" | "blue" | "amber" | "red" | "gray";
  children: ReactNode;
}) {
  const tones: Record<string, string> = {
    green: "bg-emerald-400/15 text-emerald-300 border-emerald-300/25",
    blue: "bg-sky-400/15 text-sky-300 border-sky-300/25",
    amber: "bg-amber-400/15 text-amber-300 border-amber-300/25",
    red: "bg-red-400/15 text-red-300 border-red-300/25",
    gray: "bg-white/8 text-[var(--dim)] border-white/12",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

function JobStatusBadge({ job }: { job: JobItem }) {
  if (job.kind === "install") {
    if (job.status === "queued")
      return <Badge tone="blue">Aguardando instalação</Badge>;
    if (job.status === "installing")
      return <Badge tone="blue">Instalando{job.step ? ` — ${job.step}` : ""}…</Badge>;
    if (job.status === "done") return <Badge tone="green">Instalada</Badge>;
    if (job.status === "blocked") return <Badge tone="red">Bloqueada</Badge>;
    return <Badge tone="red">Falhou</Badge>;
  }
  if (job.status === "queued") return <Badge tone="amber">Aguardando remoção</Badge>;
  if (job.status === "installing") return <Badge tone="amber">Removendo…</Badge>;
  if (job.status === "done") return <Badge tone="gray">Desinstalada</Badge>;
  if (job.status === "blocked") return <Badge tone="red">Bloqueada</Badge>;
  return <Badge tone="red">Falhou</Badge>;
}

// ---------------------------------------------------------------------------
// Autorizar e instalar — só para jobs bloqueados pela verificação de
// segurança do sistema (risco de execução). O clique chama a ação
// authorizeInstall, que grava a autorização no banco (skill, job,
// data/hora) e dispara a nova tentativa de verdade, com revisão de
// conteúdo no upstream. Depois de autorizada, o botão some e entra o
// registro "Autorizado em <data>", que vem do banco e sobrevive a
// recarregar a página. Bloqueios de catálogo nunca mostram este botão.
// ---------------------------------------------------------------------------

function AuthorizeInstallButton({
  skillName,
  onAuthorize,
  authorizing,
  full = false,
}: {
  skillName: string;
  onAuthorize: () => void;
  authorizing: boolean;
  full?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onAuthorize}
      disabled={authorizing}
      aria-label={`Autorizar e instalar ${skillName}`}
      className={`flex min-h-10 items-center justify-center gap-2 rounded-xl bg-amber-400 px-3.5 text-[13.5px] font-bold text-black transition hover:brightness-110 disabled:opacity-50 ${
        full ? "w-full" : ""
      }`}
    >
      <Icon d={I.shield} size={15} />
      {authorizing ? "Autorizando…" : "Autorizar e instalar"}
    </button>
  );
}

function AuthorizedNote({ authorizedAt }: { authorizedAt: string }) {
  return (
    <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-amber-300">
      <Icon d={I.shield} size={14} />
      Autorizado em {formatDateTime(authorizedAt)} por você
    </p>
  );
}

// ---------------------------------------------------------------------------
// Barra de progresso no topo — visível enquanto há instalação/desinstalação
// em andamento. Fina na borda superior da tela e, logo abaixo do cabeçalho,
// uma faixa com cada trabalho e sua etapa. A porcentagem é REAL: vem das
// etapas reportadas pela tarefa que instala (baixando, copiando,
// conferindo, instalada 100%). Enquanto o trabalho ainda não começou, o
// status é "aguardando instalação" SEM porcentagem nenhuma — nada de
// número fixo ou estimado.
// ---------------------------------------------------------------------------

function jobStepLabel(job: JobItem): string {
  if (job.step) return `${job.step}…`;
  if (job.kind === "install") {
    return job.status === "installing" ? "Instalando…" : "Aguardando instalação…";
  }
  return job.status === "installing" ? "Removendo a pasta…" : "Aguardando remoção…";
}

function InstallProgressBar() {
  const jobs = useQuery({
    queryKey: ["jobs"],
    queryFn: () => api.listJobs({ limit: 30 }),
    refetchInterval: (query) => {
      const active = (query.state.data?.jobs ?? []).some(
        (j) => j.status === "queued" || j.status === "installing",
      );
      return active ? 4000 : 20000;
    },
  });
  const active = (jobs.data?.jobs ?? []).filter(
    (j) => j.status === "queued" || j.status === "installing",
  );
  if (active.length === 0) return null;
  // Progresso geral só com os trabalhos que já têm porcentagem real.
  const withProgress = active.filter((j) => j.progress != null);
  const overall =
    withProgress.length > 0
      ? Math.round(
          withProgress.reduce((sum, j) => sum + (j.progress ?? 0), 0) /
            withProgress.length,
        )
      : null;

  return (
    <>
      {/* Linha fina fixa na borda superior da tela */}
      <div
        className="progress-track fixed inset-x-0 top-0 z-[60] h-[5px]"
        role="progressbar"
        aria-label="Progresso das instalações em andamento"
        aria-valuemin={0}
        aria-valuemax={100}
        {...(overall != null ? { "aria-valuenow": overall } : {})}
      >
        {overall != null ? (
          <div
            className="progress-fill h-full bg-[var(--accent)]"
            style={{ width: `${overall}%` }}
          />
        ) : (
          <div className="progress-indeterminate h-full bg-[var(--accent)]" />
        )}
      </div>

      {/* Faixa detalhada logo abaixo do cabeçalho */}
      <div className="mx-auto w-full max-w-[1440px] px-3 pt-3 sm:px-5" role="status">
        <div className="glass rounded-2xl px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="text-sky-300">
              <Icon d={I.download} size={16} />
            </span>
            <p className="flex-1 text-[13.5px] font-semibold">
              {active.length === 1
                ? active[0]!.kind === "install"
                  ? active[0]!.status === "installing"
                    ? "Instalando skill…"
                    : "Aguardando instalação…"
                  : active[0]!.status === "installing"
                    ? "Desinstalando skill…"
                    : "Aguardando remoção…"
                : `${active.length} instalações em andamento…`}
            </p>
            {overall != null && (
              <span className="mono text-[13px] font-bold text-sky-300">{overall}%</span>
            )}
          </div>
          <div
            className="progress-track mt-2.5 h-2 rounded-full"
            role="progressbar"
            aria-label="Progresso geral"
            aria-valuemin={0}
            aria-valuemax={100}
            {...(overall != null ? { "aria-valuenow": overall } : {})}
          >
            {overall != null ? (
              <div
                className="progress-fill h-full rounded-full bg-[var(--accent)]"
                style={{ width: `${overall}%` }}
              />
            ) : (
              <div className="progress-indeterminate h-full rounded-full bg-[var(--accent)]" />
            )}
          </div>
          <ul className="mt-3 space-y-2.5">
            {active.map((j) => (
              <li key={j.id}>
                <div className="flex items-baseline gap-2 text-[12.5px]">
                  <span className="mono min-w-0 flex-1 truncate font-semibold">
                    {j.skillName}
                  </span>
                  {j.authorizedAt && (
                    <span className="shrink-0 font-semibold text-amber-300">
                      autorizada por você
                    </span>
                  )}
                  <span className="shrink-0 text-[var(--dim)]">{jobStepLabel(j)}</span>
                  {j.progress != null && (
                    <span className="mono shrink-0 font-bold text-sky-300">{j.progress}%</span>
                  )}
                </div>
                <div
                  className="progress-track mt-1 h-1.5 rounded-full"
                  role="progressbar"
                  aria-label={`Progresso de ${j.skillName}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  {...(j.progress != null ? { "aria-valuenow": j.progress } : {})}
                >
                  {j.progress != null ? (
                    <div
                      className="progress-fill h-full rounded-full bg-sky-400"
                      style={{ width: `${j.progress}%` }}
                    />
                  ) : (
                    <div className="progress-indeterminate h-full rounded-full bg-sky-400" />
                  )}
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-2.5 text-[12px] leading-relaxed text-[var(--dim)]">
            A instalação começou no seu clique e vai até o fim sozinha, sem pedir aprovação:
            baixando, copiando e conferindo os arquivos. Pode continuar navegando — a barra
            acompanha cada etapa até concluir.
          </p>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Tradução em segundo plano (correção de desempenho de 2026-12-07)
//
// As listas respondem na hora só com o que já está salvo no banco. Os itens
// que ainda não têm o trecho em português chegam com `translated: false`;
// este hook pede a tradução deles pela ação translateDescriptions SEM
// bloquear a tela e, quando ela termina, invalida a lista — os cards
// trocam para o português sozinhos e a tradução fica salva para sempre.
// Cada id é pedido no máximo uma vez por montagem do componente: se a
// tradução falhar, o card fica no inglês (o fallback que já existia) até a
// próxima abertura do app, sem loop de tentativas.
// ---------------------------------------------------------------------------

function useWarmTranslations(
  items: { id: number; translated: boolean }[],
  kind: "catalog" | "installed",
) {
  const queryClient = useQueryClient();
  const requestedRef = useRef<Set<number>>(new Set());
  const warm = useMutation({
    mutationFn: async (ids: number[]) =>
      await api.translateDescriptions(
        kind === "catalog" ? { catalogIds: ids } : { installedIds: ids },
      ),
    onSuccess: (res) => {
      if (res.translated > 0) {
        void queryClient.invalidateQueries({ queryKey: [kind] });
      }
    },
  });
  const mutateRef = useRef(warm.mutate);
  mutateRef.current = warm.mutate;

  useEffect(() => {
    const missing = items
      .filter((i) => !i.translated && !requestedRef.current.has(i.id))
      .map((i) => i.id)
      .slice(0, 48);
    if (missing.length === 0) return;
    for (const id of missing) requestedRef.current.add(id);
    mutateRef.current(missing);
  }, [items]);
}

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------

export function App() {
  const [tab, setTab] = useState<"install" | "uninstall">("install");
  const overview = useQuery({
    queryKey: ["overview"],
    queryFn: () => api.getOverview({}),
    // Cache curto: reabrir o app mostra os totais na hora, sem esperar a rede.
    staleTime: 60_000,
    // Polling só enquanto há instalação/desinstalação em andamento (os
    // totais mudam a cada etapa). Com a página parada, nada de refetch a
    // cada 20s re-renderizando o app inteiro — mutações e o retorno das
    // tarefas já invalidam esta consulta (otimização medida em 2026-12-07:
    // as consultas do app somavam ~13 chamadas/min ociosas).
    refetchInterval: (query) =>
      (query.state.data?.activeJobs ?? 0) > 0 ? 5000 : false,
  });

  return (
    <div className="min-h-screen">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />

      {/* Barra superior estilo Finder */}
      <header className="sticky top-0 z-30 pt-safe">
        <div className="glass-strong mx-3 mt-3 rounded-2xl px-4 py-3 sm:mx-5">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <div className="flex items-center gap-2.5">
              <span className="flex gap-1.5" aria-hidden="true">
                <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
                <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
                <span className="h-3 w-3 rounded-full bg-[#28c840]" />
              </span>
              <span className="text-[15px] font-bold tracking-tight">
                Ghost Toolbox
              </span>
              <span className="hidden text-[13px] text-[var(--dim)] sm:inline">
                Awesome Muse Skills
              </span>
            </div>
            {overview.data && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-[var(--dim)]">
                <span>
                  <strong className="text-[var(--text)]">{nf.format(overview.data.catalogTotal)}</strong>{" "}
                  no catálogo
                </span>
                <span>
                  <strong className="text-emerald-300">{nf.format(overview.data.installedTotal)}</strong>{" "}
                  instaladas
                </span>
                <span>
                  <strong className="text-sky-300">{nf.format(overview.data.autoCount)}</strong>{" "}
                  automáticas
                </span>
                {overview.data.activeJobs > 0 && (
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <Icon d={I.clock} size={13} />
                    {overview.data.activeJobs} instalando
                  </span>
                )}
              </div>
            )}
            <nav className="ml-auto flex rounded-xl bg-white/6 p-1" aria-label="Páginas do app">
              <button
                type="button"
                onClick={() => setTab("install")}
                aria-pressed={tab === "install"}
                className={`flex min-h-9 items-center gap-2 rounded-lg px-3.5 text-[13.5px] font-semibold transition ${
                  tab === "install"
                    ? "bg-[var(--accent)] text-white shadow"
                    : "text-[var(--dim)] hover:text-[var(--text)]"
                }`}
              >
                <Icon d={I.download} size={15} />
                Instalar
              </button>
              <button
                type="button"
                onClick={() => setTab("uninstall")}
                aria-pressed={tab === "uninstall"}
                className={`flex min-h-9 items-center gap-2 rounded-lg px-3.5 text-[13.5px] font-semibold transition ${
                  tab === "uninstall"
                    ? "bg-[var(--accent)] text-white shadow"
                    : "text-[var(--dim)] hover:text-[var(--text)]"
                }`}
              >
                <Icon d={I.layers} size={15} />
                Instaladas
                {overview.data && (
                  <span className="rounded-full bg-white/15 px-1.5 text-[11px]">
                    {overview.data.installedTotal}
                  </span>
                )}
              </button>
            </nav>
          </div>
        </div>
      </header>

      <InstallProgressBar />

      <main className="mx-auto w-full max-w-[1440px] px-3 pb-28 pt-4 sm:px-5">
        {tab === "install" ? (
          <CatalogPage onGoInstalled={() => setTab("uninstall")} />
        ) : (
          <InstalledPage />
        )}
      </main>

      {overview.data && (
        <footer className="mx-auto w-full max-w-[1440px] px-5 pb-8 text-center text-[12px] text-[var(--dim)]">
          Catálogo: {overview.data.sourceRepo} · commit {overview.data.sourceCommit.slice(0, 7)} ·
          snapshot de 06/12/2026 · {overview.data.systemTotal} skills de sistema do Muse não
          aparecem para desinstalar.
        </footer>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Instalação por categoria — painel da fila
//
// Mostra a run mais recente de "Instalar todas desta categoria": barra
// geral com o progresso REAL (itens fechados / total da fila), o estado
// por skill (instalando agora, instaladas, bloqueadas, falhas e puladas,
// sempre com o motivo), o botão de cancelar enquanto roda e, no fim, o
// resumo completo. A fila vive no banco — recarregar a página não perde
// nada; este painel só lê o estado pela ação getCategoryInstall.
// ---------------------------------------------------------------------------

function categoryItemLabel(item: CategoryRunItem): { text: string; tone: "green" | "blue" | "amber" | "red" | "gray" } {
  switch (item.status) {
    case "active":
      return { text: "Instalando…", tone: "blue" };
    case "done":
      return { text: "Instalada", tone: "green" };
    case "blocked_security":
      return { text: "Bloqueada — aguardando autorização", tone: "amber" };
    case "blocked_catalog":
      return { text: "Bloqueada no catálogo — pulada", tone: "red" };
    case "failed":
      return { text: "Falhou", tone: "red" };
    case "skipped_installed":
      return { text: "Já instalada — pulada", tone: "gray" };
    case "skipped_hidden":
      return { text: "Oculta — pulada", tone: "gray" };
    case "cancelled":
      return { text: "Cancelada", tone: "gray" };
    default:
      return { text: "Na fila", tone: "gray" };
  }
}

function CategoryRunPanel({
  run,
  onCancel,
  cancelling,
  onAuthorize,
  authorizing,
  onDismiss,
}: {
  run: CategoryRun;
  onCancel: () => void;
  cancelling: boolean;
  onAuthorize: (jobId: number, name: string) => void;
  authorizing: boolean;
  onDismiss: () => void;
}) {
  const c = run.counts;
  const processed = run.total - c.pending - c.active;
  const pct = run.total > 0 ? Math.round((processed / run.total) * 100) : 100;
  const running = run.status === "running";
  const skipped = c.skippedInstalled + c.skippedHidden;
  const problems = run.items.filter(
    (i) => i.status === "failed" || i.status === "blocked_catalog" || i.status === "blocked_security",
  );
  const recent = [...run.items].slice(-10).reverse();

  return (
    <div className="glass mt-3 rounded-2xl px-4 py-3.5" role="status">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="text-sky-300">
          <Icon d={I.download} size={16} />
        </span>
        <p className="flex-1 text-[14px] font-bold">
          {running
            ? `Instalando a categoria ${categoryLabel(run.category)}…`
            : run.status === "cancelled"
              ? `Instalação da categoria ${categoryLabel(run.category)} cancelada`
              : `Resumo — categoria ${categoryLabel(run.category)}`}
        </p>
        {running ? (
          <button
            type="button"
            disabled={cancelling}
            onClick={onCancel}
            aria-label={`Cancelar a instalação da categoria ${categoryLabel(run.category)}`}
            className="flex min-h-9 items-center gap-1.5 rounded-lg bg-red-500/15 px-3 text-[12.5px] font-bold text-red-300 transition hover:bg-red-500/25 disabled:opacity-50"
          >
            <Icon d={I.x} size={14} />
            {cancelling ? "Cancelando…" : "Cancelar"}
          </button>
        ) : (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Fechar o resumo da instalação da categoria"
            className="flex min-h-9 items-center gap-1.5 rounded-lg bg-white/7 px-3 text-[12.5px] font-semibold text-[var(--dim)] transition hover:text-[var(--text)]"
          >
            <Icon d={I.x} size={14} />
            Fechar resumo
          </button>
        )}
      </div>

      <div
        className="progress-track mt-3 h-2 rounded-full"
        role="progressbar"
        aria-label={`Progresso da instalação da categoria ${categoryLabel(run.category)}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div
          className="progress-fill h-full rounded-full bg-[var(--accent)]"
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="mt-2 text-[12.5px] text-[var(--dim)]">
        {processed} de {run.total} skills concluídas ({pct}%)
        {c.active > 0 && <> · {c.active} instalando agora</>}
        {c.pending > 0 && <> · {c.pending} na fila</>}
      </p>

      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <Badge tone="green">{c.done} instalada(s)</Badge>
        {c.blockedSecurity > 0 && (
          <Badge tone="amber">{c.blockedSecurity} bloqueada(s) aguardando autorização</Badge>
        )}
        {c.blockedCatalog > 0 && <Badge tone="red">{c.blockedCatalog} bloqueada(s) no catálogo</Badge>}
        {c.failed > 0 && <Badge tone="red">{c.failed} falha(s)</Badge>}
        {skipped > 0 && <Badge tone="gray">{skipped} pulada(s)</Badge>}
        {c.cancelled > 0 && <Badge tone="gray">{c.cancelled} cancelada(s)</Badge>}
      </div>

      {running && recent.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {recent.map((item) => {
            const label = categoryItemLabel(item);
            return (
              <li key={item.id} className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px]">
                <span className="mono min-w-0 flex-1 truncate font-semibold">{item.skillName}</span>
                <Badge tone={label.tone}>{label.text}</Badge>
              </li>
            );
          })}
        </ul>
      )}

      {!running && (
        <p className="mt-3 text-[13px] leading-relaxed text-[var(--text)]/85">
          Resultado: <strong>{c.done} instalada(s)</strong>
          {c.blockedSecurity > 0 && (
            <>
              , <strong>{c.blockedSecurity} bloqueada(s) na verificação de segurança</strong>{" "}
              aguardando a sua autorização (botão “Autorizar e instalar” no card de cada uma ou
              na lista abaixo)
            </>
          )}
          {c.failed > 0 && <>, <strong>{c.failed} falha(s)</strong></>}
          {c.blockedCatalog > 0 && <>, {c.blockedCatalog} pulada(s) por bloqueio do catálogo</>}
          {skipped > 0 && <>, {skipped} pulada(s) (já instaladas ou ocultas)</>}
          {c.cancelled > 0 && <>, {c.cancelled} cancelada(s) antes de começar</>}.
        </p>
      )}

      {problems.length > 0 && (
        <ul className="mt-2.5 max-h-56 space-y-2 overflow-y-auto pr-1">
          {problems.map((item) => {
            const label = categoryItemLabel(item);
            return (
              <li key={item.id} className="rounded-lg bg-white/5 px-3 py-2">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px]">
                  <span className="mono font-semibold">{item.skillName}</span>
                  <Badge tone={label.tone}>{label.text}</Badge>
                  {item.jobAuthorizedAt && (
                    <span className="font-semibold text-amber-300">
                      Autorizada em {formatDateTime(item.jobAuthorizedAt)}
                    </span>
                  )}
                </div>
                {item.note && (
                  <p className="mt-1 text-[12px] leading-relaxed text-[var(--dim)]">{item.note}</p>
                )}
                {item.canAuthorize && item.jobId != null && (
                  <div className="mt-2">
                    <AuthorizeInstallButton
                      skillName={item.skillName}
                      authorizing={authorizing}
                      onAuthorize={() => onAuthorize(item.jobId!, item.skillName)}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {running && (
        <p className="mt-2.5 text-[12px] leading-relaxed text-[var(--dim)]">
          A fila anda sozinha, uma skill por vez, em lotes — pode navegar ou fechar e voltar:
          o andamento fica salvo. Cancelar para a fila; o lote já em andamento termina e o
          resultado dele continua valendo.
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Página 1 — Instalar (catálogo)
// ---------------------------------------------------------------------------

const FILTERS: { key: CatalogFilter; label: string }[] = [
  { key: "all", label: "Todas" },
  { key: "not_installed", label: "Não instaladas" },
  { key: "installed", label: "Já instaladas" },
  { key: "recommended", label: "Recomendadas" },
  { key: "blocked", label: "Bloqueadas" },
  { key: "hidden", label: "Ocultas" },
];

function CatalogPage({ onGoInstalled }: { onGoInstalled: () => void }) {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [filter, setFilter] = useState<CatalogFilter>("all");
  const [sort, setSort] = useState<"name" | "category">("name");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Map<number, CatalogItem>>(new Map());
  const [detailId, setDetailId] = useState<number | null>(null);
  const [confirmCategory, setConfirmCategory] = useState<{
    category: string;
    installable: number;
  } | null>(null);
  const [dismissedRunId, setDismissedRunId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);

  const showNotice = (text: string) => {
    setNotice(text);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 8000);
  };

  const categories = useQuery({
    queryKey: ["categories"],
    queryFn: () => api.listCategories({}),
    // As 56 categorias quase nunca mudam: cache longo para os contadores
    // da sidebar nunca segurarem a abertura do app.
    staleTime: 300_000,
  });

  // Trabalhos primeiro: é o estado deles que liga/desliga o polling do
  // catálogo. Sem intervalo próprio aqui — quem mantém esta consulta
  // atualizada é a barra de progresso no topo (mesma chave ["jobs"], com
  // polling de 4s em andamento e 20s parado) e as invalidações das
  // mutações; um segundo timer só duplicava as chamadas.
  const jobs = useQuery({
    queryKey: ["jobs"],
    queryFn: () => api.listJobs({ limit: 30 }),
    refetchInterval: false,
  });
  // Fila de instalação por categoria: vive no banco, então esta consulta é
  // o que reconstrói o painel depois de recarregar a página. Polling de 4s
  // só enquanto a run está rodando.
  const categoryRunQuery = useQuery({
    queryKey: ["category-install"],
    queryFn: () => api.getCategoryInstall({}),
    refetchInterval: (query) =>
      query.state.data?.run?.status === "running" ? 4000 : false,
  });
  const categoryRun = categoryRunQuery.data?.run ?? null;
  const categoryRunActive = categoryRun?.status === "running";
  const hasActiveJobs =
    categoryRunActive ||
    (jobs.data?.jobs ?? []).some(
      (j) => j.status === "queued" || j.status === "installing",
    );

  const catalog = useQuery({
    queryKey: ["catalog", { search, category, filter, sort, page }],
    queryFn: () => api.listCatalog({ search, category, filter, sort, page }),
    // Mostra a página anterior enquanto a próxima carrega (sem grade
    // piscando para o esqueleto a cada troca de página/filtro).
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    // Polling só enquanto há instalação em andamento (é quando o selo e o
    // progresso dos cards mudam). Parado, a grade não se refaz a cada 20s.
    refetchInterval: hasActiveJobs ? 5000 : false,
  });
  // Tradução dos trechos em segundo plano: a grade nunca espera por ela.
  useWarmTranslations(catalog.data?.items ?? [], "catalog");

  const installMutation = useMutation({
    mutationFn: async (ids: number[]) => await api.requestInstall({ catalogIds: ids }),
    onSuccess: (res) => {
      const parts: string[] = [];
      if (res.queued.length) {
        parts.push(
          res.taskStarted
            ? `Instalação de ${res.queued.length} skill(s) começou agora — acompanhe cada etapa na barra de progresso no topo, até chegar em 100%.`
            : `Não foi possível iniciar a instalação de ${res.queued.length} skill(s) agora — veja o motivo na lista de trabalhos e tente de novo.`,
        );
      }
      for (const s of res.skipped) parts.push(`${s.name}: ${s.reason}.`);
      showNotice(parts.join(" ") || "Nada para instalar.");
      setSelected(new Map());
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
    onError: (err) => showNotice(`Não foi possível pedir a instalação: ${err.message}`),
  });

  const authorizeMutation = useMutation({
    mutationFn: async (args: { jobId: number; name: string }) =>
      await api.authorizeInstall({ jobId: args.jobId }),
    onSuccess: (res) => {
      showNotice(
        res.taskStarted
          ? `Autorização de ${res.skillName} registrada em ${formatDateTime(res.authorizedAt)}. A nova tentativa começou agora, com revisão do conteúdo no upstream — acompanhe cada etapa na barra de progresso no topo. Se o conteúdo for inseguro de verdade, ela volta a ficar bloqueada, com o motivo.`
          : `Autorização de ${res.skillName} registrada em ${formatDateTime(res.authorizedAt)}, mas a nova tentativa não começou agora — toque em Instalar para tentar de novo.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["skill-detail"] });
    },
    onError: (err) => showNotice(`Não foi possível autorizar: ${err.message}`),
  });

  const startCategoryMutation = useMutation({
    mutationFn: async (cat: string) => await api.startCategoryInstall({ category: cat }),
    onSuccess: (res) => {
      setConfirmCategory(null);
      setDismissedRunId(null);
      showNotice(
        `Instalação da categoria ${categoryLabel(res.run.category)} começou agora: ${res.run.counts.pending + res.run.counts.active} skill(s) na fila, uma por vez — acompanhe o progresso e o estado de cada skill no painel da categoria. Já instaladas, ocultas e bloqueadas do catálogo foram puladas e aparecem no resumo.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["category-install"] });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (err) => {
      setConfirmCategory(null);
      showNotice(`Não foi possível começar a instalação da categoria: ${err.message}`);
    },
  });

  const cancelCategoryMutation = useMutation({
    mutationFn: async (runId: number) => await api.cancelCategoryInstall({ runId }),
    onSuccess: (res) => {
      showNotice(
        `Instalação da categoria ${categoryLabel(res.run.category)} cancelada. O que já foi instalado continua instalado; o resumo final está no painel da categoria.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["category-install"] });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (err) => showNotice(`Não foi possível cancelar: ${err.message}`),
  });

  // Quando a fila da categoria fecha um item, os selos do catálogo mudam:
  // enquanto ela roda, o polling do catálogo (hasActiveJobs) cobre isso;
  // ao terminar, uma invalidação final garante a grade atualizada.
  const runStatusRef = useRef<string | null>(null);
  useEffect(() => {
    const status = categoryRun?.status ?? null;
    if (runStatusRef.current === "running" && status !== "running" && status != null) {
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["categories"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
    }
    runStatusRef.current = status;
  }, [categoryRun?.status, queryClient]);

  const hiddenMutation = useMutation({
    mutationFn: async (args: { id: number; hidden: boolean; name: string }) =>
      await api.setSkillHidden({ id: args.id, hidden: args.hidden }),
    onSuccess: (_res, args) => {
      showNotice(
        args.hidden
          ? `${args.name} foi ocultada e saiu da lista. Ela continua instalada, se já estava — para desfazer, use o filtro “Ocultas”.`
          : `${args.name} voltou para a lista de instalar.`,
      );
      setSelected((prev) => {
        const next = new Map(prev);
        next.delete(args.id);
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["categories"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["skill-detail"] });
    },
    onError: (err) => showNotice(`Não foi possível atualizar a visibilidade: ${err.message}`),
  });

  const toggleSelect = (item: CatalogItem) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.set(item.id, item);
      return next;
    });
  };

  const activeJobs = (jobs.data?.jobs ?? []).filter(
    (j) => j.status === "queued" || j.status === "installing",
  );
  const recentJobs = (jobs.data?.jobs ?? []).slice(0, 8);

  const sidebarBtn = (active: boolean) =>
    `flex w-full items-center gap-2 rounded-lg px-2.5 py-[7px] text-left text-[13px] transition ${
      active ? "bg-[var(--accent)] font-semibold text-white" : "text-[var(--text)]/85 hover:bg-white/8"
    }`;

  return (
    <div className="flex gap-4">
      {/* Sidebar estilo Finder (desktop) */}
      <aside className="glass sticky top-28 hidden max-h-[calc(100vh-9rem)] w-64 shrink-0 self-start overflow-y-auto rounded-2xl p-2.5 lg:block">
        <p className="px-2 pb-1.5 pt-1 text-[11px] font-bold uppercase tracking-wider text-[var(--dim)]">
          Mostrar
        </p>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            className={sidebarBtn(filter === f.key && !category)}
            onClick={() => {
              setFilter(f.key);
              setCategory("");
              setPage(1);
            }}
          >
            <Icon d={f.key === "recommended" ? I.star : f.key === "blocked" ? I.alert : f.key === "hidden" ? I.eyeOff : I.grid} size={14} />
            {f.label}
          </button>
        ))}
        <p className="px-2 pb-1.5 pt-4 text-[11px] font-bold uppercase tracking-wider text-[var(--dim)]">
          Categorias
        </p>
        <button
          type="button"
          className={sidebarBtn(!category)}
          onClick={() => {
            setCategory("");
            setPage(1);
          }}
        >
          <Icon d={I.folder} size={14} />
          <span className="flex-1">Todas as categorias</span>
        </button>
        {categories.isPending ? (
          <div aria-hidden="true" className="space-y-1 px-1 pt-1">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-[30px] animate-pulse rounded-lg bg-white/5" />
            ))}
            <p className="px-1.5 pt-1.5 text-[11.5px] text-[var(--dim)]">
              Carregando as categorias…
            </p>
          </div>
        ) : (
          (categories.data?.categories ?? []).map((c: CategoryRow) => {
            const isActive = category === c.category;
            const installDisabled =
              categoryRunActive || c.installable === 0 || startCategoryMutation.isPending;
            return (
              <div
                key={c.category}
                className={`flex items-center gap-0.5 rounded-lg pr-1 ${
                  isActive ? "bg-[var(--accent)]" : "hover:bg-white/8"
                }`}
              >
                <button
                  type="button"
                  title={categoryLabel(c.category)}
                  className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-[7px] text-left text-[13px] transition ${
                    isActive ? "font-semibold text-white" : "text-[var(--text)]/85"
                  }`}
                  onClick={() => {
                    setCategory(c.category);
                    setPage(1);
                  }}
                >
                  <Icon d={I.folder} size={14} />
                  <span className="flex-1 truncate">{categoryLabel(c.category)}</span>
                  <span className={`text-[11.5px] ${isActive ? "text-white/85" : "text-[var(--dim)]"}`}>
                    {nf.format(c.total)}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={installDisabled}
                  onClick={() =>
                    setConfirmCategory({ category: c.category, installable: c.installable })
                  }
                  aria-label={
                    categoryRunActive
                      ? `Instalar todas as skills da categoria ${categoryLabel(c.category)} — indisponível enquanto outra categoria está instalando`
                      : c.installable === 0
                        ? `Instalar todas as skills da categoria ${categoryLabel(c.category)} — nenhuma pendente`
                        : `Instalar todas as ${c.installable} skills pendentes da categoria ${categoryLabel(c.category)}`
                  }
                  title={
                    categoryRunActive
                      ? "Outra categoria está instalando agora"
                      : c.installable === 0
                        ? "Nada pendente nesta categoria"
                        : `Instalar todas desta categoria (${c.installable} pendentes)`
                  }
                  className={`flex min-h-8 min-w-8 shrink-0 items-center justify-center rounded-lg transition disabled:opacity-35 ${
                    isActive
                      ? "text-white hover:bg-white/20"
                      : "text-[var(--dim)] hover:bg-white/10 hover:text-[var(--text)]"
                  }`}
                >
                  <Icon d={I.download} size={14} />
                </button>
              </div>
            );
          })
        )}
      </aside>

      {/* Coluna principal */}
      <section className="min-w-0 flex-1">
        {/* Busca + controles */}
        <div className="glass rounded-2xl p-3 sm:p-4">
          <div className="flex flex-col gap-3">
            <label className="relative block">
              <span className="sr-only">Buscar skills por nome ou descrição</span>
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--dim)]">
                <Icon d={I.search} size={18} />
              </span>
              <input
                type="search"
                {...FIELDS.listCatalog.search}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar nas 3.461 skills — nome ou palavra da descrição…"
                className="min-h-11 w-full rounded-xl border border-white/12 bg-black/25 py-2.5 pl-11 pr-4 text-[15px] text-[var(--text)] placeholder:text-[var(--dim)] focus:border-[var(--accent)] focus:outline-none"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-[13px] text-[var(--dim)] lg:hidden">
                Categoria
                <select
                  aria-label="Filtrar por categoria"
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    setPage(1);
                  }}
                  className="min-h-9 rounded-lg border border-white/12 bg-black/30 px-2 text-[13px] text-[var(--text)]"
                >
                  <option value="">Todas</option>
                  {(categories.data?.categories ?? []).map((c: CategoryRow) => (
                    <option key={c.category} value={c.category}>
                      {categoryLabel(c.category)} ({c.total})
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por estado">
                {FILTERS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    aria-pressed={filter === f.key}
                    onClick={() => {
                      setFilter(f.key);
                      setPage(1);
                    }}
                    className={`min-h-9 rounded-full px-3 text-[12.5px] font-semibold transition ${
                      filter === f.key
                        ? "bg-[var(--accent)] text-white"
                        : "bg-white/7 text-[var(--dim)] hover:text-[var(--text)]"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <label className="ml-auto flex items-center gap-2 text-[13px] text-[var(--dim)]">
                Ordenar
                <select
                  aria-label="Ordenar catálogo"
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value as "name" | "category");
                    setPage(1);
                  }}
                  className="min-h-9 rounded-lg border border-white/12 bg-black/30 px-2 text-[13px] text-[var(--text)]"
                >
                  <option value="name">Por nome</option>
                  <option value="category">Por categoria</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            className="glass mt-3 flex items-start gap-2.5 rounded-2xl border-sky-300/30 px-4 py-3 text-[13.5px] text-sky-100"
          >
            <span className="mt-0.5 text-sky-300">
              <Icon d={I.check} size={16} />
            </span>
            <p className="flex-1">{notice}</p>
            <button
              type="button"
              aria-label="Fechar aviso"
              onClick={() => setNotice(null)}
              className="text-[var(--dim)] hover:text-[var(--text)]"
            >
              <Icon d={I.x} size={16} />
            </button>
          </div>
        )}

        {/* Painel da instalação por categoria (fila persistida no banco) */}
        {categoryRun && categoryRun.id !== dismissedRunId && (
          <CategoryRunPanel
            run={categoryRun}
            cancelling={cancelCategoryMutation.isPending}
            onCancel={() => cancelCategoryMutation.mutate(categoryRun.id)}
            authorizing={authorizeMutation.isPending}
            onAuthorize={(jobId, name) => authorizeMutation.mutate({ jobId, name })}
            onDismiss={() => setDismissedRunId(categoryRun.id)}
          />
        )}

        {/* Trabalhos de instalação e desinstalação */}
        {recentJobs.length > 0 && (
          <details className="glass mt-3 rounded-2xl px-4 py-3" open={activeJobs.length > 0}>
            <summary className="cursor-pointer text-[13.5px] font-semibold">
              Instalações e desinstalações
              {activeJobs.length > 0 && (
                <span className="ml-2 text-amber-300">{activeJobs.length} em andamento</span>
              )}
            </summary>
            <ul className="mt-2.5 space-y-2">
              {recentJobs.map((j: JobItem) => (
                <li key={j.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                  <span className="mono font-semibold">{j.skillName}</span>
                  <JobStatusBadge job={j} />
                  {(j.status === "queued" || j.status === "installing") && j.progress != null && (
                    <span className="mono text-[12px] font-bold text-sky-300">{j.progress}%</span>
                  )}
                  <span className="text-[var(--dim)]">{timeAgo(j.updatedAt)}</span>
                  {(j.status === "queued" || j.status === "installing") && (
                    <span
                      className="progress-track h-1.5 w-full rounded-full"
                      role="progressbar"
                      aria-label={`Progresso de ${j.skillName}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      {...(j.progress != null ? { "aria-valuenow": j.progress } : {})}
                    >
                      {j.progress != null ? (
                        <span
                          className="progress-fill block h-full rounded-full bg-sky-400"
                          style={{ width: `${j.progress}%` }}
                        />
                      ) : (
                        <span className="progress-indeterminate block h-full rounded-full bg-sky-400" />
                      )}
                    </span>
                  )}
                  {j.note && <span className="w-full text-[12.5px] text-[var(--dim)]">{j.note}</span>}
                  {j.authorizedAt && (
                    <span className="w-full">
                      <AuthorizedNote authorizedAt={j.authorizedAt} />
                    </span>
                  )}
                  {j.canAuthorize && (
                    <span className="w-full pt-0.5">
                      <AuthorizeInstallButton
                        skillName={j.skillName}
                        authorizing={authorizeMutation.isPending}
                        onAuthorize={() =>
                          authorizeMutation.mutate({ jobId: j.id, name: j.skillName })
                        }
                      />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}

        {/* Contagem + grade */}
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 px-1">
          <p className="flex-1 text-[13.5px] text-[var(--dim)]" role="status">
            {catalog.data
              ? `${nf.format(catalog.data.total)} skills · página ${catalog.data.page} de ${nf.format(catalog.data.totalPages)}`
              : "Carregando o catálogo…"}
          </p>
          {category &&
            (() => {
              const installable =
                (categories.data?.categories ?? []).find((c) => c.category === category)
                  ?.installable ?? 0;
              return (
                <button
                  type="button"
                  disabled={
                    categoryRunActive || installable === 0 || startCategoryMutation.isPending
                  }
                  onClick={() => setConfirmCategory({ category, installable })}
                  aria-label={`Instalar todas as skills pendentes da categoria ${categoryLabel(category)}`}
                  className="flex min-h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-3.5 text-[13px] font-bold text-white transition hover:brightness-110 disabled:opacity-40"
                >
                  <Icon d={I.download} size={15} />
                  {categoryRunActive
                    ? "Outra categoria instalando…"
                    : installable === 0
                      ? "Categoria sem pendências"
                      : `Instalar todas desta categoria (${nf.format(installable)})`}
                </button>
              );
            })()}
          {selected.size > 0 && (
            <button
              type="button"
              onClick={() => setSelected(new Map())}
              className="text-[13px] font-semibold text-[var(--accent)]"
            >
              Limpar seleção ({selected.size})
            </button>
          )}
        </div>

        {catalog.isPending ? (
          <div className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 9 }).map((_, i) => (
              <div key={i} className="glass h-40 animate-pulse rounded-2xl" aria-hidden="true" />
            ))}
          </div>
        ) : catalog.isError ? (
          <div className="glass mt-3 rounded-2xl p-6 text-center">
            <p className="text-[14px]">Não foi possível carregar o catálogo agora.</p>
            <button
              type="button"
              onClick={() => void catalog.refetch()}
              className="mt-3 min-h-10 rounded-xl bg-[var(--accent)] px-4 text-[13.5px] font-semibold text-white"
            >
              Tentar de novo
            </button>
          </div>
        ) : catalog.data.items.length === 0 ? (
          <div className="glass mt-3 rounded-2xl p-8 text-center text-[14px] text-[var(--dim)]">
            {filter === "hidden"
              ? "Nenhuma skill oculta por aqui. Para ocultar, use o botão “Ocultar” em qualquer card do catálogo."
              : "Nenhuma skill encontrada com esses filtros. Tente outra busca ou limpe a categoria."}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-2 xl:grid-cols-3">
            {catalog.data.items.map((item: CatalogItem) => (
              <CatalogCard
                key={item.id}
                item={item}
                selected={selected.has(item.id)}
                onToggleSelect={() => toggleSelect(item)}
                onInstall={() => installMutation.mutate([item.id])}
                installing={installMutation.isPending}
                onAuthorize={() => {
                  if (item.jobId != null) {
                    authorizeMutation.mutate({ jobId: item.jobId, name: item.name });
                  }
                }}
                authorizing={authorizeMutation.isPending}
                onToggleHidden={() =>
                  hiddenMutation.mutate({ id: item.id, hidden: !item.hidden, name: item.name })
                }
                hiding={hiddenMutation.isPending}
                onOpen={() => setDetailId(item.id)}
              />
            ))}
          </div>
        )}

        {/* Paginação */}
        {catalog.data && catalog.data.totalPages > 1 && (
          <div className="mt-5 flex items-center justify-center gap-3">
            <button
              type="button"
              disabled={catalog.data.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="flex min-h-10 items-center gap-1 rounded-xl bg-white/7 px-3.5 text-[13.5px] font-semibold disabled:opacity-40"
            >
              <Icon d={I.chevL} size={15} /> Anterior
            </button>
            <span className="text-[13px] text-[var(--dim)]">
              {catalog.data.page} / {nf.format(catalog.data.totalPages)}
            </span>
            <button
              type="button"
              disabled={catalog.data.page >= catalog.data.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="flex min-h-10 items-center gap-1 rounded-xl bg-white/7 px-3.5 text-[13.5px] font-semibold disabled:opacity-40"
            >
              Próxima <Icon d={I.chevR} size={15} />
            </button>
          </div>
        )}
      </section>

      {/* Barra de instalação em lote */}
      {selected.size > 0 && (
        <div className="fixed inset-x-3 bottom-3 z-40 sm:inset-x-auto sm:right-6 sm:w-[430px]">
          <div className="glass-strong flex items-center gap-3 rounded-2xl p-3.5 shadow-2xl">
            <p className="flex-1 text-[13.5px]">
              <strong>{selected.size}</strong> selecionada(s)
              <span className="block max-h-10 overflow-hidden text-[12px] text-[var(--dim)]">
                {[...selected.values()].map((s) => s.name).join(", ")}
              </span>
            </p>
            <button
              type="button"
              disabled={installMutation.isPending}
              onClick={() => installMutation.mutate([...selected.keys()])}
              className="flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-[14px] font-bold text-white disabled:opacity-50"
            >
              <Icon d={I.download} size={16} />
              {installMutation.isPending ? "Começando…" : "Instalar selecionadas"}
            </button>
          </div>
        </div>
      )}

      {/* Confirmação — instalar todas as skills de uma categoria */}
      {confirmCategory && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Confirmar instalação de todas as skills da categoria ${categoryLabel(confirmCategory.category)}`}
          onClick={() => setConfirmCategory(null)}
        >
          <div
            className="glass-strong max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl p-5 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-[17px] font-bold">
              Instalar todas as skills de {categoryLabel(confirmCategory.category)}?
            </h2>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--dim)]">
              São <strong className="text-[var(--text)]">{nf.format(confirmCategory.installable)}</strong>{" "}
              skills ainda não instaladas nesta categoria. A instalação começa neste clique e
              roda uma por uma, em lotes, pelo mesmo caminho do botão Instalar de cada card —
              com progresso real no painel da categoria e estado por skill.
            </p>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--dim)]">
              Já instaladas, ocultas e bloqueadas do catálogo são puladas e aparecem no resumo
              final, com o motivo. As que travarem na verificação de segurança ficam bloqueadas
              aguardando a sua autorização — nada é instalado à força. Dá para cancelar a fila
              a qualquer momento no painel.
            </p>
            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmCategory(null)}
                className="min-h-11 flex-1 rounded-xl bg-white/10 text-[14px] font-bold"
              >
                Agora não
              </button>
              <button
                type="button"
                disabled={startCategoryMutation.isPending}
                onClick={() => startCategoryMutation.mutate(confirmCategory.category)}
                className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] text-[14px] font-bold text-white disabled:opacity-50"
              >
                <Icon d={I.download} size={15} />
                {startCategoryMutation.isPending ? "Começando…" : "Instalar todas"}
              </button>
            </div>
          </div>
        </div>
      )}

      {detailId != null && (
        <SkillDetailModal
          id={detailId}
          onClose={() => setDetailId(null)}
          onInstall={(id) => installMutation.mutate([id])}
          installing={installMutation.isPending}
          onAuthorize={(jobId, name) => authorizeMutation.mutate({ jobId, name })}
          authorizing={authorizeMutation.isPending}
          onToggleHidden={(item) =>
            hiddenMutation.mutate({ id: item.id, hidden: !item.hidden, name: item.name })
          }
          hiding={hiddenMutation.isPending}
          onGoInstalled={onGoInstalled}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Card do catálogo
// ---------------------------------------------------------------------------

function CatalogCard({
  item,
  selected,
  onToggleSelect,
  onInstall,
  installing,
  onAuthorize,
  authorizing,
  onToggleHidden,
  hiding,
  onOpen,
}: {
  item: CatalogItem;
  selected: boolean;
  onToggleSelect: () => void;
  onInstall: () => void;
  installing: boolean;
  onAuthorize: () => void;
  authorizing: boolean;
  onToggleHidden: () => void;
  hiding: boolean;
  onOpen: () => void;
}) {
  const blocked = item.blockedReason != null;
  const inProgress = item.jobStatus === "queued" || item.jobStatus === "installing";
  const canSelect = !item.installed && !blocked && !inProgress;

  return (
    <article
      className={`glass flex flex-col rounded-2xl p-4 transition ${
        selected ? "border-[var(--accent)] shadow-[0_0_0_1px_var(--accent)]" : ""
      }`}
    >
      <div className="flex items-start gap-2.5">
        {canSelect ? (
          <label className="flex min-h-9 min-w-9 cursor-pointer items-start justify-center pt-0.5">
            <span className="sr-only">Selecionar {item.name} para instalar em lote</span>
            <input
              type="checkbox"
              checked={selected}
              onChange={onToggleSelect}
              className="h-5 w-5 accent-[#4da3ff]"
            />
          </label>
        ) : (
          <span className="flex min-h-9 min-w-9 items-start justify-center pt-1 text-[var(--dim)]">
            <Icon d={item.installed ? I.check : I.folder} size={17} />
          </span>
        )}
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left" aria-label={`Ver detalhes de ${item.name}`}>
          <h3 className="mono break-words text-[15px] font-bold leading-snug">{item.name}</h3>
          <p className="mt-0.5 text-[12px] font-medium text-[var(--dim)]">
            {categoryLabel(item.category)} · {item.origin === "original" ? "Original do Awesome" : "Importada"}
          </p>
        </button>
      </div>

      <button type="button" onClick={onOpen} className="mt-2 flex-1 text-left" aria-label={`Ver descrição completa de ${item.name}`}>
        <p className="line-clamp-3 text-[13px] leading-relaxed text-[var(--text)]/80">
          {item.description}
        </p>
      </button>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {item.installed && <Badge tone="green">Já instalada</Badge>}
        {item.hidden && <Badge tone="gray">Oculta</Badge>}
        {item.neededBy && <Badge tone="amber">★ Recomendada — falta para {item.neededBy}</Badge>}
        {blocked && <Badge tone="red">Bloqueada</Badge>}
        {item.jobStatus === "queued" && <Badge tone="blue">Aguardando instalação</Badge>}
        {item.jobStatus === "installing" && (
          <Badge tone="blue">Instalando{item.jobStep ? ` — ${item.jobStep}` : ""}</Badge>
        )}
        {item.jobStatus === "blocked" && <Badge tone="red">Bloqueada</Badge>}
        {item.jobStatus === "failed" && <Badge tone="red">Instalação falhou</Badge>}
        {item.jobAuthorizedAt && (
          <Badge tone="amber">Autorizada em {formatDateTime(item.jobAuthorizedAt)}</Badge>
        )}
        {item.missingDeps.length > 0 && (
          <Badge tone="amber">Faltam dependências: {item.missingDeps.join(", ")}</Badge>
        )}
      </div>

      {blocked && (
        <p className="mt-2.5 rounded-lg bg-red-400/10 px-2.5 py-2 text-[12px] leading-relaxed text-red-200">
          {item.blockedReason}
        </p>
      )}
      {!blocked && inProgress && item.jobProgress != null && (
        <div
          className="progress-track mt-2.5 h-1.5 rounded-full"
          role="progressbar"
          aria-label={`Progresso da instalação de ${item.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={item.jobProgress}
        >
          <div
            className="progress-fill h-full rounded-full bg-sky-400"
            style={{ width: `${item.jobProgress}%` }}
          />
        </div>
      )}
      {!blocked && item.jobNote && (item.jobStatus === "blocked" || item.jobStatus === "failed") && (
        <p className="mt-2.5 rounded-lg bg-white/6 px-2.5 py-2 text-[12px] leading-relaxed text-[var(--dim)]">
          {item.jobNote}
        </p>
      )}
      {!blocked && item.jobAuthorizedAt && (
        <div className="mt-2.5">
          <AuthorizedNote authorizedAt={item.jobAuthorizedAt} />
        </div>
      )}
      {!blocked && item.canAuthorize && (
        <p className="mt-2 text-[12px] leading-relaxed text-[var(--dim)]">
          Travou na verificação de segurança do sistema. Se você autorizar aqui, a autorização
          fica registrada e a instalação tenta de novo na hora, com revisão do conteúdo — se for
          inseguro de verdade, continua bloqueada, com o motivo.
        </p>
      )}

      <div className="mt-3.5 flex items-stretch gap-2">
        <div className="min-w-0 flex-1">
        {item.installed ? (
          <p className="flex min-h-10 items-center text-[13px] font-semibold text-emerald-300">
            <Icon d={I.check} size={15} />
            <span className="ml-1.5">Instalada{item.installedFolder ? ` · ${item.installedFolder}` : ""}</span>
          </p>
        ) : blocked ? (
          <p className="flex min-h-10 items-center text-[13px] font-semibold text-red-300">
            Instalação não recomendada
          </p>
        ) : inProgress ? (
          <p className="flex min-h-10 items-center gap-2 text-[13px] font-semibold text-sky-300">
            <Icon d={I.clock} size={15} />
            {item.jobStatus === "queued"
              ? "Aguardando instalação…"
              : `Instalando${item.jobStep ? ` — ${item.jobStep}` : ""}${item.jobProgress != null ? ` · ${item.jobProgress}%` : "…"}`}
          </p>
        ) : item.canAuthorize ? (
          <AuthorizeInstallButton
            skillName={item.name}
            onAuthorize={onAuthorize}
            authorizing={authorizing}
            full
          />
        ) : (
          <button
            type="button"
            onClick={onInstall}
            disabled={installing}
            className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] text-[13.5px] font-bold text-white transition hover:brightness-110 disabled:opacity-50"
          >
            <Icon d={I.download} size={15} />
            Instalar
          </button>
        )}
        </div>
        <button
          type="button"
          onClick={onToggleHidden}
          disabled={hiding}
          aria-label={item.hidden ? `Mostrar ${item.name} novamente na lista` : `Ocultar ${item.name} da lista`}
          className="flex min-h-10 shrink-0 items-center gap-1.5 self-start rounded-xl bg-white/7 px-3 text-[12.5px] font-semibold text-[var(--dim)] transition hover:text-[var(--text)] disabled:opacity-50"
        >
          <Icon d={item.hidden ? I.eye : I.eyeOff} size={15} />
          {item.hidden ? "Mostrar novamente" : "Ocultar"}
        </button>
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Modal de detalhe da skill
// ---------------------------------------------------------------------------

function SkillDetailModal({
  id,
  onClose,
  onInstall,
  installing,
  onAuthorize,
  authorizing,
  onToggleHidden,
  hiding,
  onGoInstalled,
}: {
  id: number;
  onClose: () => void;
  onInstall: (id: number) => void;
  installing: boolean;
  onAuthorize: (jobId: number, name: string) => void;
  authorizing: boolean;
  onToggleHidden: (item: CatalogItem) => void;
  hiding: boolean;
  onGoInstalled: () => void;
}) {
  const detail = useQuery({
    queryKey: ["skill-detail", id],
    queryFn: () => api.getSkillDetail({ id }),
  });
  const [showOriginal, setShowOriginal] = useState(false);
  const item = detail.data?.item;
  const blocked = item?.blockedReason != null;
  const inProgress = item?.jobStatus === "queued" || item?.jobStatus === "installing";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={item ? `Detalhes de ${item.name}` : "Detalhes da skill"}
      onClick={onClose}
    >
      <div
        className="glass-strong max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-t-3xl p-5 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <h2 className="mono flex-1 break-words text-[19px] font-bold leading-tight">
            {item?.name ?? "Carregando…"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar detalhes"
            className="flex min-h-9 min-w-9 items-center justify-center rounded-full bg-white/8 text-[var(--dim)] hover:text-[var(--text)]"
          >
            <Icon d={I.x} size={17} />
          </button>
        </div>

        {detail.isPending && <p className="mt-4 text-[13.5px] text-[var(--dim)]">Buscando os detalhes…</p>}
        {detail.isError && (
          <p className="mt-4 text-[13.5px] text-red-300">Não foi possível carregar os detalhes desta skill.</p>
        )}
        {item && (
          <>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Badge tone="gray">{categoryLabel(item.category)}</Badge>
              <Badge tone="gray">{item.origin === "original" ? "Original do Awesome" : "Importada"}</Badge>
              {item.installed && <Badge tone="green">Já instalada</Badge>}
              {item.neededBy && <Badge tone="amber">★ Recomendada</Badge>}
              {blocked && <Badge tone="red">Bloqueada</Badge>}
              {item.jobStatus === "queued" && <Badge tone="blue">Aguardando instalação</Badge>}
              {item.jobStatus === "installing" && (
                <Badge tone="blue">Instalando{item.jobStep ? ` — ${item.jobStep}` : ""}</Badge>
              )}
              {item.jobStatus === "blocked" && <Badge tone="red">Bloqueada</Badge>}
              {item.jobStatus === "failed" && <Badge tone="red">Instalação falhou</Badge>}
              {item.jobAuthorizedAt && (
                <Badge tone="amber">Autorizada em {formatDateTime(item.jobAuthorizedAt)}</Badge>
              )}
            </div>

            <p className="mt-4 text-[14.5px] leading-relaxed text-[var(--text)]/90">
              {showOriginal && item.descriptionEn ? item.descriptionEn : item.description}
            </p>
            {item.descriptionEn && (
              <button
                type="button"
                onClick={() => setShowOriginal((v) => !v)}
                aria-pressed={showOriginal}
                className="mt-1.5 text-[12.5px] font-semibold text-[var(--accent)]"
              >
                {showOriginal ? "Ver em português" : "Ver descrição original em inglês"}
              </button>
            )}

            <dl className="mt-4 space-y-2.5 text-[13.5px]">
              <div className="flex gap-2">
                <dt className="w-32 shrink-0 text-[var(--dim)]">Categoria</dt>
                <dd>{categoryLabel(item.category)}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-32 shrink-0 text-[var(--dim)]">Origem</dt>
                <dd>{item.origin === "original" ? "Original do repositório Awesome" : "Importada para o Awesome"}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-32 shrink-0 text-[var(--dim)]">Status</dt>
                <dd>
                  {item.installed
                    ? `Instalada${item.installedFolder ? ` na pasta ${item.installedFolder}` : ""}`
                    : blocked
                      ? "Bloqueada — não instalar"
                      : inProgress
                        ? item.jobStatus === "installing"
                          ? `Instalando agora${item.jobStep ? ` — etapa: ${item.jobStep}` : ""}${item.jobProgress != null ? ` (${item.jobProgress}%)` : ""}`
                          : "Aguardando instalação"
                        : item.jobStatus === "blocked"
                          ? "Última tentativa bloqueada — veja o resultado abaixo"
                          : "Não instalada"}
                </dd>
              </div>
              {item.neededBy && (
                <div className="flex gap-2">
                  <dt className="w-32 shrink-0 text-[var(--dim)]">Recomendada</dt>
                  <dd>Dependência que falta para {item.neededBy} funcionar por completo.</dd>
                </div>
              )}
              {item.missingDeps.length > 0 && (
                <div className="flex gap-2">
                  <dt className="w-32 shrink-0 text-[var(--dim)]">Dependências</dt>
                  <dd>
                    Faltam instalar: <span className="mono">{item.missingDeps.join(", ")}</span> — use o
                    filtro “Recomendadas” para achá-las.
                  </dd>
                </div>
              )}
            </dl>

            {blocked && (
              <p className="mt-4 rounded-xl bg-red-400/10 px-3.5 py-3 text-[13px] leading-relaxed text-red-200">
                <strong>Por que está bloqueada:</strong> {item.blockedReason}
              </p>
            )}
            {detail.data?.caveat && (
              <p className="mt-4 rounded-xl bg-amber-400/10 px-3.5 py-3 text-[13px] leading-relaxed text-amber-200">
                <strong>Ressalva da instalação atual:</strong> {detail.data.caveat}
              </p>
            )}
            {item.jobNote && (item.jobStatus === "blocked" || item.jobStatus === "failed") && (
              <p className="mt-4 rounded-xl bg-white/6 px-3.5 py-3 text-[13px] leading-relaxed text-[var(--dim)]">
                <strong>Resultado da última tentativa:</strong> {item.jobNote}
              </p>
            )}
            {item.jobAuthorizedAt && (
              <div className="mt-3">
                <AuthorizedNote authorizedAt={item.jobAuthorizedAt} />
              </div>
            )}

            <div className="mt-5">
              {item.installed ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onGoInstalled();
                  }}
                  className="min-h-11 w-full rounded-xl bg-white/10 text-[14px] font-bold text-[var(--text)]"
                >
                  Gerenciar na página Instaladas
                </button>
              ) : blocked ? (
                <p className="text-center text-[13px] font-semibold text-red-300">
                  Esta skill não deve ser instalada — veja o motivo acima.
                </p>
              ) : inProgress ? (
                <p className="text-center text-[13.5px] font-semibold text-sky-300">
                  {item.jobStatus === "installing"
                    ? "Instalando agora — acompanhe as etapas na barra de progresso no topo."
                    : "Aguardando instalação — começa em instantes, sem precisar de aprovação."}
                </p>
              ) : item.canAuthorize && item.jobId != null ? (
                <div>
                  <AuthorizeInstallButton
                    skillName={item.name}
                    authorizing={authorizing}
                    full
                    onAuthorize={() => {
                      onAuthorize(item.jobId!, item.name);
                      onClose();
                    }}
                  />
                  <p className="mt-2.5 text-center text-[12px] leading-relaxed text-[var(--dim)]">
                    A instalação desta skill travou na verificação de segurança do sistema
                    (risco de execução). Autorizar aqui registra a sua autorização e dispara a
                    nova tentativa na hora, com revisão do conteúdo no upstream: se passar,
                    instala; se o conteúdo for inseguro de verdade, continua bloqueada, com o
                    motivo.
                  </p>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={installing}
                  onClick={() => {
                    onInstall(item.id);
                    onClose();
                  }}
                  className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] text-[14.5px] font-bold text-white disabled:opacity-50"
                >
                  <Icon d={I.download} size={16} />
                  Instalar esta skill
                </button>
              )}
              <button
                type="button"
                disabled={hiding}
                onClick={() => {
                  onToggleHidden(item);
                  onClose();
                }}
                className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-white/7 text-[13px] font-semibold text-[var(--dim)] transition hover:text-[var(--text)] disabled:opacity-50"
              >
                <Icon d={item.hidden ? I.eye : I.eyeOff} size={15} />
                {item.hidden ? "Mostrar novamente na lista" : "Ocultar esta skill da lista"}
              </button>
              <p className="mt-3 text-center text-[12px] leading-relaxed text-[var(--dim)]">
                Clicar em Instalar instala de verdade, na hora: o Muse baixa os arquivos da skill,
                copia para a pasta de skills e confere o resultado — a barra de progresso no topo
                mostra cada etapa até chegar em 100%, sem pedir aprovação no meio do caminho.
                Ocultar só tira a skill desta lista — não desinstala nada.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Destaque — Apple Design (apple_design), a skill de design de apps
//
// É a skill que o dono notou que "quase nunca é usada". Ela cuida do design
// de interfaces de app no estilo Apple (movimento fluido, gestos, física de
// mola, materiais translúcidos). Aqui ela ganha um cartão próprio no topo da
// página de instaladas, com o modo ao vivo e o botão para deixá-la
// Automática — no modo Manual ela só entra quando é nomeada.
// ---------------------------------------------------------------------------

function AppDesignSpotlight() {
  const queryClient = useQueryClient();
  const all = useQuery({
    queryKey: ["installed", { search: "", mode: "all", source: "all", page: 1, folder: "apple_design" }],
    queryFn: () =>
      api.listInstalled({ search: "", mode: "all", source: "all", page: 1, folder: "apple_design" }),
    staleTime: 30_000,
  });
  useWarmTranslations(all.data?.items ?? [], "installed");
  const modeMutation = useMutation({
    mutationFn: async (args: { folder: string; mode: "auto" | "manual" }) =>
      await api.setMode(args),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["installed"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
  });
  const item = (all.data?.items ?? []).find((i) => i.folder === "apple_design");
  if (!item) return null;
  const auto = item.mode === "auto";

  return (
    <div className="glass mb-4 rounded-2xl border-sky-300/25 p-4 sm:p-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
            Design de apps em destaque
          </p>
          <h2 className="mono mt-1 break-words text-[17px] font-bold leading-snug">
            Apple Design <span className="text-[13px] font-semibold text-[var(--dim)]">(apple_design)</span>
          </h2>
          {item.description && (
            <p className="mt-1.5 line-clamp-3 max-w-2xl text-[13.5px] leading-relaxed text-[var(--text)]/85">
              {item.description}
            </p>
          )}
        </div>
        {auto ? (
          <Badge tone="green">Automática</Badge>
        ) : (
          <Badge tone="gray">Manual</Badge>
        )}
      </div>
      <p className="mt-3 max-w-3xl text-[13px] leading-relaxed text-[var(--dim)]">
        É esta a skill de design de apps — interfaces no estilo Apple, movimento fluido,
        gestos de arrastar e deslizar, física de mola e profundidade translúcida. Ela é
        acionada sozinha em pedidos como “design de app”, “tela de app”, “interface de
        app”, “estilo Apple”, “deixa fluido”, “arrastar” ou “gesto”. Não confunda com a{" "}
        <span className="mono">mobile-app-designer</span>, que está no catálogo mas não
        está instalada.
      </p>
      <div className="mt-3.5 flex flex-wrap items-center gap-3">
        {auto ? (
          <p className="flex items-center gap-2 text-[13.5px] font-semibold text-emerald-300">
            <Icon d={I.check} size={15} />
            Está Automática — o Muse pode pegá-la sozinho conforme o seu pedido.
          </p>
        ) : (
          <>
            <button
              type="button"
              disabled={modeMutation.isPending}
              onClick={() => modeMutation.mutate({ folder: item.folder, mode: "auto" })}
              className="flex min-h-10 items-center gap-2 rounded-xl bg-emerald-500 px-4 text-[13.5px] font-bold text-white disabled:opacity-50"
            >
              <Icon d={I.zap} size={15} />
              {modeMutation.isPending ? "Ativando…" : "Tornar Automática"}
            </button>
            <p className="text-[12.5px] text-[var(--dim)]">
              No modo Manual ela só entra quando você nomeia a skill — por isso quase
              nunca aparecia.
            </p>
          </>
        )}
        {modeMutation.isError && (
          <p className="text-[12.5px] text-red-300">
            Não foi possível trocar o modo agora. Tente de novo.
          </p>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Página 2 — Instaladas / Uninstall
// ---------------------------------------------------------------------------

function ModeToggle({
  item,
  onChange,
  disabled,
}: {
  item: InstalledItem;
  onChange: (mode: "auto" | "manual") => void;
  disabled: boolean;
}) {
  const auto = item.mode === "auto";
  return (
    <div
      className="flex rounded-xl bg-black/30 p-1"
      role="group"
      aria-label={`Modo de acionamento de ${item.folder}`}
    >
      <button
        type="button"
        aria-pressed={auto}
        disabled={disabled}
        onClick={() => onChange("auto")}
        className={`flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-bold transition disabled:opacity-50 ${
          auto ? "bg-emerald-500 text-white shadow" : "text-[var(--dim)] hover:text-[var(--text)]"
        }`}
      >
        <Icon d={I.zap} size={13} />
        Automática
      </button>
      <button
        type="button"
        aria-pressed={!auto}
        disabled={disabled}
        onClick={() => onChange("manual")}
        className={`flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-bold transition disabled:opacity-50 ${
          !auto ? "bg-white/16 text-[var(--text)] shadow" : "text-[var(--dim)] hover:text-[var(--text)]"
        }`}
      >
        <Icon d={I.hand} size={13} />
        Manual
      </button>
    </div>
  );
}

function InstalledPage() {
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState<"all" | "auto" | "manual">("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | "awesome" | "outras">("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<string[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);

  const showNotice = (text: string) => {
    setNotice(text);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 8000);
  };

  const installed = useQuery({
    queryKey: ["installed", { search, mode: modeFilter, source: sourceFilter, page }],
    queryFn: () => api.listInstalled({ search, mode: modeFilter, source: sourceFilter, page }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    // Polling só enquanto alguma remoção está em andamento (é quando o
    // status das linhas muda). Parada, a lista — a maior do app — não se
    // refaz a cada 20s; trocas de modo e desinstalações invalidam na hora.
    refetchInterval: (query) =>
      (query.state.data?.items ?? []).some(
        (i) => i.uninstallStatus === "queued" || i.uninstallStatus === "removing",
      )
        ? 4000
        : false,
  });
  // Tradução dos trechos em segundo plano: a lista nunca espera por ela.
  useWarmTranslations(installed.data?.items ?? [], "installed");

  const modeMutation = useMutation({
    mutationFn: async (args: { folder: string; mode: "auto" | "manual" }) =>
      await api.setMode(args),
    onSuccess: (res) => {
      showNotice(
        res.mode === "auto"
          ? `${res.folder}: agora é Automática — o Muse pega sozinho conforme o prompt.`
          : `${res.folder}: agora é Manual — só entra quando você nomear a skill.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["installed"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
    onError: (err) => showNotice(`Não foi possível trocar o modo: ${err.message}`),
  });

  const uninstallMutation = useMutation({
    mutationFn: async (folders: string[]) => await api.requestUninstall({ folders }),
    onSuccess: (res) => {
      const parts: string[] = [];
      if (res.queued.length) {
        parts.push(
          res.taskStarted
            ? `Remoção de ${res.queued.length} skill(s) começou agora — acompanhe na barra de progresso no topo.`
            : `Não foi possível iniciar a remoção de ${res.queued.length} skill(s) agora — tente de novo.`,
        );
      }
      for (const s of res.skipped) parts.push(`${s.folder}: ${s.reason}.`);
      showNotice(parts.join(" ") || "Nada para desinstalar.");
      setSelected(new Set());
      setConfirming(null);
      void queryClient.invalidateQueries({ queryKey: ["installed"] });
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
    onError: (err) => showNotice(`Não foi possível pedir a desinstalação: ${err.message}`),
  });

  const items = installed.data?.items ?? [];

  const toggleSelect = (folder: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });
  };

  return (
    <section>
      <AppDesignSpotlight />
      <div className="glass rounded-2xl p-3 sm:p-4">
        <div className="flex flex-col gap-3">
          <label className="relative block">
            <span className="sr-only">Buscar skills instaladas</span>
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--dim)]">
              <Icon d={I.search} size={18} />
            </span>
            <input
              type="search"
              {...FIELDS.listInstalled.search}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Buscar entre as skills instaladas…"
              className="min-h-11 w-full rounded-xl border border-white/12 bg-black/25 py-2.5 pl-11 pr-4 text-[15px] text-[var(--text)] placeholder:text-[var(--dim)] focus:border-[var(--accent)] focus:outline-none"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por modo">
              {(
                [
                  { key: "all", label: "Todas" },
                  { key: "auto", label: "Automáticas" },
                  { key: "manual", label: "Manuais" },
                ] as const
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={modeFilter === f.key}
                  onClick={() => {
                    setModeFilter(f.key);
                    setPage(1);
                  }}
                  className={`min-h-9 rounded-full px-3 text-[12.5px] font-semibold transition ${
                    modeFilter === f.key
                      ? "bg-[var(--accent)] text-white"
                      : "bg-white/7 text-[var(--dim)] hover:text-[var(--text)]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por origem">
              {(
                [
                  { key: "all", label: "Qualquer origem" },
                  { key: "awesome", label: "Do Awesome" },
                  { key: "outras", label: "Fora do Awesome" },
                ] as const
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={sourceFilter === f.key}
                  onClick={() => {
                    setSourceFilter(f.key);
                    setPage(1);
                  }}
                  className={`min-h-9 rounded-full px-3 text-[12.5px] font-semibold transition ${
                    sourceFilter === f.key
                      ? "bg-white/18 text-[var(--text)]"
                      : "bg-white/7 text-[var(--dim)] hover:text-[var(--text)]"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            {selected.size > 0 && (
              <span className="ml-auto flex items-center gap-3">
                <span className="text-[13px] text-[var(--dim)]">{selected.size} selecionada(s)</span>
                <button
                  type="button"
                  onClick={() => setSelected(new Set())}
                  className="text-[13px] font-semibold text-[var(--accent)]"
                >
                  Limpar
                </button>
              </span>
            )}
          </div>
          <p className="text-[12.5px] leading-relaxed text-[var(--dim)]">
            <strong className="text-emerald-300">Automática</strong> — o Muse pega a skill sozinho
            conforme o seu prompt (roteamento pelo skill_router).{" "}
            <strong className="text-[var(--text)]">Manual</strong> — a skill só entra quando você
            nomeá-la. A troca fica salva aqui.
          </p>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="glass mt-3 flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[13.5px]"
        >
          <span className="mt-0.5 text-emerald-300">
            <Icon d={I.check} size={16} />
          </span>
          <p className="flex-1">{notice}</p>
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => setNotice(null)}
            className="text-[var(--dim)] hover:text-[var(--text)]"
          >
            <Icon d={I.x} size={16} />
          </button>
        </div>
      )}

      <p className="mt-4 px-1 text-[13.5px] text-[var(--dim)]" role="status">
        {installed.data
          ? `${nf.format(installed.data.total)} skills instaladas neste filtro · página ${installed.data.page} de ${nf.format(installed.data.totalPages)}`
          : "Carregando as instaladas…"}
      </p>

      {installed.isPending ? (
        <div className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className="glass h-44 animate-pulse rounded-2xl" aria-hidden="true" />
          ))}
        </div>
      ) : installed.isError ? (
        <div className="glass mt-3 rounded-2xl p-6 text-center">
          <p className="text-[14px]">Não foi possível carregar as skills instaladas agora.</p>
          <button
            type="button"
            onClick={() => void installed.refetch()}
            className="mt-3 min-h-10 rounded-xl bg-[var(--accent)] px-4 text-[13.5px] font-semibold text-white"
          >
            Tentar de novo
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="glass mt-3 rounded-2xl p-8 text-center text-[14px] text-[var(--dim)]">
          Nenhuma skill instalada bate com esses filtros.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((item: InstalledItem) => {
            const removing = item.uninstallStatus === "queued" || item.uninstallStatus === "removing";
            return (
              <article
                key={item.id}
                className={`glass flex flex-col rounded-2xl p-4 ${
                  selected.has(item.folder) ? "border-red-300/50 shadow-[0_0_0_1px_rgba(255,95,87,.5)]" : ""
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <label className="flex min-h-9 min-w-9 cursor-pointer items-start justify-center pt-0.5">
                    <span className="sr-only">Selecionar {item.folder} para desinstalar em lote</span>
                    <input
                      type="checkbox"
                      checked={selected.has(item.folder)}
                      disabled={removing}
                      onChange={() => toggleSelect(item.folder)}
                      className="h-5 w-5 accent-[#ff5f57]"
                    />
                  </label>
                  <div className="min-w-0 flex-1">
                    <h3 className="mono break-words text-[15px] font-bold leading-snug">{item.folder}</h3>
                    <p className="mt-0.5 text-[12px] font-medium text-[var(--dim)]">
                      {categoryLabel(item.category)} ·{" "}
                      {item.source === "awesome" ? "Veio do Awesome" : "Fora do Awesome"}
                    </p>
                  </div>
                  {item.folder === "apple_design" && (
                    <Badge tone="blue">Design de apps</Badge>
                  )}
                  {item.mode === "auto" ? (
                    <Badge tone="green">Automática</Badge>
                  ) : (
                    <Badge tone="gray">Manual</Badge>
                  )}
                </div>

                {item.description && (
                  <p className="mt-2 line-clamp-2 flex-1 text-[13px] leading-relaxed text-[var(--text)]/80">
                    {item.description}
                  </p>
                )}
                {item.caveat && (
                  <p className="mt-2 rounded-lg bg-amber-400/10 px-2.5 py-2 text-[12px] leading-relaxed text-amber-200">
                    {item.caveat}
                  </p>
                )}
                {item.uninstallStatus === "failed" && item.uninstallNote && (
                  <p className="mt-2 rounded-lg bg-red-400/10 px-2.5 py-2 text-[12px] leading-relaxed text-red-200">
                    Última desinstalação falhou: {item.uninstallNote}
                  </p>
                )}

                <div className="mt-3.5">
                  <ModeToggle
                    item={item}
                    disabled={modeMutation.isPending || removing}
                    onChange={(mode) => modeMutation.mutate({ folder: item.folder, mode })}
                  />
                </div>

                <div className="mt-3">
                  {removing ? (
                    <p className="flex min-h-10 items-center gap-2 text-[13px] font-semibold text-amber-300">
                      <Icon d={I.clock} size={15} />
                      {item.uninstallStatus === "queued" ? "Aguardando remoção…" : "Removendo a pasta…"}
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirming([item.folder])}
                      className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-red-500/15 text-[13.5px] font-bold text-red-300 transition hover:bg-red-500/25"
                    >
                      <Icon d={I.trash} size={15} />
                      Desinstalar
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Paginação */}
      {installed.data && installed.data.totalPages > 1 && (
        <div className="mt-5 flex items-center justify-center gap-3">
          <button
            type="button"
            disabled={installed.data.page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="flex min-h-10 items-center gap-1 rounded-xl bg-white/7 px-3.5 text-[13.5px] font-semibold disabled:opacity-40"
          >
            <Icon d={I.chevL} size={15} /> Anterior
          </button>
          <span className="text-[13px] text-[var(--dim)]">
            {installed.data.page} / {nf.format(installed.data.totalPages)}
          </span>
          <button
            type="button"
            disabled={installed.data.page >= installed.data.totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="flex min-h-10 items-center gap-1 rounded-xl bg-white/7 px-3.5 text-[13.5px] font-semibold disabled:opacity-40"
          >
            Próxima <Icon d={I.chevR} size={15} />
          </button>
        </div>
      )}

      {/* Skills de sistema — referência, sem desinstalar */}
      {installed.data && installed.data.systemFolders.length > 0 && (
        <details className="glass mt-5 rounded-2xl px-4 py-3">
          <summary className="cursor-pointer text-[13.5px] font-semibold">
            Skills de sistema do Muse ({installed.data.systemFolders.length}) — não podem ser
            desinstaladas
          </summary>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {installed.data.systemFolders.map((f) => (
              <span key={f} className="mono rounded-full bg-white/6 px-2.5 py-1 text-[11.5px] text-[var(--dim)]">
                {f}
              </span>
            ))}
          </div>
        </details>
      )}

      {/* Barra de desinstalação em lote */}
      {selected.size > 0 && (
        <div className="fixed inset-x-3 bottom-3 z-40 sm:inset-x-auto sm:right-6 sm:w-[430px]">
          <div className="glass-strong flex items-center gap-3 rounded-2xl p-3.5 shadow-2xl">
            <p className="flex-1 text-[13.5px]">
              <strong>{selected.size}</strong> selecionada(s) para remover
              <span className="block max-h-10 overflow-hidden text-[12px] text-[var(--dim)]">
                {[...selected].join(", ")}
              </span>
            </p>
            <button
              type="button"
              onClick={() => setConfirming([...selected])}
              className="flex min-h-11 items-center gap-2 rounded-xl bg-red-500 px-4 text-[14px] font-bold text-white"
            >
              <Icon d={I.trash} size={16} />
              Desinstalar
            </button>
          </div>
        </div>
      )}

      {/* Confirmação de desinstalação */}
      {confirming && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar desinstalação"
          onClick={() => setConfirming(null)}
        >
          <div
            className="glass-strong max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl p-5 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-[17px] font-bold">
              Desinstalar {confirming.length === 1 ? "esta skill" : `${confirming.length} skills`}?
            </h2>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--dim)]">
              A remoção começa na hora, neste clique: as pastas são removidas de{" "}
              <span className="mono">~/workspace/custom-skills/</span> e o selo “Já instalada” some
              do catálogo. Dá para instalar de novo depois pela página Instalar — mas qualquer
              ajuste feito dentro da pasta se perde.
            </p>
            <ul className="mt-3 max-h-44 space-y-1 overflow-y-auto">
              {confirming.map((folder) => (
                <li key={folder} className="mono rounded-lg bg-white/6 px-3 py-2 text-[13px]">
                  {folder}
                </li>
              ))}
            </ul>
            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                onClick={() => setConfirming(null)}
                className="min-h-11 flex-1 rounded-xl bg-white/10 text-[14px] font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={uninstallMutation.isPending}
                onClick={() => uninstallMutation.mutate(confirming)}
                className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-red-500 text-[14px] font-bold text-white disabled:opacity-50"
              >
                <Icon d={I.trash} size={15} />
                {uninstallMutation.isPending ? "Começando…" : "Desinstalar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
