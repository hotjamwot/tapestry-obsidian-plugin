import { App, PluginSettingTab, Setting } from 'obsidian';
import type TapestryPlugin from './main';

/** Presentation-only settings. Nothing here is canon. See spec section 5. */
export interface TapestrySettings {
	/** Hex colour per `story-pov` value, for example `"Carys": "#4f83cc"`. */
	povColours: Record<string, string>;
	/** Colour for a POV with no entry in `povColours`. */
	defaultPovColour: string;
	/** Floating panel position, saved by the panel in a later increment. */
	panelPosition: { x: number; y: number };
	/** Folded act numbers per book title, saved by the binder later. */
	binderCollapsed: Record<string, number[]>;
}

/** The spec section 5 defaults. */
export const DEFAULT_SETTINGS: TapestrySettings = {
	povColours: { Carys: '#4f83cc', Dom: '#c26b6b' },
	defaultPovColour: '#8a8a8a',
	panelPosition: { x: 40, y: 80 },
	binderCollapsed: { 'Portugal Fires': [3, 4] },
};

/** The plugin tab in the Obsidian settings window. */
export class TapestrySettingTab extends PluginSettingTab {
	plugin: TapestryPlugin;

	constructor(app: App, plugin: TapestryPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	/** Builds the tab content each time the user opens it. */
	display(): void {
		const { containerEl } = this;
		const settings = this.plugin.settings;

		containerEl.empty();

		new Setting(containerEl)
			.setName('POV colours')
			.setDesc('One hex colour per story POV. Presentation only.');

		for (const [name, hex] of Object.entries(settings.povColours)) {
			new Setting(containerEl)
				.addText((text) =>
					text.setValue(name).onChange(async (value) => {
						const trimmed = value.trim();
						if (
							!trimmed ||
							trimmed === name ||
							settings.povColours[trimmed] !== undefined
						) {
							this.display();
							return;
						}
						const rebuilt: Record<string, string> = {};
						for (const [key, colour] of Object.entries(
							settings.povColours,
						)) {
							rebuilt[key === name ? trimmed : key] = colour;
						}
						settings.povColours = rebuilt;
						await this.plugin.saveSettings();
						this.display();
					}),
				)
				.addColorPicker((picker) =>
					picker.setValue(hex).onChange(async (value) => {
						settings.povColours[name] = value;
						await this.plugin.saveSettings();
					}),
				)
				.addExtraButton((button) =>
					button
						.setIcon('trash-2')
						.setTooltip(`Remove ${name}`)
						.onClick(async () => {
							delete settings.povColours[name];
							await this.plugin.saveSettings();
							this.display();
						}),
				);
		}

		new Setting(containerEl).addButton((button) =>
			button.setButtonText('Add POV').onClick(async () => {
				let name = 'New POV';
				let suffix = 2;
				while (settings.povColours[name] !== undefined) {
					name = `New POV ${suffix}`;
					suffix += 1;
				}
				settings.povColours[name] = settings.defaultPovColour;
				await this.plugin.saveSettings();
				this.display();
			}),
		);

		new Setting(containerEl)
			.setName('Default POV colour')
			.setDesc('Used when a chapter POV has no colour above.')
			.addColorPicker((picker) =>
				picker
					.setValue(settings.defaultPovColour)
					.onChange(async (value) => {
						settings.defaultPovColour = value;
						await this.plugin.saveSettings();
					}),
			);

		containerEl.createEl('p', {
			text: 'Panel position and binder fold state will save here automatically. No canon lives in settings.',
		});
	}
}
