# 👻 Ghost Toolbox — MUSE AI

![Skills no catálogo](https://img.shields.io/badge/skills-3.461-blue)
![Idioma](https://img.shields.io/badge/idioma-pt--BR-green)
![Licença](https://img.shields.io/badge/licença-MIT-lightgrey)
![Sem dados pessoais](https://img.shields.io/badge/dados-nenhum%20dado%20do%20dono-brightgreen)

**Navegue nas 3.461 skills do Awesome Muse, instale de verdade e gerencie
as instaladas — tudo numa tela só, estilo Finder do Mac.**

> ⭐ **Se usar, deixa uma estrela aqui em cima.** É assim que o uso aparece
> no GitHub: estrela, fork e download contam. Só colar o link numa IA
> **não** conta como uso — a IA só lê a página pública, o GitHub não
> registra isso.

---

## 👀 Como é

```
┌────────────────────────────── Ghost Toolbox ──────────────────────────────┐
│  🔍 Buscar nas 3.461 skills — nome ou palavra da descrição...            │
│  [ Todas ]  [ Não instaladas ]  [ Já instaladas ]  [ Recomendadas ]      │
├──────────────┬───────────────────────────────────────────────────────────┤
│  MOSTRAR     │  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐     │
│  ☑ Todas     │  │ Content      │  │ a-philosophy │  │ aae          │     │
│  ☐ Não inst. │  │ Strategist   │  │ -of-software │  │ Agentes de   │     │
│  ☑ Já inst.  │  │ Marketing    │  │ Design       │  │ IA           │     │
│  ☆ Recomend. │  │ [Já instalada│  │ [Já instalada│  │ [Já instalada│     │
│  ⚠ Bloqueadas│  │  ✓ Instalar  │  │  ✓ Instalar  │  │  ✓ Instalar  │     │
│              │  └──────────────┘  └──────────────┘  └──────────────┘     │
│  CATEGORIAS  │                                                           │
│  📁 Geral    │  Cada card: nome, categoria, origem, descrição e selo.    │
│  📁 Design   │  Clique em Instalar e a skill instala de verdade.         │
│  📁 Dados    │                                                           │
└──────────────┴───────────────────────────────────────────────────────────┘
```

| Página | O que você vê | O que você faz |
|---|---|---|
| **① Instalar** | Catálogo com 3.461 skills, busca, filtros e contadores por categoria | Instala por card ou em lote, oculta o que não quer ver |
| **② Instaladas** | Só as skills que existem **no seu perfil**, com modo Automática / Manual | Troca o modo, desinstala, detecta instaladas de novo |

---

## 🔄 Como funciona

```mermaid
flowchart LR
    A[📦 Catálogo Awesome<br/>3.461 skills] --> B[🔍 Você escolhe<br/>por categoria ou busca]
    B --> C[⬇️ Instalar<br/>baixa do upstream<br/>e copia a skill]
    C --> D[✅ Já instalada<br/>selo verde no card]
    D --> E[⚙️ Instaladas<br/>Automática ou Manual]
    F[🔎 Detectar instaladas] --> E
```

**Na primeira abertura em um Muse/perfil novo, o app detecta sozinho o que
já está instalado naquele perfil** — uma varredura só de leitura nas pastas
de skills. Nada do perfil de quem compartilhou vem junto.

| Modo | Significado |
|---|---|
| 🟢 **Automática** | O Muse pega a skill sozinho, conforme o seu prompt |
| ⚪ **Manual** | A skill só entra quando você nomeá-la |

Modo inicial: **Manual** para todas, exceto as camadas always-on do
`skill_router` (`apple_design`, `character_sheet_lock`,
`conversation_size_guard`, `max_capacity`, `skill_router`), que começam
como **Automáticas** quando existem naquele perfil.

---

## 📥 Download

**Code > Download ZIP** aqui no GitHub. Sem cadastro, sem dados seus.

## 🔒 Sem dados de ninguém

Este repositório **não contém dados de quem compartilhou o app**:

- ✅ Catálogo com as 3.461 skills, todas com `installed: false`
- ✅ Lista de instaladas vazia
- ❌ Sem `app.db`, sem jobs, sem modos, sem skills ocultas, sem traduções salvas

## 🧑‍💻 Como usar

Isto é o código-fonte de um Space (app TypeScript/React + SQLite/Drizzle) do
Muse — não é um programa que abre com duplo clique fora do Muse.

1. No Muse, crie um novo Space/app com estes arquivos (mesma estrutura de pastas).
2. Rode o build do Space. Na primeira abertura, o `seedCatalog` importa o
   catálogo e a detecção preenche a lista de instaladas daquele perfil.
3. O botão **Instalar** depende do ambiente Muse: ele dispara uma tarefa do
   agente que baixa a skill do upstream original e copia para
   `~/workspace/custom-skills/`. Fora do Muse, essa parte precisa ser adaptada.

## 🗂️ Estrutura

```
ghost-toolbox-awesome-skills/
  client/        React (App.tsx, api.ts, theme.css)
  server/src/    actions.ts, schema.ts, data/seed-data.ts (catálogo limpo)
  drizzle/       migrations 0001–0007
  space.json     slug: ghost-toolbox-awesome-skills
  package.json / bun.lock / bunfig.toml
```

## 🙏 Créditos

Catálogo: [aicodedecode/awesome-muse-skills](https://github.com/aicodedecode/awesome-muse-skills).
Veja a licença do catálogo original no repositório de origem.
