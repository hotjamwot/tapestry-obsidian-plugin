import { App, PluginSettingTab, Setting } from 'obsidian';
import type TapestryPlugin from './main';

/** Presentation-only settings. Nothing here is canon. See spec section 5. */
export interface TapestrySettings {
	/** Hex colour per `story-pov` value, for example `"Carys": "#4f83cc"`. */
	povColours: Record<string, string>;
	/** Colour for a POV with no entry in `povColours`. */
	defaultPovColour: string;
	/** Chapter writing column width in rem. Presentation only. */
	chapterLineWidth: number;
	/** Folded act numbers per book title, saved by the binder later. */
	binderCollapsed: Record<string, number[]>;
}

/** The spec section 5 defaults. */
export const DEFAULT_SETTINGS: TapestrySettings = {
	povColours: { Carys: '#4f83cc', Dom: '#c26b6b' },
	defaultPovColour: '#8a8a8a',
	chapterLineWidth: 45,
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

		for (const [initialName, hex] of Object.entries(settings.povColours)) {
			// Per-row mutable name. A rename updates this object and the
			// settings map only. It never re-renders the tab, so typing
			// keeps focus. Sibling controls read row.name at call time.
			const row: { name: string; timer: number | undefined } = {
				name: initialName,
				timer: undefined,
			};

			const setting = new Setting(containerEl);
			const swatchEl = setting.controlEl.createSpan({
				cls: 'tapestry-pov-swatch',
			});
			swatchEl.style.backgroundColor = hex;

			let commitName: (value: string) => Promise<void> = async () => {};

			setting
				.addText((text) => {
					commitName = async (value: string) => {
						const trimmed = value.trim();
						if (!trimmed || trimmed === row.name) {
							return;
						}
						if (settings.povColours[trimmed] !== undefined) {
							text.setValue(row.name);
							return;
						}
						const rebuilt: Record<string, string> = {};
						for (const [key, colour] of Object.entries(
							settings.povColours,
						)) {
							rebuilt[key === row.name ? trimmed : key] = colour;
						}
						settings.povColours = rebuilt;
						row.name = trimmed;
						await this.plugin.saveSettings();
					};
					text.setValue(row.name).onChange((value) => {
						if (row.timer !== undefined) {
							window.clearTimeout(row.timer);
						}
						row.timer = window.setTimeout(() => {
							void commitName(value);
						}, 500);
					});
					text.inputEl.addEventListener('blur', () => {
						if (row.timer !== undefined) {
							window.clearTimeout(row.timer);
						}
						void commitName(text.getValue());
					});
					text.inputEl.addEventListener('keydown', (evt) => {
						if (evt.key === 'Enter') {
							text.inputEl.blur();
						}
					});
				})
				.addColorPicker((picker) =>
					picker.setValue(hex).onChange(async (value) => {
						settings.povColours[row.name] = value;
						swatchEl.style.backgroundColor = value;
						await this.plugin.saveSettings();
					}),
				)
				.addExtraButton((button) =>
					button
						.setIcon('trash-2')
						.setTooltip(`Remove ${row.name}`)
						.onClick(async () => {
							if (row.timer !== undefined) {
								window.clearTimeout(row.timer);
							}
							delete settings.povColours[row.name];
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

		new Setting(containerEl)
			.setName('Chapter line width')
			.setDesc(
				'Writing column width for chapter files, in rem. Applies live while a chapter is open. Other files keep the theme width.',
			)
			.addSlider((slider) =>
				slider
					.setLimits(30, 70, 1)
					.setValue(settings.chapterLineWidth)
					.onChange(async (value) => {
						settings.chapterLineWidth = value;
						this.plugin.applyChapterLineWidth();
						await this.plugin.saveSettings();
					}),
			);

		containerEl.createEl('p', {
			text: 'Binder fold state saves here. No canon lives in settings.',
		});
	}
}
