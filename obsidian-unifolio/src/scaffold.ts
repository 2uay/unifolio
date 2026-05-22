import { App, normalizePath, TFile } from "obsidian";
import {
  Branch,
  BRANCHES,
  CATEGORIES,
  BranchCategory,
  STATUS_META,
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
  ]) {
    await ensureFolder(app, dir);
  }

  const track = (r: { created: boolean }) => (r.created ? created++ : skipped++);

  for (const branch of BRANCHES) {
    track(await ensureFile(app, branchNotePath(root, branch), renderBranchNote(branch)));
  }
  track(await ensureFile(app, roadmapPath(root), renderRoadmapNote()));
  track(await ensureFile(app, ideasInboxPath(root), renderIdeasInbox(settings)));
  track(await ensureFile(app, ideaTemplatePath(root), renderIdeaTemplate(settings)));
  track(await ensureFile(app, planTemplatePath(root), renderPlanTemplate()));

  const hq = await ensureFile(app, hqNotePath(root), renderHqNote(settings));
  track(hq);

  return { hqFile: hq.file, created, skipped };
}
