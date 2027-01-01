import { Notice, Plugin, TFile } from 'obsidian';
import {
	DEFAULT_SETTINGS,
	TapestrySettingTab,
	type TapestrySettings,
} from './settings';
import { PANEL_VIEW_TYPE, TapestryPanelView } from './panel';
import { MAP_VIEW_TYPE, TapestryMapView } from './map';
import { BINDER_VIEW_TYPE, TapestryBinderView } from './binder';
import { frontmatterOf, getBookFolder, getBooks, isChapterFile } from './book';
import { buildRepairPlan, checkBook, executeRepairPlan } from './renumber';
import { CheckBookModal, ReportModal } from './renumber-ui';
import { createChapterOutline } from './outline-create';
import { chapterEditorExtension } from './chapter-editor';

/**
 * Tapestry entry point.
 *
 * Increment 0 registered the settings tab.
 * Increment 1 adds the floating metadata panel.
 * Later increments add the binder and the book map.
 * See the spec in the Nexus vault, `copilot/projects/Tapestry/`.
 */
/** Workspace class that applies the chapter font while a chapter is active. */
const CHAPTER_FONT_CLASS = 'tapestry-chapter-font';

export default class TapestryPlugin extends Plugin {
	/** The current settings, loaded in {@link TapestryPlugin.onload}. */
	settings!: TapestrySettings;

	async onload() {
		await this.loadSettings();
		this.addSettingTab(new TapestrySettingTab(this.app, this));

		this.registerEvent(
			this.app.workspace.on('file-open', () => this.syncChapterFont()),
		);
		this.registerEditorExtension(chapterEditorExtension(this));
		this.syncChapterFont();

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

		this.addCommand({
			id: 'open-story-map',
			name: 'Open story map',
			callback: () => {
				void this.openStoryMap();
			},
		});
	}

	/** Runs Check book read-only on the active chapter's book, then reports. Offers repair. */
	async checkActiveBook(): Promise<void> {
		const active = this.app.workspace.getActiveFile();
		const book = active ? getBookFolder(active) : null;
		if (!active || !book) {
			new Notice('Open a chapter in the book to check.');
			return;
		}
		const report = await checkBook(this.app, book);
		if (report.drifts.length === 0) {
			new CheckBookModal(this.app, report, null, null).open();
			return;
		}
		const result = await buildRepairPlan(this.app, book);
		if ('error' in result) {
			new Notice(`Tapestry: ${result.error} Check book still reports drift.`);
			new CheckBookModal(this.app, report, null, null).open();
			return;
		}
		new CheckBookModal(this.app, report, result.plan, () => {
			void this.executeRepair(book, result.plan);
		}).open();
	}

	/** Executes a confirmed repair, then re-checks and reports what remains. */
	async executeRepair(book: import('obsidian').TFolder, plan: import('./renumber').RepairPlan): Promise<void> {
		try {
			await executeRepairPlan(this.app, plan);
		} catch (error) {
			new Notice(
				`Tapestry repair failed: ${error instanceof Error ? error.message : String(error)}`,
			);
			return;
		}
		const after = await checkBook(this.app, book);
		const lines = after.drifts.map(
			(drift) => `${drift.path} [${drift.kind}] ${drift.detail}`,
		);
		new ReportModal(
			this.app,
			'Repair complete',
			[],
			0,
			lines.length > 0
				? [`${lines.length} drift(s) remain.`, ...lines]
				: ['No drift remains. Filename, number, H1 and Outline agree.'],
		).open();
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

	/**
	 * Opens a book's `.base` on the Story map view.
	 * With no argument: the active chapter's book. From the binder:
	 * the binder's currently selected book.
	 * Bases exposes no public "select view" API (1.10+); the view's
	 * internal controller is reached defensively and every step is
	 * guarded, so failure degrades to opening the `.base` plainly.
	 */
	async openStoryMap(bookPath?: string): Promise<void> {
		const { workspace, vault } = this.app;
		let bookFolderPath = bookPath ?? null;
		if (!bookFolderPath) {
			const active = workspace.getActiveFile();
			const book = active ? getBookFolder(active) : null;
			bookFolderPath = book?.path ?? null;
		}
		if (!bookFolderPath) {
			new Notice('Open a chapter in the book to see its story map.');
			return;
		}
		// `.base` files are not Markdown: getMarkdownFiles() never
		// returns them. Scan every file in the vault instead.
		const baseFile = vault
			.getFiles()
			.find(
				(file) =>
					file.extension === 'base' &&
					file.parent?.path === bookFolderPath,
			);
		if (!baseFile) {
			const books = getBooks(this.app);
			const fallback = books
				.map((book) =>
					vault
						.getFiles()
						.find(
							(file) =>
								file.extension === 'base' &&
								file.parent?.path === book.path,
						),
				)
				.find((file): file is TFile => file instanceof TFile);
			if (!fallback) {
				new Notice('Tapestry: no .base file found for this book.');
				return;
			}
			await this.openBaseOnStoryMap(fallback);
			return;
		}
		await this.openBaseOnStoryMap(baseFile);
	}

	private async openBaseOnStoryMap(baseFile: TFile): Promise<void> {
		const { workspace, vault } = this.app;
		// The view's name in the `.base` file is user-controlled
		// (e.g. "Story Map", capital M). Read it from the file so
		// selectView matches exactly, whatever the view is called.
		let viewName = 'Story Map';
		try {
			const text = await vault.read(baseFile);
			const match = /type:\s*tapestry-map\s*\n\s*name:\s*(.+)/.exec(text);
			const found = match?.[1]?.trim().replace(/^["']|["']$/g, '');
			if (found) viewName = found;
		} catch {
			// Fall through with the default name.
		}
		const leaf = workspace.getLeaf('tab');
		await leaf.openFile(baseFile);
		workspace.setActiveLeaf(leaf, { focus: true });
		// Bases' internal controller: selectView(viewName). Not public
		// API; guarded so a future rename degrades cleanly. The
		// controller may need a tick to appear after openFile.
		for (let attempt = 0; attempt < 20; attempt++) {
			const view = leaf.view as unknown as {
				controller?: { selectView?: (name: string) => void };
			} | null;
			const selectView = view?.controller?.selectView;
			if (typeof selectView === 'function') {
				try {
					selectView.call(view?.controller, viewName);
				} catch {
					// The .base is open; switching tabs by hand still works.
				}
				return;
			}
			await new Promise((resolve) => window.setTimeout(resolve, 100));
		}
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
		this.app.workspace.containerEl.classList.remove(CHAPTER_FONT_CLASS);
	}

	/**
	 * Applies the chapter font while a chapter file is active.
	 * Live Preview only (styles.css); other files keep the vault font.
	 * Also drives the POV side line: `--tapestry-pov-line` is set from
	 * the active chapter's `story-pov` hex, or cleared off-chapter.
	 */
	syncChapterFont(): void {
		const active = this.app.workspace.getActiveFile();
		const isChapter = active !== null && isChapterFile(this.app, active);
		const containerEl = this.app.workspace.containerEl;
		containerEl.classList.toggle(CHAPTER_FONT_CLASS, isChapter);
		if (!active || !isChapter) {
			containerEl.style.removeProperty('--tapestry-pov-line');
			containerEl.style.removeProperty('--tapestry-chapter-width');
			return;
		}
		this.applyChapterLineWidth();
		const fm = frontmatterOf(this.app, active);
		const pov = typeof fm['story-pov'] === 'string' ? fm['story-pov'] : '';
		const hex = this.settings.povColours[pov] ?? this.settings.defaultPovColour;
		containerEl.style.setProperty('--tapestry-pov-line', hex);
	}

	/**
	 * Applies the chapter line width from settings as a CSS variable
	 * on the workspace container. Called on chapter open and live
	 * from the settings slider. Invalid values fall back to 45rem.
	 */
	applyChapterLineWidth(): void {
		const containerEl = this.app.workspace.containerEl;
		const raw = this.settings?.chapterLineWidth;
		const rem = typeof raw === 'number' && Number.isFinite(raw) && raw >= 20 && raw <= 100 ? raw : 45;
		containerEl.style.setProperty('--tapestry-chapter-width', `${rem}rem`);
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
			chapterLineWidth: DEFAULT_SETTINGS.chapterLineWidth,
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
