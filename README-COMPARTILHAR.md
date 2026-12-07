# Ghost Toolbox — Awesome Skills (versão para compartilhar)

App estilo Finder do Mac para navegar no catálogo Awesome Muse (3.461 skills),
buscar por categoria, ver detalhes, instalar de verdade, ocultar, e gerenciar
as instaladas numa segunda página (Automática / Manual + desinstalar).

Fonte do catálogo: github.com/aicodedecode/awesome-muse-skills
Commit: 0101241a67839a482b38435fa5eb420551de5859

## O que foi removido (sem dados do dono)

- Banco do app (`app.db`): fora — ele guardava as skills instaladas dele,
  os modos Automática/Manual, os jobs de instalação, as skills ocultas e
  as traduções pt-BR já salvas. Quem receber começa com o banco vazio.
- `seed-data.ts` limpo: as 3.461 entradas do catálogo continuam, mas todas
  com `installed: false`; a lista de instaladas foi esvaziada (era 297).
  A lista `systemFolders` (57 skills padrão do Muse) foi mantida porque
  não é dado pessoal — ela só diz ao app o que é de sistema e não se desinstala.
- Fora também: `node_modules/`, builds (`dist/`, `.space-build/`), auditorias,
  previews, arquivos internos de build e o `DATA-PLAN.md` / `AGENTS.md` internos.

## O que continua igual

- Todas as telas e ações: Instalar (por card e em lote), Instalar de verdade
  na hora com barra de progresso, ocultar, busca e filtros, página Instaladas
  com toggle Automática/Manual, desinstalar, tradução pt-BR em segundo plano.
- Os 4 bloqueios conhecidos continuam no catálogo (`marketing-email-sequence`,
  `pptx-official`, `clips-kitty`, `docx-official`) com o motivo.
- Código do cliente (`client/src/`) e do servidor (`server/src/actions.ts`,
  `server/src/schema.ts`) intactos, e as migrations `drizzle/0001`–`0006`.

## Detecção das instaladas em outro Muse/perfil — NOVO

O app NÃO traz nenhuma lista de instaladas de quem compartilhou.

Na primeira abertura em um Muse/perfil novo, ele detecta sozinho o que
já está instalado NAQUELE perfil:

1. Dispara `detectInstalled`, uma tarefa somente de leitura que lista os
   nomes das pastas em `~/workspace/custom-skills/` (custom) e em
   `/opt/muse/skills/` (sistema). Não instala, não apaga e não executa nada.
2. `reportDetectedInstalled` marca o selo "Já instalada" no catálogo e
   preenche a página Instaladas com o que foi encontrado.
3. Modo inicial: Manual para todas, exceto as camadas always-on do
   `skill_router` (`apple_design`, `character_sheet_lock`,
   `conversation_size_guard`, `max_capacity`, `skill_router`), que começam
   como Automáticas quando existem naquele perfil.
4. O botão "Detectar instaladas", na página Instaladas, refaz a varredura
   quando quiser. Reescanear só soma o que apareceu de novo — nunca apaga
   uma instalada nem troca um modo já escolhido. Desinstalar continua sendo
   pelo botão Desinstalar do app.

Detalhes técnicos: tabela nova `detect_scans` (migration
`drizzle/0007_add_detect_scans.sql`) e ações novas `detectInstalled`,
`getDetectStatus` e `reportDetectedInstalled` em `server/src/actions.ts`.
Typecheck conferido: `tsc --noEmit` passa no cliente e no servidor.

## Como usar

Isto é o código-fonte de um Space (app TypeScript/React + SQLite/Drizzle)
do Muse — não é um programa que abre com duplo clique fora do Muse.

- No Muse, crie um novo Space/app com estes arquivos (mesma estrutura de
  pastas) e rode o build do Space. Na primeira abertura, o `seedCatalog`
  importa o catálogo e deixa a lista de instaladas vazia.
- O botão Instalar depende do ambiente Muse: ele dispara uma tarefa do
  agente que baixa a skill do upstream original e copia para
  `~/workspace/custom-skills/`. Fora do Muse, essa parte precisa ser
  adaptada para o ambiente de quem receber.
- Dependências: Bun + `@hatch/space-sdk` (ver `package.json` / `bun.lock`).

## Estrutura

```
ghost-toolbox-awesome-skills/
  client/        React (App.tsx, api.ts, theme.css)
  server/src/    actions.ts, schema.ts, data/seed-data.ts (catálogo limpo)
  drizzle/       migrations 0001–0006
  space.json     slug: ghost-toolbox-awesome-skills
  package.json / bun.lock / bunfig.toml
  icon.webp
```
