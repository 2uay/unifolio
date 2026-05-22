import { App, normalizePath, TFile } from "obsidian";
import {
  Branch,
  BRANCHES,
  CATEGORIES,
  BranchCategory,
  STATUS_META,
  KB_FOLDERS,
  KbFolder,
  branchById,
  branchesByCategory,
  dependentsOf,
} from "./model";
import type { UnifolioSettings } from "./settings";

// ─── Paths ────────────────────────────────────────────────────────────────

export const branchesDir = (root: string) => `${root}/Branches`;
export const ideasDir = (root: string) => `${root}/Ideas`;
export const plansDir = (root: string) => `${root}/Plans`;
export const portfolioDir = (root: string) => `${root}/Portfolio`;
export const templatesDir = (root: string) => `${root}/Templates`;

export const hqNotePath = (root: string) => `${root}/Unifolio HQ.md`;
export const canvasPath = (root: string) => `${root}/Unifolio Map.canvas`;
export const ideasInboxPath = (root: string) => `${ideasDir(root)}/Ideas Inbox.md`;
export const roadmapPath = (root: string) => `${plansDir(root)}/Roadmap.md`;
export const ideaTemplatePath = (root: string) => `${templatesDir(root)}/Idea.md`;
export const planTemplatePath = (root: string) => `${templatesDir(root)}/Plan.md`;

export const branchNotePath = (root: string, branch: Branch) =>
  `${branchesDir(root)}/${branch.name}.md`;

export const kbDir = (root: string) => `${root}/Knowledge Base`;
export const kbFolderDir = (root: string, folder: KbFolder) =>
  `${kbDir(root)}/${folder.name}`;
export const kbIndexPath = (root: string, folder: KbFolder) =>
  `${kbFolderDir(root, folder)}/_Index.md`;
export const kbIndexLink = (root: string, folder: KbFolder) =>
  `${kbFolderDir(root, folder)}/_Index`;

export const decisionsDir = (root: string) => `${kbDir(root)}/Decisions`;
export const bugsDir = (root: string) => `${kbDir(root)}/Bugs`;
export const sessionsDir = (root: string) => `${kbDir(root)}/Sessions`;

export const masterContextPath = (root: string) => `${root}/MASTER_CONTEXT.md`;
export const decisionTemplatePath = (root: string) => `${templatesDir(root)}/Decision.md`;
export const bugTemplatePath = (root: string) => `${templatesDir(root)}/Bug.md`;
export const sessionTemplatePath = (root: string) => `${templatesDir(root)}/Session.md`;

// ─── Vault helpers ────────────────────────────────────────────────────────

export async function ensureFolder(app: App, path: string): Promise<void> {
  const norm = normalizePath(path);
  if (app.vault.getAbstractFileByPath(norm)) return;
  const cut = norm.lastIndexOf("/");
  if (cut > 0) {
    const parent = norm.slice(0, cut);
    if (parent && parent !== norm) await ensureFolder(app, parent);
  }
  if (!app.vault.getAbstractFileByPath(norm)) await app.vault.createFolder(norm);
}

/** Creates the file if absent. Never overwrites user content unless `overwrite`. */
export async function ensureFile(
  app: App,
  path: string,
  content: string,
  overwrite = false,
): Promise<{ file: TFile; created: boolean }> {
  const norm = normalizePath(path);
  const existing = app.vault.getAbstractFileByPath(norm);
  if (existing instanceof TFile) {
    if (overwrite) await app.vault.modify(existing, content);
    return { file: existing, created: false };
  }
  const file = await app.vault.create(norm, content);
  return { file, created: true };
}

export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

// ─── Note renderers ───────────────────────────────────────────────────────

function statusLine(branch: Branch): string {
  const s = STATUS_META[branch.status];
  return `${s.icon} ${s.label}`;
}

function renderBranchNote(branch: Branch): string {
  const deps = branch.dependsOn
    .map((id) => branchById(id))
    .filter((b): b is Branch => !!b)
    .map((b) => `[[${b.name}]]`);
  const feeds = dependentsOf(branch.id).map((b) => `[[${b.name}]]`);

  const features = branch.features.map((f) => `- ${f}`).join("\n");
  const ideas = branch.ideas.map((i) => `- [ ] ${i}`).join("\n");

  return [
    "---",
    "type: unifolio-branch",
    `branch: ${branch.id}`,
    `status: ${branch.status}`,
    `category: ${branch.category}`,
    `surface: "${branch.surface}"`,
    "tags: [unifolio/branch]",
    "---",
    "",
    `# ${branch.icon} ${branch.name}`,
    "",
    `> ${branch.tagline}`,
    "",
    "| | |",
    "|---|---|",
    `| **Status** | ${statusLine(branch)} |`,
    `| **Surface** | \`${branch.surface}\` |`,
    `| **Category** | ${CATEGORIES[branch.category].label} |`,
    "",
    "## What it does",
    features,
    "",
    "## Connects to",
    `**Depends on:** ${deps.length ? deps.join(", ") : "—"}`,
    "",
    `**Feeds:** ${feeds.length ? feeds.join(", ") : "—"}`,
    "",
    "## Ideas & backlog",
    ideas || "- [ ] ",
    "",
    "## Working notes",
    "<!-- Decisions, blockers, links — this section is yours to fill. -->",
    "",
  ].join("\n");
}

function renderMermaid(): string {
  const lines: string[] = ["```mermaid", "graph LR"];
  (Object.keys(CATEGORIES) as BranchCategory[]).forEach((cat) => {
    lines.push(`  subgraph ${cat}["${CATEGORIES[cat].label}"]`);
    branchesByCategory(cat).forEach((b) => {
      lines.push(`    ${b.id}["${b.icon} ${b.name}"]`);
    });
    lines.push("  end");
  });
  BRANCHES.forEach((b) => {
    b.dependsOn.forEach((dep) => lines.push(`  ${dep} --> ${b.id}`));
  });
  lines.push("```");
  return lines.join("\n");
}

function renderHqNote(settings: UnifolioSettings): string {
  const lines: string[] = [
    "---",
    "type: unifolio-hq",
    "tags: [unifolio]",
    "---",
    "",
    "# 🧭 Unifolio HQ",
    "",
    "> The whole company on one page. Open the map to work it like a Figma board.",
    "",
    `- 🗺️ [[Unifolio Map.canvas|Open the Unifolio Map]] — every branch as a canvas`,
    "- ▶️ [[Roadmap]] — what is Now / Next / Later",
    "- 💡 [[Ideas Inbox]] — capture and triage ideas",
    `- 📊 \`${portfolioDir(settings.rootFolder)}/\` — imported portfolio snapshots`,
    "- 🧠 [[MASTER_CONTEXT]] — the deeper engineering source of truth",
    "",
    "## Branches",
    "",
  ];

  (Object.keys(CATEGORIES) as BranchCategory[]).forEach((cat) => {
    lines.push(`### ${CATEGORIES[cat].label}`, "", "| Branch | Status | What it is |", "|---|---|---|");
    branchesByCategory(cat).forEach((b) => {
      lines.push(`| [[${b.name}]] | ${statusLine(b)} | ${b.tagline} |`);
    });
    lines.push("");
  });

  lines.push("## Knowledge base", "");
  KB_FOLDERS.forEach((f) => {
    lines.push(
      `- ${f.icon} [[${kbIndexLink(settings.rootFolder, f)}|${f.name}]] — ${f.purpose}`,
    );
  });
  lines.push("");

  lines.push(
    "## Map",
    "",
    renderMermaid(),
    "",
    "## How to use this workspace",
    "",
    "Open the command palette and search `Unifolio`:",
    "",
    "- **New idea** — capture a thought against a branch",
    "- **New plan** — draft a Now / Next / Later plan",
    "- **Import portfolio JSON** — pull a Unifolio backup into the Portfolio folder",
    "- **Rebuild map** — regenerate the canvas after branches change",
    "",
  );
  return lines.join("\n");
}

function renderRoadmapNote(): string {
  const byStatus = (status: Branch["status"]) =>
    BRANCHES.filter((b) => b.status === status).map(
      (b) => `- [[${b.name}]] — ${b.tagline}`,
    );

  return [
    "---",
    "type: unifolio-roadmap",
    "tags: [unifolio/plan]",
    "---",
    "",
    "# 🗺️ Unifolio Roadmap",
    "",
    "> Drag branches and ideas between horizons as priorities shift.",
    "",
    "## ▶️ Now — building",
    ...(byStatus("building").length ? byStatus("building") : ["- _nothing in flight_"]),
    "",
    "## ⏭️ Next — queued",
    "- _Pull ideas from [[Ideas Inbox]] as they get picked up._",
    "",
    "## 🌙 Later — someday",
    ...(byStatus("planned").length ? byStatus("planned") : ["- _parking lot — see [[Ideas Inbox]]_"]),
    "",
    "## ✅ Live — shipped",
    ...byStatus("live"),
    "",
  ].join("\n");
}

function renderIdeasInbox(settings: UnifolioSettings): string {
  const lines: string[] = [
    "---",
    "type: unifolio-ideas-inbox",
    "tags: [unifolio]",
    "---",
    "",
    "# 💡 Ideas Inbox",
    "",
    `> Run **Unifolio: New idea** to add one. Each idea is tagged \`#${settings.ideaTag}\`.`,
    "",
    "## Open ideas",
    "",
    "```dataview",
    "TABLE branch AS Branch, status AS Status, impact AS Impact",
    `FROM #${settings.ideaTag}`,
    'WHERE status != "done"',
    "SORT created DESC",
    "```",
    "",
    "_(The table above needs the Dataview plugin. Without it, ideas still live in "
      + "`" + ideasDir(settings.rootFolder) + "/` as normal notes.)_",
    "",
    "## Seed ideas by branch",
    "",
  ];
  BRANCHES.forEach((b) => {
    if (!b.ideas.length) return;
    lines.push(`### ${b.icon} [[${b.name}]]`);
    b.ideas.forEach((i) => lines.push(`- [ ] ${i}`));
    lines.push("");
  });
  return lines.join("\n");
}

function renderIdeaTemplate(settings: UnifolioSettings): string {
  return [
    "---",
    "type: unifolio-idea",
    "branch: ",
    "status: inbox",
    "impact: ",
    "effort: ",
    "created: ",
    `tags: [${settings.ideaTag}]`,
    "---",
    "",
    "# {{title}}",
    "",
    "**Branch:** ",
    "**Why it matters:** ",
    "",
    "## Context",
    "",
    "## Next step",
    "- [ ] ",
    "",
  ].join("\n");
}

function renderPlanTemplate(): string {
  return [
    "---",
    "type: unifolio-plan",
    "branch: ",
    "horizon: next",
    "status: draft",
    "created: ",
    "tags: [unifolio/plan]",
    "---",
    "",
    "# {{title}}",
    "",
    "**Horizon:** Now / Next / Later",
    "**Branch:** ",
    "",
    "## Goal",
    "",
    "## Steps",
    "- [ ] ",
    "",
    "## Done when",
    "",
  ].join("\n");
}

// ─── Idea / plan note bodies (used by the capture commands) ────────────────

export function renderIdeaNote(
  settings: UnifolioSettings,
  title: string,
  branch: Branch | null,
  impact: string,
): string {
  return [
    "---",
    "type: unifolio-idea",
    `branch: ${branch ? branch.id : ""}`,
    "status: inbox",
    `impact: ${impact}`,
    "effort: ",
    `created: ${today()}`,
    `tags: [${settings.ideaTag}]`,
    "---",
    "",
    `# 💡 ${title}`,
    "",
    `**Branch:** ${branch ? `[[${branch.name}]]` : "_unassigned_"}`,
    `**Impact:** ${impact}`,
    "",
    "## Why it matters",
    "",
    "## Context",
    "",
    "## Next step",
    "- [ ] ",
    "",
  ].join("\n");
}

export function renderPlanNote(
  title: string,
  branch: Branch | null,
  horizon: string,
): string {
  return [
    "---",
    "type: unifolio-plan",
    `branch: ${branch ? branch.id : ""}`,
    `horizon: ${horizon}`,
    "status: draft",
    `created: ${today()}`,
    "tags: [unifolio/plan]",
    "---",
    "",
    `# 🗺️ ${title}`,
    "",
    `**Horizon:** ${horizon}`,
    `**Branch:** ${branch ? `[[${branch.name}]]` : "_unassigned_"}`,
    "",
    "## Goal",
    "",
    "## Steps",
    "- [ ] ",
    "",
    "## Done when",
    "",
  ].join("\n");
}

// ─── Knowledge base renderers ─────────────────────────────────────────────

function renderMasterContext(settings: UnifolioSettings): string {
  const root = settings.rootFolder;
  return [
    "---",
    "type: unifolio-master-context",
    "tags: [unifolio]",
    "---",
    "",
    "# 🧠 MASTER_CONTEXT",
    "",
    "> The human-readable source of truth for Unifolio. Start here.",
    "",
    "**For Claude / AI:** the file Claude Code reads automatically is `CLAUDE.md`",
    "at the repo root — keep that one lean and factual. This note is the deeper,",
    "evolving context for you.",
    "",
    "## Quick links",
    "- 🧭 [[Unifolio HQ]] — branch index + map",
    "- 🗺️ [[Unifolio Map.canvas|The canvas]]",
    "- ▶️ [[Roadmap]]",
    "- 💡 [[Ideas Inbox]]",
    "",
    "## Knowledge base",
    ...KB_FOLDERS.map(
      (f) => `- ${f.icon} [[${kbIndexLink(root, f)}|${f.name}]] — ${f.purpose}`,
    ),
    "",
    "## How to keep this useful",
    "- One topic per note. Link liberally.",
    "- Log every durable decision in **Decisions/** as an ADR.",
    "- Start each work session with a note in **Sessions/**.",
    "- When something breaks, file it in **Bugs/**.",
    "- Keep the repo's `CLAUDE.md` in sync with what stabilises here.",
    "",
  ].join("\n");
}

function renderKbIndex(folder: KbFolder): string {
  const hints: Record<string, string> = {
    Decisions: "Run **Unifolio: New decision** to add an Architecture Decision Record.",
    Bugs: "Run **Unifolio: New bug** to file a defect.",
    Sessions: "Run **Unifolio: New session log** to start a session note.",
  };
  return [
    "---",
    "type: unifolio-kb-index",
    `kb: ${folder.name.toLowerCase()}`,
    "tags: [unifolio/kb]",
    "---",
    "",
    `# ${folder.icon} ${folder.name}`,
    "",
    `> ${folder.purpose}`,
    "",
    hints[folder.name] ?? "Add notes to this folder — one topic per note, link liberally.",
    "",
  ].join("\n");
}

export function renderDecisionNote(
  _settings: UnifolioSettings,
  title: string,
  branch: Branch | null,
  status: string,
): string {
  return [
    "---",
    "type: unifolio-decision",
    `branch: ${branch ? branch.id : ""}`,
    `status: ${status}`,
    `created: ${today()}`,
    "tags: [unifolio/decision]",
    "---",
    "",
    `# ⚖️ ${title}`,
    "",
    `**Status:** ${status} · **Branch:** ${branch ? `[[${branch.name}]]` : "_unassigned_"} · **Date:** ${today()}`,
    "",
    "## Context",
    "_What forced this decision? What constraints are in play?_",
    "",
    "## Decision",
    "_What we are doing._",
    "",
    "## Consequences",
    "_What this makes easy, what it makes hard, what we accept._",
    "",
    "## Alternatives considered",
    "- ",
    "",
  ].join("\n");
}

export function renderBugNote(
  _settings: UnifolioSettings,
  title: string,
  branch: Branch | null,
  severity: string,
): string {
  return [
    "---",
    "type: unifolio-bug",
    `branch: ${branch ? branch.id : ""}`,
    `severity: ${severity}`,
    "status: open",
    `created: ${today()}`,
    "tags: [unifolio/bug]",
    "---",
    "",
    `# 🐞 ${title}`,
    "",
    `**Severity:** ${severity} · **Status:** open · **Branch:** ${branch ? `[[${branch.name}]]` : "_unassigned_"}`,
    "",
    "## Symptom",
    "_What the user sees._",
    "",
    "## Repro steps",
    "1. ",
    "",
    "## Expected vs actual",
    "- Expected: ",
    "- Actual: ",
    "",
    "## Root cause",
    "_Filled once diagnosed._",
    "",
    "## Fix",
    "- [ ] ",
    "",
  ].join("\n");
}

export function renderSessionNote(): string {
  return [
    "---",
    "type: unifolio-session",
    `date: ${today()}`,
    "tags: [unifolio/session]",
    "---",
    "",
    `# 📓 Session — ${today()}`,
    "",
    "## Focus",
    "_What this session is about._",
    "",
    "## What changed",
    "- ",
    "",
    "## Decisions",
    "_Log anything durable as a note in Decisions/._",
    "",
    "## Open threads → next session",
    "- ",
    "",
    "## Links",
    "- ",
    "",
  ].join("\n");
}

function renderDecisionTemplate(): string {
  return [
    "---",
    "type: unifolio-decision",
    "branch: ",
    "status: Proposed",
    "created: ",
    "tags: [unifolio/decision]",
    "---",
    "",
    "# ⚖️ {{title}}",
    "",
    "## Context",
    "",
    "## Decision",
    "",
    "## Consequences",
    "",
    "## Alternatives considered",
    "- ",
    "",
  ].join("\n");
}

function renderBugTemplate(): string {
  return [
    "---",
    "type: unifolio-bug",
    "branch: ",
    "severity: Medium",
    "status: open",
    "created: ",
    "tags: [unifolio/bug]",
    "---",
    "",
    "# 🐞 {{title}}",
    "",
    "## Symptom",
    "",
    "## Repro steps",
    "1. ",
    "",
    "## Expected vs actual",
    "",
    "## Root cause",
    "",
    "## Fix",
    "- [ ] ",
    "",
  ].join("\n");
}

function renderSessionTemplate(): string {
  return [
    "---",
    "type: unifolio-session",
    "date: ",
    "tags: [unifolio/session]",
    "---",
    "",
    "# 📓 Session — {{date}}",
    "",
    "## Focus",
    "",
    "## What changed",
    "- ",
    "",
    "## Decisions",
    "- ",
    "",
    "## Open threads → next session",
    "- ",
    "",
  ].join("\n");
}

// ─── Workspace setup ──────────────────────────────────────────────────────

export interface SetupResult {
  hqFile: TFile;
  created: number;
  skipped: number;
}

export async function setupWorkspace(
  app: App,
  settings: UnifolioSettings,
): Promise<SetupResult> {
  const root = settings.rootFolder;
  let created = 0;
  let skipped = 0;

  for (const dir of [
    root,
    branchesDir(root),
    ideasDir(root),
    plansDir(root),
    portfolioDir(root),
    templatesDir(root),
    kbDir(root),
  ]) {
    await ensureFolder(app, dir);
  }
  for (const folder of KB_FOLDERS) {
    await ensureFolder(app, kbFolderDir(root, folder));
  }

  const track = (r: { created: boolean }) => (r.created ? created++ : skipped++);

  for (const branch of BRANCHES) {
    track(await ensureFile(app, branchNotePath(root, branch), renderBranchNote(branch)));
  }
  track(await ensureFile(app, roadmapPath(root), renderRoadmapNote()));
  track(await ensureFile(app, ideasInboxPath(root), renderIdeasInbox(settings)));
  track(await ensureFile(app, ideaTemplatePath(root), renderIdeaTemplate(settings)));
  track(await ensureFile(app, planTemplatePath(root), renderPlanTemplate()));
  track(await ensureFile(app, decisionTemplatePath(root), renderDecisionTemplate()));
  track(await ensureFile(app, bugTemplatePath(root), renderBugTemplate()));
  track(await ensureFile(app, sessionTemplatePath(root), renderSessionTemplate()));

  for (const folder of KB_FOLDERS) {
    track(await ensureFile(app, kbIndexPath(root, folder), renderKbIndex(folder)));
  }
  track(await ensureFile(app, masterContextPath(root), renderMasterContext(settings)));

  const hq = await ensureFile(app, hqNotePath(root), renderHqNote(settings));
  track(hq);

  return { hqFile: hq.file, created, skipped };
}
