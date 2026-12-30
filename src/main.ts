import { Plugin } from 'obsidian';
import {
	DEFAULT_SETTINGS,
	TapestrySettingTab,
	type TapestrySettings,
} from './settings';
import { TapestryPanel } from './panel';

/**
 * Tapestry entry point.
 *
 * Increment 0 registered the settings tab.
 * Increment 1 adds the floating metadata panel.
 * Later increments add the binder and the book map.
 * See the spec in the Nexus vault, `copilot/projects/Tapestry/`.
 */
export default class TapestryPlugin extends Plugin {
	/** The current settings, loaded in {@link TapestryPlugin.onload}. */
	settings!: TapestrySettings;
	/** The floating panel, created in {@link TapestryPlugin.onload}. */
	panel!: TapestryPanel;

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new TapestrySettingTab(this.app, this));

		this.panel = new TapestryPanel(this);
		this.panel.register();

		this.addCommand({
			id: 'toggle-panel',
			name: 'Toggle panel',
			callback: () => {
				this.panel.toggle();
			},
		});
	}

	onunload() {
		this.panel?.destroy();
	}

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
