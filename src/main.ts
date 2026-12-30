import { Plugin } from 'obsidian';
import {
	DEFAULT_SETTINGS,
	TapestrySettingTab,
	type TapestrySettings,
} from './settings';

/**
 * Tapestry entry point.
 *
 * Increment 0 registers only the settings tab.
 * Later increments add the floating panel, the binder and the book map.
 * See the spec in the Nexus vault, `copilot/projects/Tapestry/`.
 */
export default class TapestryPlugin extends Plugin {
	/** The current settings, loaded in {@link TapestryPlugin.onload}. */
	settings!: TapestrySettings;

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new TapestrySettingTab(this.app, this));
	}

	onunload() {}

	/**
	 * Loads saved settings over a deep copy of the defaults.
	 * A saved `povColours` map replaces the default map whole.
	 * A deleted POV must stay deleted.
	 */
	async loadSettings() {
		const defaults: TapestrySettings = {
			povColours: { ...DEFAULT_SETTINGS.povColours },
			defaultPovColour: DEFAULT_SETTINGS.defaultPovColour,
			panelPosition: { ...DEFAULT_SETTINGS.panelPosition },
			binderCollapsed: { ...DEFAULT_SETTINGS.binderCollapsed },
		};
		const saved = (await this.loadData()) as Partial<TapestrySettings> | null;
		this.settings = Object.assign(defaults, saved ?? {});
	}

	/** Saves the current settings to the plugin `data.json`. */
	async saveSettings() {
		await this.saveData(this.settings);
	}
}
