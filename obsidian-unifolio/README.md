# Unifolio Workspace — Obsidian plugin

Turn an Obsidian vault into a command center for **Unifolio**. The plugin builds a
Figma-style canvas of every product branch, gives you one-keystroke idea and plan
capture, and imports a Unifolio portfolio backup into browsable notes.

It is a one-way bridge: **Unifolio → Obsidian**. Nothing is sent back to Unifolio.

## What it builds

Running **Unifolio: Set up workspace** scaffolds this structure in your vault:

```
Unifolio/
├── MASTER_CONTEXT.md       — human-readable source of truth, links everything
├── Unifolio HQ.md          — dashboard: branch index + mermaid map + how-to
├── Unifolio Map.canvas     — the Figma-style board (see below)
├── Branches/               — one note per arm of the product (12 of them)
├── Ideas/
│   └── Ideas Inbox.md      — triage view + seed ideas per branch
├── Plans/
│   └── Roadmap.md          — Now / Next / Later / Live
├── Portfolio/              — populated by the JSON import
├── Knowledge Base/         — the engineering memory layer
│   ├── Vision/   Architecture/   APIs/   Infra/
│   └── Deployments/   Bugs/   Decisions/   Sessions/
└── Templates/              — Idea/Plan/Decision/Bug/Session templates
```

Each Knowledge Base folder has an `_Index.md` explaining what belongs there. The
repo's `CLAUDE.md` stays the lean, auto-loaded source of truth for Claude Code;
`MASTER_CONTEXT.md` is the deeper, evolving context for you.

### The map (`Unifolio Map.canvas`)

An Obsidian Canvas laid out like a Figma board:

- **Three category frames** — Product Surfaces, Platform & Data, Business & Growth.
- **One card per branch** — each card is a live embed of that branch's note, so the
  canvas always reflects what you have written.
- **Dependency arrows** between branches show how data and work flow.
- **A roadmap lane** — Now / Next / Later.
- **An idea parking lot** — embeds the Ideas Inbox plus a capture reminder and legend.

Branches are colour-coded by category; status (🟢 live / 🟡 building / ⚪ planned)
lives on each branch note.

## Commands

Open the command palette and search `Unifolio`:

| Command | What it does |
|---|---|
| Set up workspace | Creates the folders, branch notes, knowledge base, and canvas (never overwrites your edits) |
| Rebuild map (canvas) | Regenerates `Unifolio Map.canvas` from the current branch model |
| New idea | Capture an idea against a branch, with an impact rating |
| New plan | Draft a Now / Next / Later plan |
| New decision | Record an Architecture Decision Record in `Knowledge Base/Decisions/` |
| New bug | File a defect in `Knowledge Base/Bugs/` with a severity |
| New session log | Start a dated work-session note in `Knowledge Base/Sessions/` |
| Import portfolio JSON | Paste a Unifolio Full JSON Backup → snapshot + holdings + transactions notes |
| Open HQ / Open map | Jump to the HQ note or the canvas |

The ribbon compass icon opens HQ (or runs setup the first time).

## Importing portfolio data

In Unifolio: **Settings → Export My Data → Full JSON Backup**. Open the downloaded
file, copy its contents, run **Unifolio: Import portfolio JSON**, and paste. The
plugin writes a dated `Snapshot`, plus `Holdings.md` and `Transactions.md`, into the
`Portfolio/` folder. Values are shown per currency exactly as exported — no FX
conversion is applied.

## Install (from source)

This plugin is not in the community store. Build it and copy it into your vault:

```bash
cd obsidian-unifolio
npm install
npm run build
```

Then copy `manifest.json`, `main.js`, and `styles.css` into:

```
<your vault>/.obsidian/plugins/unifolio-workspace/
```

Enable **Unifolio Workspace** under Settings → Community plugins, then run
**Unifolio: Set up workspace**.

For development, `npm run dev` rebuilds on change.

## Settings

- **Workspace folder** — top-level folder name (default `Unifolio`).
- **Idea tag** — tag applied to captured ideas (default `unifolio/idea`).
- **Base currency** — label used on imported portfolio snapshots (default `CAD`).
- **Open HQ after setup** — jump to HQ once the workspace is built.

## Editing the branch model

The branches, taglines, features, seed ideas, and dependencies live in
`src/model.ts`. Edit that file, run `npm run build`, then **Unifolio: Rebuild map**
in Obsidian to regenerate the canvas. Rebuilding overwrites the `.canvas` layout but
never touches your branch notes, ideas, or plans.
