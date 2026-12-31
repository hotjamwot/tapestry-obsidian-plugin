import { Notice, Plugin } from 'obsidian';
import {
	DEFAULT_SETTINGS,
	TapestrySettingTab,
	type TapestrySettings,
} from './settings';
import { PANEL_VIEW_TYPE, TapestryPanelView } from './panel';
import { MAP_VIEW_TYPE, TapestryMapView } from './map';
import { BINDER_VIEW_TYPE, TapestryBinderView } from './binder';
import { getBookFolder } from './book';
import { checkBook } from './renumber';
import { CheckBookModal } from './renumber-ui';
import { createChapterOutline } from './outline-create';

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

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new TapestrySettingTab(this.app, this));

		this.registerView(PANEL_VIEW_TYPE, (leaf) => new TapestryPanelView(leaf, this));
		this.registerView(
			BINDER_VIEW_TYPE,
			(leaf) => new TapestryBinderView(leaf, this),
		);

		this.registerBasesView(MAP_VIEW_TYPE, {
			name: 'Story map',
			icon: 'route',
			factory: (controller, containerEl) =>
				new TapestryMapView(controller, containerEl, this),
		});

		this.addCommand({
			id: 'toggle-panel',
			name: 'Toggle panel',
			callback: () => {
				void this.togglePanel();
			},
		});

		this.addCommand({
			id: 'open-binder',
			name: 'Open binder',
			callback: () => {
				void this.openBinder();
			},
		});

		this.addCommand({
			id: 'check-book',
			name: 'Check book',
			callback: () => {
				void this.checkActiveBook();
			},
		});

		this.addCommand({
			id: 'create-chapter-outline',
			name: 'Create chapter outline',
			callback: () => {
				void createChapterOutline(this.app, this.app.workspace.getActiveFile());
			},
		});
	}

	/** Runs Check book read-only on the active chapter's book, then reports. */
	async checkActiveBook(): Promise<void> {
		const active = this.app.workspace.getActiveFile();
		const book = active ? getBookFolder(active) : null;
		if (!active || !book) {
			new Notice('Open a chapter in the book to check.');
			return;
		}
		const report = await checkBook(this.app, book);
		new CheckBookModal(this.app, report).open();
	}

	/** Opens the binder in the left sidebar, or reveals it when already open. */
	async openBinder(): Promise<void> {
		const { workspace } = this.app;
		const existing = workspace.getLeavesOfType(BINDER_VIEW_TYPE)[0];
		if (existing) {
			void workspace.revealLeaf(existing);
			workspace.setActiveLeaf(existing);
			return;
		}
		const leaf = workspace.getLeftLeaf(false);
		if (!leaf) {
			return;
		}
		await leaf.setViewState({ type: BINDER_VIEW_TYPE, active: true });
		void workspace.revealLeaf(leaf);
		workspace.setActiveLeaf(leaf);
	}

	/** Toggles the panel in the right sidebar, or reveals it when already open. */
	async togglePanel(): Promise<void> {
		const { workspace } = this.app;
		const existing = workspace.getLeavesOfType(PANEL_VIEW_TYPE)[0];
		if (existing) {
			existing.detach();
			return;
		}
		const leaf = workspace.getRightLeaf(false);
		if (!leaf) {
			return;
		}
		await leaf.setViewState({ type: PANEL_VIEW_TYPE, active: true });
		void workspace.revealLeaf(leaf);
		workspace.setActiveLeaf(leaf);
	}

	onunload() {
		// Views detach themselves; no panel element to remove.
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
