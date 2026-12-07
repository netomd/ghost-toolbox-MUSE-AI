# Ghost Toolbox — Awesome Skills (versão para compartilhar)

App estilo Finder do Mac para navegar no catálogo Awesome Muse (3.461 skills),
buscar por categoria, ver detalhes, instalar de verdade, ocultar, e gerenciar
as instaladas numa segunda página (Automática / Manual + desinstalar).

Fonte do catálogo: github.com/aicodedecode/awesome-muse-skills
Commit: 0101241a67839a482b38435fa5eb420551de5859

Versão: v6 (autorizar no app + instalar categoria inteira + Instaladas paginada).

## O que foi removido (sem dados do dono)

- Banco do app (`app.db`): fora — ele guardava as skills instaladas dele,
  os modos Automática/Manual, os jobs de instalação, as skills ocultas, as
  traduções pt-BR já salvas, as autorizações registradas e as filas de
  instalação por categoria. Quem receber começa com o banco vazio.
- `seed-data.ts` limpo: as 3.461 entradas do catálogo continuam, mas todas
  com `installed: false`; a lista de instaladas está vazia. As descrições
  também foram limpas do selo "JÁ INSTALADA" que marcava as skills dele
  (92 ocorrências removidas) — o catálogo não revela mais o que ele tinha
  instalado.
- A lista `systemFolders` (57 skills padrão do Muse) foi mantida porque
  não é dado pessoal — ela só diz ao app o que é de sistema e não se desinstala.
- Fora também: `node_modules/`, builds (`dist/`, `.space-build/`), auditorias,
  previews, arquivos internos de build e o `DATA-PLAN.md` / `AGENTS.md` internos.

## O que mudou da v1 para a v6

- **Autorizar e instalar (novo):** skills travadas na verificação de
  segurança ganham o botão "Autorizar e instalar" no card; a autorização
  fica gravada com data/hora (migration `drizzle/0007_add_authorization_to_jobs.sql`)
  e a nova tentativa roda com revisão do conteúdo. Começa vazio no export.
- **Instalar todas desta categoria (novo):** fila persistida por categoria
  (migrations `drizzle/0008_add_category_install_runs.sql`), com progresso e
  resumo. Começa vazio no export.
- **Instaladas paginada:** 48 por página no servidor.
- **Tradução em segundo plano:** as listas respondem pelo banco; a tradução
  pt-BR acontece depois, sem travar a abertura.
- **Detecção de instaladas removida:** a v1 tinha detecção automática na
  primeira abertura (migration `drizzle/0007_add_detect_scans.sql`, que não
  existe mais nesta versão). Na v6, quem recebe o app começa com a lista
  vazia e instala as suas próprias skills. O arquivo antigo da migration
  foi excluído do repositório.
- Os bloqueios conhecidos continuam no catálogo (`marketing-email-sequence`,
  `pptx-official`, `clips-kitty`, `docx-official`, `active-directory-attacks`)
  com o motivo.

## O que continua igual

- Todas as telas e ações: Instalar (por card e em lote), Instalar de verdade
  na hora com barra de progresso, ocultar, busca e filtros, página Instaladas
  com toggle Automática/Manual, desinstalar, tradução pt-BR.
- Código do cliente (`client/src/`) e do servidor (`server/src/actions.ts`,
  `server/src/schema.ts`) da versão atual, e as migrations `drizzle/0001`–`0008`.

## Como usar

Isto é o código-fonte de um Space (app TypeScript/React + SQLite/Drizzle)
do Muse — não é um programa que abre com duplo clique fora do Muse.

- No Muse, crie um novo Space/app com estes arquivos (mesma estrutura de
  pastas) e rode o build do Space. Na primeira abertura, o `seedCatalog`
  importa o catálogo e deixa a lista de instaladas vazia.
- O botão Instalar depende do ambiente Muse: ele dispara uma tarefa do
  agente que baixa a skill do upstream original e copia para
  `~/workspace/custom-skills/`. Fora do Muse, essa parte precisa ser adaptada
  para o ambiente de quem receber.
- Dependências: Bun + `@hatch/space-sdk` (ver `package.json` / `bun.lock`).

## Estrutura

```
ghost-toolbox-awesome-skills/
  client/        React (App.tsx, api.ts, theme.css)
  server/src/    actions.ts, schema.ts, data/seed-data.ts (catálogo limpo)
  drizzle/       migrations 0001–0008
  space.json     slug: ghost-toolbox-awesome-skills
  package.json / bun.lock / bunfig.toml
  icon.webp
```
