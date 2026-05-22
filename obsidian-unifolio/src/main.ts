import { Modal, Notice, Plugin, Setting, TFile, normalizePath } from "obsidian";
import { DEFAULT_SETTINGS, UnifolioSettings, UnifolioSettingTab } from "./settings";
import {
  bugsDir,
  canvasPath,
  decisionsDir,
  ensureFile,
  ensureFolder,
  hqNotePath,
  ideasDir,
  plansDir,
  renderBugNote,
  renderDecisionNote,
  renderIdeaNote,
  renderPlanNote,
  renderSessionNote,
  sessionsDir,
  setupWorkspace,
  today,
} from "./scaffold";
import { buildCanvas } from "./canvas";
import { importPortfolio } from "./portfolio";
import { Branch, BRANCHES, branchById } from "./model";

export default class UnifolioPlugin extends Plugin {
  settings: UnifolioSettings = DEFAULT_SETTINGS;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.addSettingTab(new UnifolioSettingTab(this.app, this));

    this.addRibbonIcon("compass", "Unifolio workspace", () => this.openOrSetup());

    this.addCommand({ id: "setup-workspace", name: "Set up workspace", callback: () => this.runSetup() });
    this.addCommand({ id: "rebuild-map", name: "Rebuild map (canvas)", callback: () => this.rebuildMap() });
    this.addCommand({ id: "open-hq", name: "Open HQ", callback: () => this.openOrSetup() });
    this.addCommand({
      id: "open-map",
      name: "Open map (canvas)",
      callback: () => this.openFile(canvasPath(this.settings.rootFolder)),
    });
    this.addCommand({ id: "new-idea", name: "New idea", callback: () => new CaptureModal(this, IDEA).open() });
    this.addCommand({ id: "new-plan", name: "New plan", callback: () => new CaptureModal(this, PLAN).open() });
    this.addCommand({
      id: "new-decision",
      name: "New decision",
      callback: () => new CaptureModal(this, DECISION).open(),
    });
    this.addCommand({ id: "new-bug", name: "New bug", callback: () => new CaptureModal(this, BUG).open() });
    this.addCommand({
      id: "new-session",
      name: "New session log",
      callback: () => this.newSessionLog(),
    });
    this.addCommand({
      id: "import-portfolio",
      name: "Import portfolio JSON",
      callback: () => new ImportModal(this).open(),
    });
  }

  async loadSettings(): Promise<void> {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  // ─── Workspace actions ──────────────────────────────────────────────────

  async runSetup(): Promise<void> {
    try {
      const res = await setupWorkspace(this.app, this.settings);
      await ensureFile(this.app, canvasPath(this.settings.rootFolder), buildCanvas(this.settings));
      new Notice(`Unifolio workspace ready — ${res.created} created, ${res.skipped} kept.`);
      if (this.settings.openHqOnSetup) {
        await this.openFile(hqNotePath(this.settings.rootFolder));
      }
    } catch (e) {
      new Notice(`Unifolio setup failed: ${(e as Error).message}`);
    }
  }

  async rebuildMap(): Promise<void> {
    try {
      await setupWorkspace(this.app, this.settings);
      await ensureFile(
        this.app,
        canvasPath(this.settings.rootFolder),
        buildCanvas(this.settings),
        true,
      );
      new Notice("Unifolio map rebuilt.");
      await this.openFile(canvasPath(this.settings.rootFolder));
    } catch (e) {
      new Notice(`Unifolio rebuild failed: ${(e as Error).message}`);
    }
  }

  async openOrSetup(): Promise<void> {
    const hq = this.app.vault.getAbstractFileByPath(
      normalizePath(hqNotePath(this.settings.rootFolder)),
    );
    if (hq instanceof TFile) {
      await this.openFile(hqNotePath(this.settings.rootFolder));
    } else {
      await this.runSetup();
    }
  }

  async newSessionLog(): Promise<void> {
    try {
      const path = await this.uniquePath(
        sessionsDir(this.settings.rootFolder),
        `Session ${today()}`,
      );
      await this.createAndOpen(path, renderSessionNote());
    } catch (e) {
      new Notice(`Could not create session log: ${(e as Error).message}`);
    }
  }

  // ─── File helpers ───────────────────────────────────────────────────────

  async openFile(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
    if (file instanceof TFile) {
      await this.app.workspace.getLeaf(false).openFile(file);
    }
  }

  safeName(title: string): string {
    return title.replace(/[\\/:*?"<>|#^[\]]/g, "").trim() || "Untitled";
  }

  async uniquePath(dir: string, title: string): Promise<string> {
    await ensureFolder(this.app, dir);
    const base = this.safeName(title);
    let candidate = `${dir}/${base}.md`;
    let n = 2;
    while (this.app.vault.getAbstractFileByPath(normalizePath(candidate))) {
      candidate = `${dir}/${base} (${n}).md`;
      n++;
    }
    return candidate;
  }

  async createAndOpen(path: string, content: string): Promise<void> {
    const norm = normalizePath(path);
    const cut = norm.lastIndexOf("/");
    if (cut > 0) await ensureFolder(this.app, norm.slice(0, cut));
    const { file } = await ensureFile(this.app, norm, content);
    await this.app.workspace.getLeaf(false).openFile(file);
  }
}

// ─── Capture (idea / plan / decision / bug) ───────────────────────────────

interface CaptureKind {
  heading: string;
  placeholder: string;
  extraLabel: string;
  extraOptions: string[];
  dir: (s: UnifolioSettings) => string;
  build: (s: UnifolioSettings, title: string, branch: Branch | null, extra: string) => string;
}

const IDEA: CaptureKind = {
  heading: "💡 New Unifolio idea",
  placeholder: "Short title…",
  extraLabel: "Impact",
  extraOptions: ["High", "Medium", "Low"],
  dir: (s) => ideasDir(s.rootFolder),
  build: (s, t, b, x) => renderIdeaNote(s, t, b, x),
};

const PLAN: CaptureKind = {
  heading: "🗺️ New Unifolio plan",
  placeholder: "What are you planning?",
  extraLabel: "Horizon",
  extraOptions: ["Now", "Next", "Later"],
  dir: (s) => plansDir(s.rootFolder),
  build: (_s, t, b, x) => renderPlanNote(t, b, x),
};

const DECISION: CaptureKind = {
  heading: "⚖️ New decision (ADR)",
  placeholder: "The decision, stated as a title…",
  extraLabel: "Status",
  extraOptions: ["Proposed", "Accepted", "Superseded"],
  dir: (s) => decisionsDir(s.rootFolder),
  build: (s, t, b, x) => renderDecisionNote(s, t, b, x),
};

const BUG: CaptureKind = {
  heading: "🐞 New bug",
  placeholder: "Short description of the bug…",
  extraLabel: "Severity",
  extraOptions: ["Critical", "High", "Medium", "Low"],
  dir: (s) => bugsDir(s.rootFolder),
  build: (s, t, b, x) => renderBugNote(s, t, b, x),
};

class CaptureModal extends Modal {
  private plugin: UnifolioPlugin;
  private kind: CaptureKind;
  private title = "";
  private branchId = "";
  private extra: string;

  constructor(plugin: UnifolioPlugin, kind: CaptureKind) {
    super(plugin.app);
    this.plugin = plugin;
    this.kind = kind;
    this.extra = kind.extraOptions[0];
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("unifolio-modal");
    contentEl.createEl("h3", { text: this.kind.heading });

    new Setting(contentEl).setName("Title").addText((t) => {
      t.setPlaceholder(this.kind.placeholder).onChange((v) => (this.title = v));
      window.setTimeout(() => t.inputEl.focus(), 0);
    });

    new Setting(contentEl).setName("Branch").addDropdown((d) => {
      d.addOption("", "— unassigned —");
      BRANCHES.forEach((b) => d.addOption(b.id, `${b.icon} ${b.name}`));
      d.onChange((v) => (this.branchId = v));
    });

    new Setting(contentEl).setName(this.kind.extraLabel).addDropdown((d) => {
      this.kind.extraOptions.forEach((o) => d.addOption(o, o));
      d.setValue(this.extra);
      d.onChange((v) => (this.extra = v));
    });

    new Setting(contentEl).addButton((b) =>
      b
        .setButtonText("Create")
        .setCta()
        .onClick(() => this.submit()),
    );
  }

  private async submit(): Promise<void> {
    if (!this.title.trim()) {
      new Notice("Give it a title.");
      return;
    }
    const branch: Branch | null = branchById(this.branchId) ?? null;
    const content = this.kind.build(this.plugin.settings, this.title.trim(), branch, this.extra);
    const path = await this.plugin.uniquePath(
      this.kind.dir(this.plugin.settings),
      this.title.trim(),
    );
    this.close();
    await this.plugin.createAndOpen(path, content);
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

// ─── Portfolio import ─────────────────────────────────────────────────────

class ImportModal extends Modal {
  private plugin: UnifolioPlugin;
  private text = "";

  constructor(plugin: UnifolioPlugin) {
    super(plugin.app);
    this.plugin = plugin;
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("unifolio-modal");
    contentEl.createEl("h3", { text: "📊 Import Unifolio portfolio" });

    contentEl.createDiv({
      cls: "unifolio-hint",
      text:
        "In Unifolio: Settings → Export My Data → Full JSON Backup. Open the downloaded file, copy everything, and paste it below.",
    });

    const textarea = contentEl.createEl("textarea", {
      attr: { placeholder: '{ "source": "Unifolio", "holdings": [ … ] }' },
    });
    textarea.addEventListener("input", () => (this.text = textarea.value));

    const actions = contentEl.createDiv({ cls: "unifolio-actions" });
    const button = actions.createEl("button", { text: "Import", cls: "mod-cta" });
    button.addEventListener("click", () => this.submit());
  }

  private async submit(): Promise<void> {
    if (!this.text.trim()) {
      new Notice("Paste your Unifolio JSON backup first.");
      return;
    }
    try {
      const res = await importPortfolio(this.app, this.plugin.settings, this.text);
      new Notice(
        `Imported ${res.holdings} holdings, ${res.transactions} transactions, ${res.accounts} accounts.`,
      );
      this.close();
      await this.plugin.openFile(res.snapshotPath);
    } catch (e) {
      new Notice(`Import failed: ${(e as Error).message}`);
    }
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
