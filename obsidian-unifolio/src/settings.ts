import { App, PluginSettingTab, Setting } from "obsidian";
import type UnifolioPlugin from "./main";

export interface UnifolioSettings {
  /** Top-level folder all generated notes live under. */
  rootFolder: string;
  /** Tag applied to captured ideas. */
  ideaTag: string;
  /** Default currency label used in portfolio snapshots. */
  baseCurrency: string;
  /** Open the HQ note automatically after a workspace setup. */
  openHqOnSetup: boolean;
}

export const DEFAULT_SETTINGS: UnifolioSettings = {
  rootFolder: "Unifolio",
  ideaTag: "unifolio/idea",
  baseCurrency: "CAD",
  openHqOnSetup: true,
};

export class UnifolioSettingTab extends PluginSettingTab {
  plugin: UnifolioPlugin;

  constructor(app: App, plugin: UnifolioPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("Workspace folder")
      .setDesc("Top-level folder for the generated Unifolio map, branches, ideas and plans.")
      .addText((text) =>
        text
          .setPlaceholder("Unifolio")
          .setValue(this.plugin.settings.rootFolder)
          .onChange(async (value) => {
            this.plugin.settings.rootFolder = value.trim() || "Unifolio";
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Idea tag")
      .setDesc("Tag added to every idea note you capture.")
      .addText((text) =>
        text
          .setPlaceholder("unifolio/idea")
          .setValue(this.plugin.settings.ideaTag)
          .onChange(async (value) => {
            this.plugin.settings.ideaTag = value.trim().replace(/^#/, "") || "unifolio/idea";
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Base currency")
      .setDesc("Currency label shown on portfolio snapshots imported from a Unifolio JSON backup.")
      .addText((text) =>
        text
          .setPlaceholder("CAD")
          .setValue(this.plugin.settings.baseCurrency)
          .onChange(async (value) => {
            this.plugin.settings.baseCurrency = value.trim().toUpperCase() || "CAD";
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Open HQ after setup")
      .setDesc("Open the Unifolio HQ note automatically once the workspace is built.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.openHqOnSetup).onChange(async (value) => {
          this.plugin.settings.openHqOnSetup = value;
          await this.plugin.saveSettings();
        }),
      );
  }
}
