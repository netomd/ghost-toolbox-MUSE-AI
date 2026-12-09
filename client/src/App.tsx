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
type InstallPanelData = ApiResponse<typeof api, "listInstallPanel">;
type CategoryRow = ApiResponse<typeof api, "listCategories">["categories"][number];
type CategoryRun = NonNullable<ApiResponse<typeof api, "getCategoryInstall">["run"]>;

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
  chevD: "M5.5 9.5L12 16l6.5-6.5",
  chevU: "M5.5 14.5L12 8l6.5-6.5",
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
    blue: "bg-violet-400/15 text-violet-300 border-violet-300/25",
    amber: "bg-violet-400/15 text-violet-300 border-violet-300/25",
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
      className={`flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3.5 text-[13.5px] font-bold text-[var(--on-accent)] transition hover:brightness-110 disabled:opacity-50 ${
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
    <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-violet-300">
      <Icon d={I.shield} size={14} />
      Autorizado em {formatDateTime(authorizedAt)} por você
    </p>
  );
}

// ---------------------------------------------------------------------------
// "O app está ocupado" — repetição automática (correção de 2026-12-08)
//
// Com centenas de instalações rodando, a chamada de autorizar pode ser
// recusada pela plataforma ANTES de rodar, com a mensagem "The app is
// busy right now. Please try again in a moment." — foi o que o dono viu
// no print: o "Autorizar todas" falhou na tela e os botões individuais
// ficaram presos em "Autorizando…", embora a ação no servidor funcione
// (teste real do dono às 20:22: authorizeAll autorizou 27 de verdade).
// A correção é no cliente: a chamada entra numa fila de tentativas com
// espera crescente e aviso visível a cada nova tentativa, em vez de
// falhar no primeiro "ocupado". Erro que não é "ocupado" não repete.
// ---------------------------------------------------------------------------

function isBusyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /busy|try again|ocupado|tente (de novo|novamente)/i.test(msg);
}

async function callWithBusyRetry<T>(
  fn: () => Promise<T>,
  onRetry?: (nextAttempt: number, totalAttempts: number) => void,
): Promise<T> {
  const delaysMs = [2500, 6000, 12000];
  const totalAttempts = delaysMs.length + 1;
  for (let attempt = 1; attempt <= totalAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!isBusyError(err) || attempt === totalAttempts) throw err;
      onRetry?.(attempt + 1, totalAttempts);
      await new Promise((resolve) =>
        setTimeout(resolve, delaysMs[attempt - 1] ?? 0),
      );
    }
  }
  // Inalcançável na prática (o laço retorna ou lança), mas o tipo exige.
  throw new Error("Não foi possível concluir a chamada.");
}

// ---------------------------------------------------------------------------
// Painel de instalações ao vivo — aberto pelo botão-pílula "N instalando"
// do cabeçalho. É o ÚNICO log do app (unificação pedida pelo dono em
// 2026-12-08): os três lugares que mostravam os mesmos jobs — este
// painel, a lista separada "Aguardando sua autorização", o painel da
// categoria e a seção "Instalações e desinstalações" da página do
// catálogo — viraram UM painel só, com UMA lista só lendo a mesma fonte
// (listInstallPanel). Dentro dele: no topo, o resumo (instalando agora,
// na fila, % geral) e a barra geral; o botão "Autorizar todas"; a linha
// compacta da categoria em andamento; e UMA lista com abas — Todos /
// Instalando / Na fila / Bloqueadas / Concluídas. A aba Bloqueadas É a
// antiga seção "Aguardando sua autorização": nome, motivo e o botão
// individual "Autorizar e instalar" de cada job. Fora deste painel não
// existe outro log: nenhum job aparece em dois lugares.
//
// REGRA (pedidos do dono, 2026-12-08, reforçada às 19:59): a barra de
// progresso do app é UMA só — a do progresso GERAL, aqui neste painel,
// em violeta. A pílula do cabeçalho mostra só TEXTO (contagem e %);
// nenhum outro lugar tem barra: por job, por card e na linha da
// categoria o andamento é só texto (nome da skill, etapa — baixando /
// copiando / conferindo / aguardando —, a porcentagem real reportada
// e, para quem está na fila, a POSIÇÃO na fila, sem porcentagem
// inventada). Os dados vêm da ação listInstallPanel: TODOS os jobs
// ativos (um por skill), os últimos concluídos/bloqueados/falhos com o
// motivo e a LISTA dos bloqueados aguardando autorização
// (authorizable, pela regra única do servidor — authorizableCount é o
// tamanho dessa lista e é exatamente o conjunto que o authorizeAll
// autoriza, com a revisão de conteúdo mantida em cada tentativa).
// ---------------------------------------------------------------------------

function jobStepLabel(job: JobItem): string {
  if (job.step) return `${job.step}…`;
  if (job.kind === "install") {
    return job.status === "installing" ? "Instalando…" : "Aguardando instalação…";
  }
  return job.status === "installing" ? "Removendo a pasta…" : "Aguardando remoção…";
}

type PanelNotice = { text: string; tone: "ok" | "error" | "busy" };
type PanelTab = "all" | "installing" | "queued" | "blocked" | "done";

function InstallLivePanel({
  data,
  notice,
  onClose,
  onAuthorize,
  authorizingIds,
  authorizeJobNotes,
  onAuthorizeAll,
  authorizingAll,
  categoryRun,
  onCancelCategory,
  cancellingCategory,
  onDismissCategory,
}: {
  data: InstallPanelData;
  notice: PanelNotice | null;
  onClose: () => void;
  onAuthorize: (jobId: number, name: string) => void;
  authorizingIds: ReadonlySet<number>;
  authorizeJobNotes: ReadonlyMap<number, { text: string; error: boolean }>;
  onAuthorizeAll: () => void;
  authorizingAll: boolean;
  categoryRun: CategoryRun | null;
  onCancelCategory: () => void;
  cancellingCategory: boolean;
  onDismissCategory: () => void;
}) {
  const [confirmAll, setConfirmAll] = useState(false);
  const [tab, setTab] = useState<PanelTab>("all");

  // A lista ÚNICA: ativos + aguardando autorização + recentes, fundidos
  // num item por skill (a mesma chave da dedupe do servidor: tipo +
  // nome). Prioridade de quem fica quando a skill aparece em mais de
  // uma fonte: o job ativo, depois o bloqueado aguardando autorização,
  // depois o recente — nenhum job aparece em dois lugares do painel.
  const bySkill = new Map<string, JobItem>();
  for (const j of data.active) bySkill.set(`${j.kind}:${j.skillName}`, j);
  for (const j of data.authorizable) {
    const k = `${j.kind}:${j.skillName}`;
    if (!bySkill.has(k)) bySkill.set(k, j);
  }
  for (const j of data.finished) {
    const k = `${j.kind}:${j.skillName}`;
    if (!bySkill.has(k)) bySkill.set(k, j);
  }
  const allJobs = [...bySkill.values()];
  const installing = allJobs.filter((j) => j.status === "installing");
  const queued = allJobs.filter((j) => j.status === "queued");
  const blocked = allJobs.filter(
    (j) => j.status === "blocked" || j.status === "failed",
  );
  const doneJobs = allJobs.filter((j) => j.status === "done");
  const visibleJobs =
    tab === "installing"
      ? installing
      : tab === "queued"
        ? queued
        : tab === "blocked"
          ? blocked
          : tab === "done"
            ? doneJobs
            : allJobs;

  const jobRow = (j: JobItem) => {
    const jobNote = authorizeJobNotes.get(j.id);
    return (
      <li key={j.id} className="text-[12.5px]">
        {/* Nome em linha própria (largura toda menos o "há X min"): no
            celular, nome + selo + etapa na mesma linha espremiam o nome
            até virar "p…" — o nome é o que o dono procura na lista. */}
        <div className="flex items-baseline gap-x-2.5">
          <span className="mono min-w-0 flex-1 truncate font-semibold">
            {j.skillName}
          </span>
          <span className="shrink-0 text-[var(--dim)]">{timeAgo(j.updatedAt)}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <JobStatusBadge job={j} />
          {(j.status === "queued" || j.status === "installing") && (
            <span className="shrink-0 text-[var(--dim)]">{jobStepLabel(j)}</span>
          )}
          {j.status === "queued" && j.queuePosition != null && (
            <span className="shrink-0 font-semibold text-violet-300">
              {j.queuePosition}º na fila
            </span>
          )}
          {j.status === "installing" && j.progress != null && (
            <span className="mono shrink-0 font-bold text-violet-300">
              {j.progress}%
            </span>
          )}
        </div>
        {j.note &&
          (j.status === "blocked" || j.status === "failed" || j.status === "done") && (
            <p className="mt-0.5 leading-relaxed text-[var(--dim)]">{j.note}</p>
          )}
        {j.authorizedAt && (
          <div className="mt-1">
            <AuthorizedNote authorizedAt={j.authorizedAt} />
          </div>
        )}
        {j.canAuthorize && (
          <div className="mt-1.5">
            <AuthorizeInstallButton
              skillName={j.skillName}
              authorizing={authorizingIds.has(j.id)}
              onAuthorize={() => onAuthorize(j.id, j.skillName)}
            />
            {jobNote && (
              <p
                className={`mt-1.5 leading-relaxed ${
                  jobNote.error ? "text-red-300" : "text-violet-200"
                }`}
                role="status"
              >
                {jobNote.text}
              </p>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] px-3 pt-3 sm:px-5">
      <div className="glass rounded-2xl px-4 py-3.5" role="status">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-violet-300">
            <Icon d={I.download} size={16} />
          </span>
          <p className="flex-1 text-[14px] font-bold">Instalações em tempo real</p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar o painel de instalações"
            className="flex min-h-9 items-center gap-1.5 rounded-lg bg-white/7 px-3 text-[12.5px] font-semibold text-[var(--dim)] transition hover:text-[var(--text)]"
          >
            <Icon d={I.x} size={14} />
            Fechar
          </button>
        </div>
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--dim)]">
          {data.installingCount} instalando agora · {data.queuedCount} na fila
          {data.overallProgress != null && <> · {data.overallProgress}% no geral</>} —
          esta lista atualiza sozinha a cada poucos segundos enquanto houver
          instalação em andamento.
        </p>

        {/* A ÚNICA barra de progresso do app: a do progresso GERAL, em
            violeta (a pílula do cabeçalho mostra a mesma % só em texto).
            Por job, o andamento é só texto (etapa + % + posição na
            fila). Sem porcentagem real ainda, mostra o segmento
            indeterminado. */}
        <div className="mt-3">
          <div className="flex items-baseline justify-between gap-2 text-[12px]">
            <span className="font-semibold text-[var(--dim)]">Progresso geral</span>
            {data.overallProgress != null ? (
              <span className="mono font-bold text-violet-300">{data.overallProgress}%</span>
            ) : (
              <span className="text-[var(--dim)]">aguardando as primeiras etapas…</span>
            )}
          </div>
          <div
            className="progress-track mt-1.5 h-2 w-full rounded-full"
            role="progressbar"
            aria-label="Progresso geral das instalações"
            aria-valuemin={0}
            aria-valuemax={100}
            {...(data.overallProgress != null
              ? { "aria-valuenow": data.overallProgress }
              : {})}
          >
            {data.overallProgress != null ? (
              <span
                className="progress-fill block h-full rounded-full bg-violet-500"
                style={{ width: `${data.overallProgress}%` }}
              />
            ) : (
              <span className="progress-indeterminate block h-full rounded-full bg-violet-500" />
            )}
          </div>
        </div>

        {notice && (
          <p
            className={`mt-2.5 rounded-lg px-3 py-2 text-[12.5px] leading-relaxed ${
              notice.tone === "error"
                ? "bg-red-400/10 text-red-200"
                : notice.tone === "busy"
                  ? "bg-violet-400/10 text-violet-100"
                  : "bg-emerald-400/10 text-emerald-200"
            }`}
            role="status"
          >
            {notice.text}
          </p>
        )}

        {/* Autorizar todas: aparece só quando há instalação bloqueada
            aguardando autorização (contagem da ação listInstallPanel).
            Um clique pede a confirmação aqui mesmo; confirmando, a ação
            authorizeAll registra a autorização de cada uma e dispara as
            novas tentativas — cada uma com a revisão de conteúdo, e
            conteúdo inseguro de verdade continua bloqueado. */}
        {data.authorizableCount > 0 && (
          <div className="mt-3 rounded-xl bg-violet-400/10 px-3 py-2.5">
            {!confirmAll ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="min-w-0 flex-1 text-[12.5px] leading-relaxed">
                  <strong>
                    {data.authorizableCount}{" "}
                    {data.authorizableCount === 1
                      ? "instalação bloqueada aguardando"
                      : "instalações bloqueadas aguardando"}
                  </strong>{" "}
                  a sua autorização.
                </p>
                <button
                  type="button"
                  onClick={() => setConfirmAll(true)}
                  disabled={authorizingAll}
                  aria-label={`Autorizar todas as ${data.authorizableCount} instalações bloqueadas aguardando autorização`}
                  className="flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3.5 text-[13.5px] font-bold text-[var(--on-accent)] transition hover:brightness-110 disabled:opacity-50"
                >
                  <Icon d={I.shield} size={15} />
                  Autorizar todas
                </button>
              </div>
            ) : (
              <div>
                <p className="text-[12.5px] leading-relaxed">
                  Autorizar as {data.authorizableCount} de uma vez? A autorização de
                  cada uma fica registrada, e cada skill passa pela revisão de
                  conteúdo no upstream antes de instalar — conteúdo inseguro de
                  verdade continua bloqueado, com o motivo. A autorização não
                  cobre isso.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmAll(false);
                      onAuthorizeAll();
                    }}
                    disabled={authorizingAll}
                    aria-label={`Confirmar: autorizar todas as ${data.authorizableCount} instalações bloqueadas`}
                    className="flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3.5 text-[13.5px] font-bold text-[var(--on-accent)] transition hover:brightness-110 disabled:opacity-50"
                  >
                    <Icon d={I.shield} size={15} />
                    {authorizingAll ? "Autorizando…" : "Sim, autorizar todas"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAll(false)}
                    disabled={authorizingAll}
                    className="flex min-h-10 items-center justify-center rounded-xl bg-white/7 px-3.5 text-[13px] font-semibold text-[var(--dim)] transition hover:text-[var(--text)] disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Linha compacta da categoria: o andamento da instalação por
            categoria vive AQUI, numa linha só (categoria, X de Y
            concluídas, instalando agora, na fila) — os jobs da categoria
            são jobs normais e aparecem na lista única abaixo, nunca
            repetidos num painel separado. */}
        {categoryRun &&
          (() => {
            const c = categoryRun.counts;
            const processed = categoryRun.total - c.pending - c.active;
            const running = categoryRun.status === "running";
            return (
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-white/5 px-3 py-2 text-[12.5px]">
                <span className="font-bold">
                  Categoria {categoryLabel(categoryRun.category)}
                </span>
                <span className="flex-1 text-[var(--dim)]">
                  {processed} de {categoryRun.total} concluídas
                  {c.active > 0 && <> · {c.active} instalando agora</>}
                  {c.pending > 0 && <> · {c.pending} na fila</>}
                  {!running &&
                    (categoryRun.status === "cancelled"
                      ? " · instalação cancelada"
                      : " · instalação concluída")}
                </span>
                {running ? (
                  <button
                    type="button"
                    disabled={cancellingCategory}
                    onClick={onCancelCategory}
                    aria-label={`Cancelar a instalação da categoria ${categoryLabel(categoryRun.category)}`}
                    className="flex min-h-8 items-center gap-1.5 rounded-lg bg-red-500/15 px-2.5 text-[12px] font-bold text-red-300 transition hover:bg-red-500/25 disabled:opacity-50"
                  >
                    <Icon d={I.x} size={13} />
                    {cancellingCategory ? "Cancelando…" : "Cancelar"}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onDismissCategory}
                    aria-label="Fechar a linha da categoria"
                    className="flex min-h-8 items-center gap-1.5 rounded-lg bg-white/7 px-2.5 text-[12px] font-semibold text-[var(--dim)] transition hover:text-[var(--text)]"
                  >
                    <Icon d={I.x} size={13} />
                    Fechar
                  </button>
                )}
              </div>
            );
          })()}

        {/* Abas da lista ÚNICA: os mesmos jobs, filtrados — nunca
            seções separadas repetindo os mesmos itens. A aba Bloqueadas
            é a antiga "Aguardando sua autorização": cada linha traz
            nome, motivo e o botão individual de autorizar. */}
        <div
          className="mt-3.5 flex flex-wrap gap-1.5"
          role="group"
          aria-label="Filtrar a lista de trabalhos"
        >
          {(
            [
              { key: "all", label: "Todos", count: allJobs.length },
              { key: "installing", label: "Instalando", count: installing.length },
              { key: "queued", label: "Na fila", count: queued.length },
              { key: "blocked", label: "Bloqueadas", count: blocked.length },
              { key: "done", label: "Concluídas", count: doneJobs.length },
            ] as { key: PanelTab; label: string; count: number }[]
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`min-h-9 rounded-full px-3 text-[12.5px] font-semibold transition ${
                tab === t.key
                  ? "bg-[var(--accent)] text-white"
                  : "bg-white/7 text-[var(--dim)] hover:text-[var(--text)]"
              }`}
            >
              {t.label} ({t.count})
            </button>
          ))}
        </div>

        {visibleJobs.length > 0 ? (
          <ul className="mt-2.5 max-h-[55vh] space-y-2.5 overflow-y-auto pr-1">
            {visibleJobs.map(jobRow)}
          </ul>
        ) : (
          <p className="mt-2.5 text-[12.5px] leading-relaxed text-[var(--dim)]">
            {tab === "blocked"
              ? "Nenhuma instalação bloqueada aguardando autorização agora."
              : tab === "installing"
                ? "Nada instalando neste momento."
                : tab === "queued"
                  ? "A fila está vazia agora."
                  : tab === "done"
                    ? "Nenhum trabalho concluído por aqui ainda."
                    : "Nenhum trabalho por aqui agora — as instalações que você pedir aparecem nesta lista."}
          </p>
        )}

        <p className="mt-3 text-[12px] leading-relaxed text-[var(--dim)]">
          A instalação começou no seu clique e vai até o fim sozinha, sem pedir
          aprovação: baixando, copiando e conferindo os arquivos. Pode fechar
          este painel e continuar navegando — o botão violeta no topo mostra a
          contagem e a porcentagem geral em texto.
        </p>
      </div>
    </div>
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
  const queryClient = useQueryClient();
  // A aba persiste (localStorage + URL): fechar e voltar cai na mesma
  // página. Jobs ativos NÃO persistem — eles vêm do banco (listInstallPanel).
  const [tab, setTab] = useState<"install" | "uninstall">(() => {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get("tab");
      if (fromUrl === "uninstall" || fromUrl === "install") return fromUrl;
      return window.localStorage.getItem("ghost-toolbox:tab") === "uninstall"
        ? "uninstall"
        : "install";
    } catch {
      return "install";
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem("ghost-toolbox:tab", tab);
      const p = new URLSearchParams(window.location.search);
      if (tab === "uninstall") p.set("tab", "uninstall");
      else p.delete("tab");
      const qs = p.toString();
      window.history.replaceState(
        null,
        "",
        qs ? `?${qs}` : window.location.pathname,
      );
    } catch {
      /* iframe sem acesso ao histórico: a aba segue só no localStorage */
    }
  }, [tab]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelNotice, setPanelNotice] = useState<PanelNotice | null>(null);

  // Esc fecha o painel ao vivo (o Esc dos modais/busca é tratado na
  // página do catálogo, que tem prioridade por fechar o detalhe antes).
  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPanelOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panelOpen]);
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

  // Detecção de skills já instaladas neste perfil (2026-12-08): o estado
  // vem do banco (getDetectionStatus). Na PRIMEIRA abertura (status
  // "never"), o app dispara a detecção sozinho, uma vez — a varredura só
  // marca o que já existe em ~/workspace/custom-skills/, sem instalar,
  // desinstalar ou baixar nada. Depois, o botão "Detectar instaladas" da
  // faixa de resumo roda de novo quando o dono quiser. Enquanto roda,
  // esta consulta acompanha de 3 em 3s até o resumo chegar.
  const detection = useQuery({
    queryKey: ["detection"],
    queryFn: () => api.getDetectionStatus({}),
    refetchInterval: (query) =>
      query.state.data?.status === "running" ? 3000 : false,
  });
  const [detecting, setDetecting] = useState(false);
  const detectingRef = useRef(false);
  const [detectionNotice, setDetectionNotice] = useState<string | null>(null);

  const runDetection = async (automatic: boolean) => {
    if (detectingRef.current) return;
    detectingRef.current = true;
    setDetecting(true);
    try {
      const res = await callWithBusyRetry(
        async () => await api.detectInstalled({}),
        () => {
          if (!automatic) {
            setDetectionNotice(
              "O app está ocupado agora — a detecção entrou na fila e tenta de novo sozinha.",
            );
          }
        },
      );
      if (res.started || res.alreadyRunning) {
        setDetectionNotice(null);
      } else {
        setDetectionNotice(
          "Não foi possível iniciar a detecção agora. Toque em “Detectar instaladas” para tentar de novo.",
        );
      }
      void queryClient.invalidateQueries({ queryKey: ["detection"] });
    } catch (err) {
      if (!automatic) {
        setDetectionNotice(
          `Não foi possível iniciar a detecção: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    } finally {
      detectingRef.current = false;
      setDetecting(false);
    }
  };

  // Primeira abertura neste perfil: dispara a detecção uma única vez,
  // assim que o status chega do servidor dizendo que ela nunca rodou.
  const autoDetectTriedRef = useRef(false);
  useEffect(() => {
    if (autoDetectTriedRef.current) return;
    if (detection.data?.status === "never") {
      autoDetectTriedRef.current = true;
      void runDetection(true);
    }
    // runDetection é estável o bastante para esta finalidade (guarda por ref).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detection.data?.status]);

  // Painel de instalações ao vivo: TODOS os jobs ativos (sem a janela dos
  // 30 recentes do listJobs), o progresso geral da pílula do cabeçalho e
  // os últimos concluídos/bloqueados. Polling de 2s só com o painel
  // aberto ou com instalação em andamento; parado e fechado, quem
  // atualiza são as invalidações das mutações e o retorno das tarefas.
  const panel = useQuery({
    queryKey: ["install-panel"],
    queryFn: () => api.listInstallPanel({ finishedLimit: 20 }),
    refetchInterval: (query) =>
      panelOpen || (query.state.data?.activeCount ?? 0) > 0 ? 2000 : false,
  });
  const pillCount = panel.data?.activeCount ?? overview.data?.activeJobs ?? 0;
  const pillOverall = panel.data?.overallProgress ?? null;

  // Linha compacta da categoria dentro do painel: a MESMA consulta
  // ["category-install"] da página do catálogo (cache compartilhado) —
  // o painel só mostra a linha de resumo e o cancelar; os jobs da
  // categoria já estão na lista única do painel.
  const categoryRunQuery = useQuery({
    queryKey: ["category-install"],
    queryFn: () => api.getCategoryInstall({}),
    refetchInterval: (query) =>
      query.state.data?.run?.status === "running" ? 4000 : false,
  });
  const categoryRun = categoryRunQuery.data?.run ?? null;
  const [dismissedRunId, setDismissedRunId] = useState<number | null>(null);
  const cancelCategoryFromPanel = useMutation({
    mutationFn: async (runId: number) =>
      await api.cancelCategoryInstall({ runId }),
    onSuccess: (res) => {
      setPanelNotice({
        tone: "ok",
        text: `Instalação da categoria ${categoryLabel(res.run.category)} cancelada. O que já foi instalado continua instalado; o resumo fica na linha da categoria, aqui no painel.`,
      });
      void queryClient.invalidateQueries({ queryKey: ["category-install"] });
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["install-panel"] });
      void queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (err) =>
      setPanelNotice({
        tone: "error",
        text: `Não foi possível cancelar a categoria: ${err.message}`,
      }),
  });

  // Autorizar a partir do painel (mesma ação authorizeInstall dos
  // cards): estado POR JOB — um conjunto de ids em andamento e a última
  // observação de cada job — para um clique nunca travar os botões dos
  // outros jobs em "Autorizando…" (foi o que o print mostrou). E com
  // repetição automática quando o app responde "ocupado": a chamada
  // entra na fila de tentativas (callWithBusyRetry) com o aviso na
  // própria linha do job; se falhar de vez, o botão volta ao normal com
  // o motivo escrito embaixo dele.
  const [authorizingIds, setAuthorizingIds] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const authorizingIdsRef = useRef<Set<number>>(new Set());
  const [authorizeJobNotes, setAuthorizeJobNotes] = useState<
    ReadonlyMap<number, { text: string; error: boolean }>
  >(new Map());
  const [authorizingAll, setAuthorizingAll] = useState(false);
  const authorizingAllRef = useRef(false);

  const setAuthorizeJobNote = (
    jobId: number,
    note: { text: string; error: boolean } | null,
  ) => {
    setAuthorizeJobNotes((prev) => {
      const next = new Map(prev);
      if (note) next.set(jobId, note);
      else next.delete(jobId);
      return next;
    });
  };

  const invalidateAfterAuthorize = () => {
    void queryClient.invalidateQueries({ queryKey: ["install-panel"] });
    void queryClient.invalidateQueries({ queryKey: ["jobs"] });
    void queryClient.invalidateQueries({ queryKey: ["overview"] });
    void queryClient.invalidateQueries({ queryKey: ["category-install"] });
  };

  const authorizeFromPanel = async (jobId: number, name: string) => {
    if (authorizingIdsRef.current.has(jobId)) return;
    authorizingIdsRef.current.add(jobId);
    setAuthorizingIds(new Set(authorizingIdsRef.current));
    setAuthorizeJobNote(jobId, null);
    try {
      const res = await callWithBusyRetry(
        async () => {
          try {
            return await api.authorizeInstall({ jobId });
          } catch (err) {
            // Uma tentativa anterior pode ter gravado a autorização
            // mesmo com a resposta perdida no caminho: "já autorizou"
            // é sucesso, não erro.
            if (err instanceof Error && err.message.includes("já autorizou")) {
              return {
                ok: true as const,
                skillName: name,
                authorizedAt: new Date().toISOString(),
                newJobId: 0,
                taskStarted: true,
              };
            }
            throw err;
          }
        },
        (nextAttempt, totalAttempts) =>
          setAuthorizeJobNote(jobId, {
            text: `O app está ocupado agora — a autorização entrou na fila e tenta de novo sozinha (tentativa ${nextAttempt} de ${totalAttempts}).`,
            error: false,
          }),
      );
      setPanelNotice({
        tone: "ok",
        text: res.taskStarted
          ? `Autorização de ${res.skillName} registrada em ${formatDateTime(res.authorizedAt)} — a nova tentativa já entrou na lista do painel.`
          : `Autorização de ${res.skillName} registrada em ${formatDateTime(res.authorizedAt)}, mas a nova tentativa não começou agora — toque em Instalar no card da skill para tentar de novo.`,
      });
      setAuthorizeJobNote(jobId, null);
      invalidateAfterAuthorize();
    } catch (err) {
      setAuthorizeJobNote(jobId, {
        text: `Não foi possível autorizar: ${err instanceof Error ? err.message : String(err)}`,
        error: true,
      });
    } finally {
      authorizingIdsRef.current.delete(jobId);
      setAuthorizingIds(new Set(authorizingIdsRef.current));
    }
  };

  // Autorizar TODAS a partir do painel (ação authorizeAll): um clique
  // registra a autorização de cada bloqueada aguardando e dispara as
  // novas tentativas juntas, cada uma com a revisão de conteúdo. Com o
  // app ocupado, a chamada NÃO falha na tela: entra na fila de
  // tentativas automáticas com o aviso no painel (correção do erro
  // "The app is busy right now" do print). O resumo real (quantas
  // entraram, quantas ficaram de fora e por quê) aparece no painel.
  const authorizeAllFromPanel = async () => {
    if (authorizingAllRef.current) return;
    authorizingAllRef.current = true;
    setAuthorizingAll(true);
    try {
      const res = await callWithBusyRetry(
        async () => await api.authorizeAll({}),
        (nextAttempt, totalAttempts) =>
          setPanelNotice({
            tone: "busy",
            text: `O app está ocupado com muitas instalações rodando — o "Autorizar todas" entrou na fila e tenta de novo sozinho (tentativa ${nextAttempt} de ${totalAttempts}). Não precisa clicar de novo.`,
          }),
      );
      const skippedNote =
        res.skipped.length > 0
          ? ` Ficaram de fora: ${res.skipped.map((s) => `${s.skillName} (${s.reason})`).join("; ")}.`
          : "";
      if (res.authorizedCount === 0) {
        setPanelNotice({
          tone: "ok",
          text: `Nenhuma autorização nova foi registrada.${skippedNote}`,
        });
      } else if (res.taskStarted) {
        setPanelNotice({
          tone: "ok",
          text: `${res.authorizedCount} ${res.authorizedCount === 1 ? "autorização registrada" : "autorizações registradas"} — as novas tentativas já entraram na lista do painel, cada uma com a revisão de conteúdo antes de instalar.${skippedNote}`,
        });
      } else {
        setPanelNotice({
          tone: "ok",
          text: `${res.authorizedCount} ${res.authorizedCount === 1 ? "autorização registrada" : "autorizações registradas"}, mas as novas tentativas não começaram agora — toque em Instalar no card de cada skill para tentar de novo.${skippedNote}`,
        });
      }
      invalidateAfterAuthorize();
    } catch (err) {
      setPanelNotice({
        tone: "error",
        text: `Não foi possível autorizar todas: o app continuou ocupado depois das tentativas automáticas (${err instanceof Error ? err.message : String(err)}). Nada foi perdido — as bloqueadas continuam na aba Bloqueadas deste painel; toque em "Autorizar todas" para tentar de novo.`,
      });
    } finally {
      authorizingAllRef.current = false;
      setAuthorizingAll(false);
    }
  };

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
                  <strong className="text-violet-300">{nf.format(overview.data.autoCount)}</strong>{" "}
                  automáticas
                </span>
                {pillCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setPanelOpen((open) => !open)}
                    aria-expanded={panelOpen}
                    aria-label={`Painel de instalações em tempo real: ${pillCount} em andamento${pillOverall != null ? `, ${pillOverall}% no geral` : ""}. Toque para ${panelOpen ? "fechar" : "abrir"} o painel.`}
                    className="inline-flex min-h-9 items-center gap-2 rounded-full bg-violet-400/12 px-3 text-[12.5px] font-bold text-violet-300 ring-1 ring-violet-300/35 transition hover:bg-violet-400/20"
                  >
                    <Icon d={I.clock} size={13} />
                    {pillCount} instalando
                    {/* SÓ TEXTO aqui dentro (regra do dono, 2026-12-08
                        19:59): a ÚNICA barra de progresso do app é a
                        barra geral do painel "Instalações em tempo real".
                        A pílula mostra a contagem e a % em texto — a
                        mini-barra que vivia aqui foi removida. */}
                    {pillOverall != null && <span className="mono">{pillOverall}%</span>}
                    <Icon d={panelOpen ? I.chevU : I.chevD} size={13} />
                  </button>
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
                    ? "bg-[var(--accent)] text-[var(--on-accent)] shadow"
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
                    ? "bg-[var(--accent)] text-[var(--on-accent)] shadow"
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

      {/* Faixa da detecção de instaladas: resumo da última varredura do
          perfil + botão para rodar de novo. A detecção só marca o que já
          existe em ~/workspace/custom-skills/ — não instala nem remove
          nada. Some apenas enquanto o status nem carregou. */}
      {detection.data && (
        <div className="mx-auto w-full max-w-[1440px] px-3 pt-3 sm:px-5">
          <div
            className="glass flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl px-4 py-2.5 text-[13px]"
            role="status"
          >
            {detection.data.status === "running" || detecting ? (
              <span className="inline-flex items-center gap-2 text-violet-300">
                <Icon d={I.search} size={14} />
                Detectando as skills já instaladas no seu perfil…
              </span>
            ) : detection.data.status === "done" ? (
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="inline-flex items-center gap-2 font-semibold text-emerald-300">
                  <Icon d={I.check} size={14} />
                  {nf.format(detection.data.detectedCount ?? 0)}{" "}
                  {(detection.data.detectedCount ?? 0) === 1
                    ? "skill já instalada detectada"
                    : "skills já instaladas detectadas"}{" "}
                  no seu perfil
                </span>
                {(detection.data.outsideCatalogCount ?? 0) > 0 && (
                  <span className="text-[var(--dim)]">
                    · mais {nf.format(detection.data.outsideCatalogCount ?? 0)}{" "}
                    fora do catálogo, na página Instaladas
                  </span>
                )}
                {detection.data.lastRunAt && (
                  <span className="text-[var(--dim)]">
                    · detecção de {formatDateTime(detection.data.lastRunAt)}
                  </span>
                )}
              </span>
            ) : detection.data.status === "failed" ? (
              <span className="inline-flex items-center gap-2 text-red-300">
                <Icon d={I.alert} size={14} />
                {detection.data.note ??
                  "A última detecção não terminou. Toque em Detectar instaladas para tentar de novo."}
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 text-[var(--dim)]">
                <Icon d={I.search} size={14} />
                Procurando as skills que você já tem instaladas neste perfil…
              </span>
            )}
            {detectionNotice && (
              <span className="text-red-300">{detectionNotice}</span>
            )}
            <button
              type="button"
              onClick={() => void runDetection(false)}
              disabled={detecting || detection.data.status === "running"}
              aria-label="Detectar instaladas: varrer de novo as pastas de skills deste perfil e marcar no catálogo o que já está instalado"
              className="ml-auto inline-flex min-h-8 items-center gap-2 rounded-lg bg-white/6 px-3 text-[12.5px] font-semibold text-[var(--text)] ring-1 ring-white/12 transition hover:bg-white/10 disabled:cursor-wait disabled:opacity-60"
            >
              <Icon d={I.search} size={13} />
              {detecting || detection.data.status === "running"
                ? "Detectando…"
                : "Detectar instaladas"}
            </button>
          </div>
        </div>
      )}

      {panelOpen &&
        (panel.data ? (
          <InstallLivePanel
            data={panel.data}
            notice={panelNotice}
            onClose={() => setPanelOpen(false)}
            authorizingIds={authorizingIds}
            authorizeJobNotes={authorizeJobNotes}
            onAuthorize={(jobId, name) => void authorizeFromPanel(jobId, name)}
            authorizingAll={authorizingAll}
            onAuthorizeAll={() => void authorizeAllFromPanel()}
            categoryRun={
              categoryRun && categoryRun.id !== dismissedRunId
                ? categoryRun
                : null
            }
            cancellingCategory={cancelCategoryFromPanel.isPending}
            onCancelCategory={() => {
              if (categoryRun) cancelCategoryFromPanel.mutate(categoryRun.id);
            }}
            onDismissCategory={() => {
              if (categoryRun) setDismissedRunId(categoryRun.id);
            }}
          />
        ) : (
          <div className="mx-auto w-full max-w-[1440px] px-3 pt-3 sm:px-5">
            <div
              className="glass rounded-2xl px-4 py-3.5 text-[13px] text-[var(--dim)]"
              role="status"
            >
              Carregando o painel de instalações…
            </div>
          </div>
        ))}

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

// ---------------------------------------------------------------------------
// Persistência da página do catálogo (top 5, item 2): busca, filtro,
// categoria, ordenação, página e seleção sobrevivem a fechar e voltar —
// guardados em localStorage e espelhados na URL (URL tem prioridade ao
// abrir). Jobs ativos NÃO entram aqui: eles vêm do banco, via
// listInstallPanel.
// ---------------------------------------------------------------------------

type SelEntry = { id: number; name: string };

const CATALOG_LS_KEY = "ghost-toolbox:catalog:v1";

type CatalogPersisted = {
  searchInput: string;
  category: string;
  filter: CatalogFilter;
  sort: "name" | "category";
  page: number;
  selected: SelEntry[];
};

function loadCatalogPersisted(): CatalogPersisted {
  let stored: Partial<CatalogPersisted> = {};
  try {
    const raw = window.localStorage.getItem(CATALOG_LS_KEY);
    if (raw) stored = JSON.parse(raw) as Partial<CatalogPersisted>;
  } catch {
    stored = {};
  }
  let params: URLSearchParams | null = null;
  try {
    params = new URLSearchParams(window.location.search);
  } catch {
    params = null;
  }
  const filters: CatalogFilter[] = [
    "all",
    "not_installed",
    "installed",
    "recommended",
    "blocked",
    "hidden",
  ];
  const urlFilter = params?.get("filter") ?? null;
  const urlSort = params?.get("sort") ?? null;
  const urlPage = Number(params?.get("page") ?? "");
  const selectedRaw = Array.isArray(stored.selected) ? stored.selected : [];
  return {
    searchInput:
      params?.get("q") ??
      (typeof stored.searchInput === "string" ? stored.searchInput : ""),
    category:
      params?.get("cat") ??
      (typeof stored.category === "string" ? stored.category : ""),
    filter:
      urlFilter && filters.includes(urlFilter as CatalogFilter)
        ? (urlFilter as CatalogFilter)
        : stored.filter && filters.includes(stored.filter)
          ? stored.filter
          : "all",
    sort:
      urlSort === "category" || urlSort === "name"
        ? urlSort
        : stored.sort === "category"
          ? "category"
          : "name",
    page:
      Number.isFinite(urlPage) && urlPage >= 1
        ? Math.floor(urlPage)
        : typeof stored.page === "number" && stored.page >= 1
          ? Math.floor(stored.page)
          : 1,
    selected: selectedRaw.filter(
      (s): s is SelEntry =>
        typeof s?.id === "number" && typeof s?.name === "string",
    ),
  };
}

function CatalogPage({ onGoInstalled }: { onGoInstalled: () => void }) {
  const queryClient = useQueryClient();
  const [persisted] = useState<CatalogPersisted>(() => loadCatalogPersisted());
  const [searchInput, setSearchInput] = useState(persisted.searchInput);
  const [search, setSearch] = useState(persisted.searchInput.trim());
  const [category, setCategory] = useState(persisted.category);
  const [filter, setFilter] = useState<CatalogFilter>(persisted.filter);
  const [sort, setSort] = useState<"name" | "category">(persisted.sort);
  const [page, setPage] = useState(persisted.page);
  const [selected, setSelected] = useState<Map<number, SelEntry>>(
    () => new Map(persisted.selected.map((s) => [s.id, s])),
  );
  // Estado otimista do botão Instalar (top 5, item 1): ids que acabaram
  // de ser clicados e ainda não têm o estado real do job no card.
  const [startingIds, setStartingIds] = useState<Set<number>>(new Set());
  const [startErrors, setStartErrors] = useState<Map<number, string>>(
    new Map(),
  );
  const [showShortcuts, setShowShortcuts] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const startingRef = useRef<Set<number>>(new Set());
  const [detailId, setDetailId] = useState<number | null>(null);
  const [confirmCategory, setConfirmCategory] = useState<{
    category: string;
    installable: number;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounce da busca — a primeira execução é pulada de propósito: a
  // busca e a página restauradas (localStorage/URL) já nascem certas e
  // não podem ser resetadas para a página 1 ao montar.
  const searchMountRef = useRef(true);
  useEffect(() => {
    if (searchMountRef.current) {
      searchMountRef.current = false;
      return;
    }
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  // Persiste busca/filtros/ordenação/categoria/página/seleção a cada
  // mudança (localStorage + URL). Jobs ativos nunca entram aqui.
  useEffect(() => {
    const data: CatalogPersisted = {
      searchInput,
      category,
      filter,
      sort,
      page,
      selected: [...selected.values()],
    };
    try {
      window.localStorage.setItem(CATALOG_LS_KEY, JSON.stringify(data));
    } catch {
      /* sem localStorage: a URL ainda guarda o estado */
    }
    try {
      const p = new URLSearchParams(window.location.search);
      if (searchInput.trim()) p.set("q", searchInput.trim());
      else p.delete("q");
      if (category) p.set("cat", category);
      else p.delete("cat");
      if (filter !== "all") p.set("filter", filter);
      else p.delete("filter");
      if (sort !== "name") p.set("sort", sort);
      else p.delete("sort");
      if (page > 1) p.set("page", String(page));
      else p.delete("page");
      const qs = p.toString();
      window.history.replaceState(
        null,
        "",
        qs ? `?${qs}` : window.location.pathname,
      );
    } catch {
      /* iframe sem acesso ao histórico: fica só o localStorage */
    }
  }, [searchInput, category, filter, sort, page, selected]);

  const hasActiveFilters =
    searchInput.trim() !== "" ||
    category !== "" ||
    filter !== "all" ||
    sort !== "name";
  const clearFilters = () => {
    setSearchInput("");
    setSearch("");
    setCategory("");
    setFilter("all");
    setSort("name");
    setPage(1);
  };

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

  // Trabalhos: a MESMA consulta do painel ao vivo do cabeçalho
  // (["install-panel"], compartilhada com o App) — TODOS os ativos, um
  // por skill, com a posição na fila. Ela NÃO rende lista nenhuma aqui:
  // o único log é o painel do topo; esta consulta alimenta só o reparo
  // pontual dos cards (a contagem bate com a pílula do cabeçalho porque
  // é a mesma fonte). Polling de 2s só enquanto há trabalho ativo;
  // parado, nada de refetch.
  const panel = useQuery({
    queryKey: ["install-panel"],
    queryFn: () => api.listInstallPanel({ finishedLimit: 20 }),
    refetchInterval: (query) =>
      (query.state.data?.activeCount ?? 0) > 0 ? 2000 : false,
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

  const catalog = useQuery({
    queryKey: ["catalog", { search, category, filter, sort, page }],
    queryFn: () => api.listCatalog({ search, category, filter, sort, page }),
    // Mostra a página anterior enquanto a próxima carrega (sem grade
    // piscando para o esqueleto a cada troca de página/filtro).
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    // SEM polling e SEM invalidação durante a instalação (top 5, item
    // 3): quem mantém os cards atualizados é o reparo pontual a partir
    // do painel ao vivo (effect abaixo) — a grade não se refaz, o
    // scroll e a seleção não se movem.
  });
  // Tradução dos trechos em segundo plano: a grade nunca espera por ela.
  useWarmTranslations(catalog.data?.items ?? [], "catalog");

  // Reparo pontual dos cards (top 5, item 3): quando o painel ao vivo
  // muda, só os cards das skills com job novo são atualizados no cache
  // do catálogo — a grade NÃO é refeita nem invalidada durante a
  // instalação, e o scroll/seleção ficam onde estavam.
  useEffect(() => {
    if (!panel.data) return;
    const byCat = new Map<number, JobItem>();
    for (const j of [...panel.data.active, ...panel.data.finished]) {
      if (j.kind !== "install" || j.catalogId == null) continue;
      const prev = byCat.get(j.catalogId);
      if (!prev || j.id > prev.id) byCat.set(j.catalogId, j);
    }
    if (byCat.size === 0) return;
    queryClient.setQueriesData<ApiResponse<typeof api, "listCatalog">>(
      { queryKey: ["catalog"] },
      (old) => {
        if (!old) return old;
        let changed = false;
        const items = old.items.map((it) => {
          const j = byCat.get(it.id);
          if (!j) return it;
          changed = true;
          return {
            ...it,
            installed: j.status === "done" ? true : it.installed,
            jobStatus: j.status,
            jobStep: j.step,
            jobProgress: j.progress,
            jobId: j.id,
            jobNote: j.note,
            jobAuthorizedAt: j.authorizedAt ?? it.jobAuthorizedAt,
            canAuthorize: j.canAuthorize,
            jobQueuePosition: j.queuePosition,
          };
        });
        return changed ? { ...old, items } : old;
      },
    );
  }, [panel.data, queryClient]);

  // Quando trabalhos concluem (a contagem de ativos cai), só os
  // CONTADORES atualizam — overview e categorias — sem refazer a grade.
  const prevActiveCountRef = useRef<number | null>(null);
  useEffect(() => {
    const count = panel.data?.activeCount;
    if (count == null) return;
    if (
      prevActiveCountRef.current != null &&
      count < prevActiveCountRef.current
    ) {
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["categories"] });
    }
    prevActiveCountRef.current = count;
  }, [panel.data?.activeCount, queryClient]);

  // O estado otimista "Iniciando…" sai do card quando o estado real do
  // job aparece nele (via reparo pontual acima ou refetch da grade).
  useEffect(() => {
    if (!catalog.data) return;
    setStartingIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set(prev);
      let changed = false;
      for (const it of catalog.data.items) {
        if (
          next.has(it.id) &&
          (it.jobStatus === "queued" ||
            it.jobStatus === "installing" ||
            it.installed)
        ) {
          next.delete(it.id);
          startingRef.current.delete(it.id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [catalog.data]);

  const installMutation = useMutation({
    mutationFn: async (vars: { entries: SelEntry[]; fromSelection: boolean }) => {
      // requestInstall aceita até 30 ids por chamada: o lote anda em
      // grupos de 30, um grupo por vez, todos na mesma fila de jobs —
      // e só porque o dono clicou (nada de retomada automática).
      const queued: { jobId: number; name: string }[] = [];
      const skipped: { name: string; reason: string }[] = [];
      let taskStarted = false;
      for (let i = 0; i < vars.entries.length; i += 30) {
        const chunk = vars.entries.slice(i, i + 30);
        const res = await api.requestInstall({
          catalogIds: chunk.map((e) => e.id),
        });
        queued.push(...res.queued);
        skipped.push(...res.skipped);
        taskStarted = taskStarted || res.taskStarted;
      }
      return { queued, skipped, taskStarted };
    },
    onSuccess: (res, vars) => {
      const parts: string[] = [];
      if (res.queued.length) {
        parts.push(
          res.taskStarted
            ? `Instalação de ${res.queued.length} skill(s) começou agora — acompanhe cada etapa no painel de instalações ao vivo, pelo botão violeta “instalando” no topo da tela.`
            : `Não foi possível iniciar a instalação de ${res.queued.length} skill(s) agora — veja o motivo no painel de instalações ao vivo (botão violeta no topo) e tente de novo.`,
        );
      }
      for (const s of res.skipped) parts.push(`${s.name}: ${s.reason}.`);
      showNotice(parts.join(" ") || "Nada para instalar.");
      if (vars.fromSelection) setSelected(new Map());
      // Estado otimista: quem entrou na fila segue "Iniciando…" até o
      // estado real aparecer no card (reparo pontual do painel, com
      // teto de segurança de 20s); quem foi pulado volta a "Instalar"
      // com o motivo no card.
      const queuedNames = new Set(res.queued.map((q) => q.name));
      const skippedByName = new Map(res.skipped.map((s) => [s.name, s.reason]));
      const stillStarting: number[] = [];
      setStartingIds((prev) => {
        const next = new Set(prev);
        for (const e of vars.entries) {
          if (queuedNames.has(e.name)) {
            stillStarting.push(e.id);
            continue;
          }
          next.delete(e.id);
          startingRef.current.delete(e.id);
        }
        return next;
      });
      setStartErrors((prev) => {
        const next = new Map(prev);
        for (const e of vars.entries) {
          const reason = skippedByName.get(e.name);
          if (reason && !queuedNames.has(e.name)) next.set(e.id, reason);
        }
        return next;
      });
      if (stillStarting.length > 0) {
        const ids = [...stillStarting];
        setTimeout(() => {
          setStartingIds((prev) => {
            const next = new Set(prev);
            for (const id of ids) {
              next.delete(id);
              startingRef.current.delete(id);
            }
            return next;
          });
        }, 20000);
      }
      // Sem invalidar o catálogo: os cards se atualizam pelo reparo
      // pontual do painel ao vivo; aqui só os contadores e o painel.
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["install-panel"] });
    },
    onError: (err, vars) => {
      // Falhou antes de qualquer report: os cards voltam a "Instalar"
      // com o motivo.
      setStartingIds((prev) => {
        const next = new Set(prev);
        for (const e of vars.entries) {
          next.delete(e.id);
          startingRef.current.delete(e.id);
        }
        return next;
      });
      setStartErrors((prev) => {
        const next = new Map(prev);
        for (const e of vars.entries) next.set(e.id, err.message);
        return next;
      });
      showNotice(`Não foi possível pedir a instalação: ${err.message}`);
    },
  });

  // Instalar responde no pointer-down (top 5, item 1): o card vira
  // "Iniciando…" + selo "na fila" NA HORA, sem esperar o poll de 2s nem
  // a resposta da ação. O primeiro report da tarefa troca o otimista
  // pelo estado real (baixando/copiando/conferindo). A guarda por ref
  // impede disparo duplo (pointer-down + click do mesmo gesto).
  const beginInstall = (entries: SelEntry[], fromSelection = false) => {
    const fresh = entries.filter((e) => !startingRef.current.has(e.id));
    if (fresh.length === 0) return;
    for (const e of fresh) startingRef.current.add(e.id);
    setStartingIds((prev) => new Set([...prev, ...fresh.map((e) => e.id)]));
    setStartErrors((prev) => {
      if (fresh.every((e) => !prev.has(e.id))) return prev;
      const next = new Map(prev);
      for (const e of fresh) next.delete(e.id);
      return next;
    });
    installMutation.mutate({ entries: fresh, fromSelection });
  };

  // "Selecionar todas do filtro (N)": busca TODOS os ids que casam com
  // busca/filtros atuais (ação listCatalogIds, sem paginação) e
  // seleciona os que dá para instalar — já instaladas e bloqueadas do
  // catálogo ficam de fora, como no checkbox de cada card.
  const selectAllMutation = useMutation({
    mutationFn: async () =>
      await api.listCatalogIds({ search, category, filter, sort }),
    onSuccess: (res) => {
      const selectable = res.items.filter((i) => !i.installed && !i.blocked);
      setSelected(
        new Map(selectable.map((i) => [i.id, { id: i.id, name: i.name }])),
      );
      showNotice(
        selectable.length === res.items.length
          ? `${nf.format(selectable.length)} skills do filtro selecionadas.`
          : `${nf.format(selectable.length)} de ${nf.format(res.items.length)} skills do filtro selecionadas — as já instaladas e as bloqueadas do catálogo ficaram de fora.`,
      );
    },
    onError: (err) =>
      showNotice(`Não foi possível selecionar todas do filtro: ${err.message}`),
  });

  // "Ocultar selecionadas" da barra de lote: uma chamada só para todas
  // (ação setSkillsHidden) — ocultar não desinstala nada.
  const bulkHideMutation = useMutation({
    mutationFn: async (ids: number[]) =>
      await api.setSkillsHidden({ ids, hidden: true }),
    onSuccess: (res) => {
      showNotice(
        `${nf.format(res.updated)} skill(s) ocultadas — saíram da lista de instalar e continuam instaladas, se já estavam. Para desfazer, use o filtro “Ocultas”.`,
      );
      setSelected(new Map());
      void queryClient.invalidateQueries({ queryKey: ["catalog"] });
      void queryClient.invalidateQueries({ queryKey: ["categories"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
    onError: (err) =>
      showNotice(`Não foi possível ocultar as selecionadas: ${err.message}`),
  });

  // Autorizar pelos cards/detalhe: estado POR JOB (conjunto de ids em
  // andamento) — um clique não trava os botões das outras skills — e
  // repetição automática quando o app responde "ocupado"
  // (callWithBusyRetry), igual ao painel. Ao terminar (sucesso ou
  // falha), o id sai do conjunto e o botão volta ao estado real.
  const [authorizingIds, setAuthorizingIds] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const authorizeMutation = useMutation({
    mutationFn: async (args: { jobId: number; name: string }) => {
      try {
        return await callWithBusyRetry(() =>
          api.authorizeInstall({ jobId: args.jobId }),
        );
      } catch (err) {
        // Uma tentativa anterior pode ter gravado a autorização mesmo
        // com a resposta perdida no caminho: "já autorizou" é sucesso.
        if (err instanceof Error && err.message.includes("já autorizou")) {
          return {
            ok: true as const,
            skillName: args.name,
            authorizedAt: new Date().toISOString(),
            newJobId: 0,
            taskStarted: true,
          };
        }
        throw err;
      }
    },
    onMutate: (args) =>
      setAuthorizingIds((prev) => new Set(prev).add(args.jobId)),
    onSettled: (_res, _err, args) =>
      setAuthorizingIds((prev) => {
        const next = new Set(prev);
        next.delete(args.jobId);
        return next;
      }),
    onSuccess: (res) => {
      showNotice(
        res.taskStarted
          ? `Autorização de ${res.skillName} registrada em ${formatDateTime(res.authorizedAt)}. A nova tentativa começou agora, com revisão do conteúdo no upstream — acompanhe cada etapa no painel de instalações ao vivo (botão violeta no topo). Se o conteúdo for inseguro de verdade, ela volta a ficar bloqueada, com o motivo.`
          : `Autorização de ${res.skillName} registrada em ${formatDateTime(res.authorizedAt)}, mas a nova tentativa não começou agora — toque em Instalar para tentar de novo.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["install-panel"] });
      void queryClient.invalidateQueries({ queryKey: ["skill-detail"] });
    },
    onError: (err) => showNotice(`Não foi possível autorizar: ${err.message}`),
  });

  const startCategoryMutation = useMutation({
    mutationFn: async (cat: string) => await api.startCategoryInstall({ category: cat }),
    onSuccess: (res) => {
      setConfirmCategory(null);
      showNotice(
        `Instalação da categoria ${categoryLabel(res.run.category)} começou agora: ${res.run.counts.pending + res.run.counts.active} skill(s) na fila, uma por vez — acompanhe tudo no painel único de instalações, pelo botão violeta "instalando" no topo da tela (a categoria aparece lá numa linha de resumo). Já instaladas, ocultas e bloqueadas do catálogo foram puladas e aparecem no resumo.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["category-install"] });
      void queryClient.invalidateQueries({ queryKey: ["jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["install-panel"] });
      void queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (err) => {
      setConfirmCategory(null);
      showNotice(`Não foi possível começar a instalação da categoria: ${err.message}`);
    },
  });

  // Quando a fila da categoria fecha um item, os selos dos cards mudam
  // pelo reparo pontual do painel ao vivo (os jobs da categoria são jobs
  // normais); ao terminar a run, só os contadores são invalidados.
  const runStatusRef = useRef<string | null>(null);
  useEffect(() => {
    const status = categoryRun?.status ?? null;
    if (runStatusRef.current === "running" && status !== "running" && status != null) {
      void queryClient.invalidateQueries({ queryKey: ["categories"] });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["install-panel"] });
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
      void queryClient.invalidateQueries({ queryKey: ["install-panel"] });
      void queryClient.invalidateQueries({ queryKey: ["skill-detail"] });
    },
    onError: (err) => showNotice(`Não foi possível atualizar a visibilidade: ${err.message}`),
  });

  const toggleSelect = (item: CatalogItem) => {
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.set(item.id, { id: item.id, name: item.name });
      return next;
    });
  };

  // Atalhos de teclado (top 5, item 4): "/" foca a busca; setas movem o
  // foco entre os cards; Enter abre o detalhe do card focado; Esc fecha
  // modal e limpa a busca; "I" instala as selecionadas; "?" abre a
  // lista de atalhos. Nenhuma tecla é roubada enquanto o dono digita
  // (busca, selects, textos) — só o Esc passa, e o foco é sempre
  // visível pelo anel violeta (:focus-visible no theme.css).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target != null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (e.key === "Escape") {
        if (detailId != null) setDetailId(null);
        else if (confirmCategory) setConfirmCategory(null);
        else if (showShortcuts) setShowShortcuts(false);
        else if (target === searchRef.current && searchInput) {
          setSearchInput("");
          searchRef.current?.blur();
        }
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (detailId != null || confirmCategory || showShortcuts) return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (e.key === "?") {
        e.preventDefault();
        setShowShortcuts(true);
      } else if (e.key.toLowerCase() === "i") {
        if (selected.size > 0) {
          e.preventDefault();
          beginInstall([...selected.values()], true);
        }
      } else if (e.key === "Enter") {
        const el = document.activeElement as HTMLElement | null;
        const cardId = el?.dataset?.cardId;
        if (cardId) {
          e.preventDefault();
          setDetailId(Number(cardId));
        }
      } else if (e.key.startsWith("Arrow")) {
        const cards = Array.from(
          gridRef.current?.querySelectorAll<HTMLElement>("[data-card-id]") ??
            [],
        );
        if (cards.length === 0) return;
        const active = document.activeElement as HTMLElement | null;
        const idx = active
          ? cards.findIndex((c) => c === active || c.contains(active))
          : -1;
        const nextIdx =
          e.key === "ArrowDown" || e.key === "ArrowRight"
            ? idx < 0
              ? 0
              : Math.min(cards.length - 1, idx + 1)
            : idx < 0
              ? 0
              : Math.max(0, idx - 1);
        e.preventDefault();
        cards[nextIdx]?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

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
                ref={searchRef}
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
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="min-h-9 rounded-full bg-white/7 px-3 text-[12.5px] font-semibold text-[var(--dim)] transition hover:text-[var(--text)]"
                >
                  Limpar filtros
                </button>
              )}
            </div>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            className="glass mt-3 flex items-start gap-2.5 rounded-2xl border-violet-300/30 px-4 py-3 text-[13.5px] text-violet-100"
          >
            <span className="mt-0.5 text-violet-300">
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

        {/* Sem painel de categoria nem lista de trabalhos aqui: o ÚNICO
            log do app é o painel "Instalações em tempo real" do topo
            (unificação de 2026-12-08) — a categoria aparece lá como uma
            linha compacta e os jobs, na lista única com abas. */}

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
          {catalog.data && catalog.data.total > 0 && (
            <button
              type="button"
              disabled={selectAllMutation.isPending}
              onClick={() => selectAllMutation.mutate()}
              aria-label={`Selecionar todas as ${catalog.data.total} skills do filtro atual`}
              className="min-h-9 rounded-full bg-white/7 px-3 text-[12.5px] font-semibold text-[var(--dim)] transition hover:text-[var(--text)] disabled:opacity-50"
            >
              {selectAllMutation.isPending
                ? "Selecionando…"
                : `Selecionar todas do filtro (${nf.format(catalog.data.total)})`}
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
          <div
            ref={gridRef}
            className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-2 xl:grid-cols-3"
          >
            {catalog.data.items.map((item: CatalogItem) => (
              <CatalogCard
                key={item.id}
                item={item}
                selected={selected.has(item.id)}
                starting={
                  startingIds.has(item.id) &&
                  item.jobStatus !== "queued" &&
                  item.jobStatus !== "installing"
                }
                startError={
                  !startingIds.has(item.id) &&
                  item.jobStatus !== "queued" &&
                  item.jobStatus !== "installing"
                    ? (startErrors.get(item.id) ?? null)
                    : null
                }
                onToggleSelect={() => toggleSelect(item)}
                onInstall={() =>
                  beginInstall([{ id: item.id, name: item.name }])
                }
                onAuthorize={() => {
                  if (item.jobId != null) {
                    authorizeMutation.mutate({ jobId: item.jobId, name: item.name });
                  }
                }}
                authorizing={item.jobId != null && authorizingIds.has(item.jobId)}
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

      {/* Barra de lote fixa no rodapé (top 5, item 5): contador,
          Instalar selecionadas, Ocultar selecionadas e Limpar seleção.
          O lote usa a mesma fila de jobs do instalar por card, em
          grupos, só a partir deste clique. */}
      {selected.size > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 px-3 pb-safe sm:px-5">
          <div className="glass-strong mx-auto mb-3 flex max-w-[1100px] flex-wrap items-center gap-2.5 rounded-2xl p-3.5 shadow-2xl">
            <p className="min-w-0 flex-1 text-[13.5px]">
              <strong>{nf.format(selected.size)}</strong> selecionada(s)
              <span className="block max-h-10 overflow-hidden text-[12px] text-[var(--dim)]">
                {[...selected.values()].map((s) => s.name).join(", ")}
              </span>
            </p>
            <button
              type="button"
              disabled={installMutation.isPending}
              onClick={() => beginInstall([...selected.values()], true)}
              className="flex min-h-11 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-[14px] font-bold text-white disabled:opacity-50"
            >
              <Icon d={I.download} size={16} />
              {installMutation.isPending ? "Começando…" : "Instalar selecionadas"}
            </button>
            <button
              type="button"
              disabled={bulkHideMutation.isPending}
              onClick={() => bulkHideMutation.mutate([...selected.keys()])}
              aria-label={`Ocultar as ${selected.size} skills selecionadas da lista`}
              className="flex min-h-11 items-center gap-2 rounded-xl bg-white/10 px-4 text-[13.5px] font-semibold text-[var(--text)] transition hover:bg-white/15 disabled:opacity-50"
            >
              <Icon d={I.eyeOff} size={15} />
              {bulkHideMutation.isPending ? "Ocultando…" : "Ocultar selecionadas"}
            </button>
            <button
              type="button"
              onClick={() => setSelected(new Map())}
              className="flex min-h-11 items-center rounded-xl px-3 text-[13.5px] font-semibold text-[var(--dim)] transition hover:text-[var(--text)]"
            >
              Limpar seleção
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
              com o andamento no painel único de instalações (botão violeta no topo), onde a
              categoria aparece numa linha de resumo.
            </p>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--dim)]">
              Já instaladas, ocultas e bloqueadas do catálogo são puladas e aparecem no resumo
              final, com o motivo. As que travarem na verificação de segurança ficam bloqueadas
              aguardando a sua autorização — nada é instalado à força. Dá para cancelar a fila
              a qualquer momento nesse painel.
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

      {/* Lista de atalhos de teclado (tecla "?") */}
      {showShortcuts && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Atalhos de teclado"
          onClick={() => setShowShortcuts(false)}
        >
          <div
            className="glass-strong max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-3xl p-5 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-[17px] font-bold">Atalhos de teclado</h2>
            <ul className="mt-3 space-y-2.5 text-[13.5px] leading-relaxed text-[var(--dim)]">
              <li>
                <kbd className="mono rounded bg-white/10 px-1.5 py-0.5 text-[12px] text-[var(--text)]">/</kbd>{" "}
                — focar a busca
              </li>
              <li>
                <kbd className="mono rounded bg-white/10 px-1.5 py-0.5 text-[12px] text-[var(--text)]">↑</kbd>{" "}
                <kbd className="mono rounded bg-white/10 px-1.5 py-0.5 text-[12px] text-[var(--text)]">↓</kbd>{" "}
                <kbd className="mono rounded bg-white/10 px-1.5 py-0.5 text-[12px] text-[var(--text)]">←</kbd>{" "}
                <kbd className="mono rounded bg-white/10 px-1.5 py-0.5 text-[12px] text-[var(--text)]">→</kbd>{" "}
                — mover o foco entre os cards
              </li>
              <li>
                <kbd className="mono rounded bg-white/10 px-1.5 py-0.5 text-[12px] text-[var(--text)]">Enter</kbd>{" "}
                — abrir os detalhes do card focado
              </li>
              <li>
                <kbd className="mono rounded bg-white/10 px-1.5 py-0.5 text-[12px] text-[var(--text)]">Esc</kbd>{" "}
                — fechar detalhe/painel e limpar a busca
              </li>
              <li>
                <kbd className="mono rounded bg-white/10 px-1.5 py-0.5 text-[12px] text-[var(--text)]">I</kbd>{" "}
                — instalar as selecionadas
              </li>
              <li>
                <kbd className="mono rounded bg-white/10 px-1.5 py-0.5 text-[12px] text-[var(--text)]">?</kbd>{" "}
                — abrir esta lista
              </li>
            </ul>
            <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--dim)]">
              Os atalhos não funcionam enquanto você está digitando na busca
              ou num campo — só o Esc.
            </p>
            <button
              type="button"
              onClick={() => setShowShortcuts(false)}
              className="mt-4 min-h-11 w-full rounded-xl bg-white/10 text-[14px] font-bold"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {detailId != null && (
        <SkillDetailModal
          id={detailId}
          onClose={() => setDetailId(null)}
          onInstall={(id) => {
            const it = (catalog.data?.items ?? []).find((i) => i.id === id);
            beginInstall([{ id, name: it?.name ?? "" }]);
          }}
          installing={installMutation.isPending}
          onAuthorize={(jobId, name) => authorizeMutation.mutate({ jobId, name })}
          authorizingIds={authorizingIds}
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
  starting,
  startError,
  onToggleSelect,
  onInstall,
  onAuthorize,
  authorizing,
  onToggleHidden,
  hiding,
  onOpen,
}: {
  item: CatalogItem;
  selected: boolean;
  starting: boolean;
  startError: string | null;
  onToggleSelect: () => void;
  onInstall: () => void;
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
      data-card-id={item.id}
      tabIndex={0}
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
              className="h-5 w-5 accent-[#8b5cf6]"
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
        {item.jobStatus === "queued" && (
          <Badge tone="blue">
            Aguardando instalação
            {item.jobQueuePosition != null
              ? ` · ${item.jobQueuePosition}º na fila`
              : ""}
          </Badge>
        )}
        {starting && <Badge tone="blue">Na fila</Badge>}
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
        <p className="mono mt-2.5 text-[12.5px] font-bold text-violet-300">
          {item.jobProgress}%
        </p>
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

      {startError && (
        <p className="mt-2.5 rounded-lg bg-red-400/10 px-2.5 py-2 text-[12px] leading-relaxed text-red-200">
          A instalação não começou: {startError}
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
          <p className="flex min-h-10 items-center gap-2 text-[13px] font-semibold text-violet-300">
            <Icon d={I.clock} size={15} />
            {item.jobStatus === "queued"
              ? `Aguardando instalação${item.jobQueuePosition != null ? ` · ${item.jobQueuePosition}º na fila` : "…"}`
              : `Instalando${item.jobStep ? ` — ${item.jobStep}` : ""}${item.jobProgress != null ? ` · ${item.jobProgress}%` : "…"}`}
          </p>
        ) : starting ? (
          <p className="flex min-h-10 items-center gap-2 text-[13px] font-semibold text-violet-300">
            <Icon d={I.clock} size={15} />
            Iniciando…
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
            onPointerDown={onInstall}
            onClick={onInstall}
            aria-label={`Instalar ${item.name}`}
            className="flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] text-[13.5px] font-bold text-white transition hover:brightness-110"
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
  authorizingIds,
  onToggleHidden,
  hiding,
  onGoInstalled,
}: {
  id: number;
  onClose: () => void;
  onInstall: (id: number) => void;
  installing: boolean;
  onAuthorize: (jobId: number, name: string) => void;
  authorizingIds: ReadonlySet<number>;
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
              {item.jobStatus === "queued" && (
                <Badge tone="blue">
                  Aguardando instalação
                  {item.jobQueuePosition != null
                    ? ` · ${item.jobQueuePosition}º na fila`
                    : ""}
                </Badge>
              )}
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
              <p className="mt-4 rounded-xl bg-violet-400/10 px-3.5 py-3 text-[13px] leading-relaxed text-violet-200">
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
                <p className="text-center text-[13.5px] font-semibold text-violet-300">
                  {item.jobStatus === "installing"
                    ? "Instalando agora — acompanhe as etapas no painel de instalações ao vivo (botão violeta no topo)."
                    : "Aguardando instalação — começa em instantes, sem precisar de aprovação."}
                </p>
              ) : item.canAuthorize && item.jobId != null ? (
                <div>
                  <AuthorizeInstallButton
                    skillName={item.name}
                    authorizing={authorizingIds.has(item.jobId)}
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
                  onPointerDown={() => {
                    onInstall(item.id);
                    onClose();
                  }}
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
                copia para a pasta de skills e confere o resultado — o painel de instalações ao
                vivo (botão violeta no topo) mostra cada etapa até chegar em 100%, sem pedir
                aprovação no meio do caminho.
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
      void queryClient.invalidateQueries({ queryKey: ["install-panel"] });
    },
  });
  const item = (all.data?.items ?? []).find((i) => i.folder === "apple_design");
  if (!item) return null;
  const auto = item.mode === "auto";

  return (
    <div className="glass mb-4 rounded-2xl border-violet-300/25 p-4 sm:p-5">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-violet-300">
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
          <Badge tone="blue">Automática</Badge>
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
          <p className="flex items-center gap-2 text-[13.5px] font-semibold text-violet-300">
            <Icon d={I.check} size={15} />
            Está Automática — o Muse pode pegá-la sozinho conforme o seu pedido.
          </p>
        ) : (
          <>
            <button
              type="button"
              disabled={modeMutation.isPending}
              onClick={() => modeMutation.mutate({ folder: item.folder, mode: "auto" })}
              className="flex min-h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-[13.5px] font-bold text-[var(--on-accent)] disabled:opacity-50"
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
          auto ? "bg-[var(--accent)] text-[var(--on-accent)] shadow" : "text-[var(--dim)] hover:text-[var(--text)]"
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

function loadInstalledPersisted(): {
  searchInput: string;
  mode: "all" | "auto" | "manual";
  source: "all" | "awesome" | "outras";
  page: number;
} {
  const fallback = {
    searchInput: "",
    mode: "all" as const,
    source: "all" as const,
    page: 1,
  };
  try {
    const raw = window.localStorage.getItem("ghost-toolbox:installed:v1");
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as {
      searchInput?: unknown;
      mode?: unknown;
      source?: unknown;
      page?: unknown;
    };
    return {
      searchInput:
        typeof parsed.searchInput === "string" ? parsed.searchInput : "",
      mode:
        parsed.mode === "auto" || parsed.mode === "manual"
          ? parsed.mode
          : "all",
      source:
        parsed.source === "awesome" || parsed.source === "outras"
          ? parsed.source
          : "all",
      page:
        typeof parsed.page === "number" && parsed.page >= 1
          ? Math.floor(parsed.page)
          : 1,
    };
  } catch {
    return fallback;
  }
}

function InstalledPage() {
  const queryClient = useQueryClient();
  const [instPersisted] = useState(() => loadInstalledPersisted());
  const [searchInput, setSearchInput] = useState(instPersisted.searchInput);
  const [search, setSearch] = useState(instPersisted.searchInput.trim());
  const [modeFilter, setModeFilter] = useState<"all" | "auto" | "manual">(
    instPersisted.mode,
  );
  const [sourceFilter, setSourceFilter] = useState<
    "all" | "awesome" | "outras"
  >(instPersisted.source);
  const [page, setPage] = useState(instPersisted.page);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<string[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounce da busca das instaladas — primeira execução pulada para
  // não resetar a página restaurada do localStorage.
  const instSearchMountRef = useRef(true);
  useEffect(() => {
    if (instSearchMountRef.current) {
      instSearchMountRef.current = false;
      return;
    }
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        "ghost-toolbox:installed:v1",
        JSON.stringify({
          searchInput,
          mode: modeFilter,
          source: sourceFilter,
          page,
        }),
      );
    } catch {
      /* sem localStorage: a página só não lembra os filtros */
    }
  }, [searchInput, modeFilter, sourceFilter, page]);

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
      void queryClient.invalidateQueries({ queryKey: ["install-panel"] });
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
            ? `Remoção de ${res.queued.length} skill(s) começou agora — acompanhe no painel de instalações ao vivo (botão violeta no topo).`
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
      void queryClient.invalidateQueries({ queryKey: ["install-panel"] });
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
            <strong className="text-violet-300">Automática</strong> — o Muse pega a skill sozinho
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
                  <p className="mt-2 rounded-lg bg-violet-400/10 px-2.5 py-2 text-[12px] leading-relaxed text-violet-200">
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
                    <p className="flex min-h-10 items-center gap-2 text-[13px] font-semibold text-violet-300">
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
