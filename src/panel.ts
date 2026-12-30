import { TFile } from 'obsidian';
import type TapestryPlugin from './main';
import {
	chapterNumberString,
	chapterTitle,
	frontmatterOf,
	getBookFolder,
	getBookPovs,
	getChapterOutlineFile,
	getHeroFile,
	getPlotLabels,
	getSortedChapters,
	isChapterFile,
} from './book';
import {
	findOutlineSection,
	outlineBodyText,
	replaceOutlineSectionBody,
} from './outline';

/** Workspace class that hides the properties block while the panel is visible. */
const HIDE_PROPERTIES_CLASS = 'tapestry-hide-properties';

/** Panel class that hides the panel itself. */
const PANEL_HIDDEN_CLASS = 'tapestry-panel-hidden';

/** Keys the panel shows but never edits. Order changes only by a binder drag. */
const READONLY_KEYS = new Set(['number', 'story-act', 'updated']);

/**
 * Bookkeeping keys. They fold into the collapsed Bookkeeping section.
 * Writing keys stay on the surface. An unknown key stays on the surface too.
 */
const BOOKKEEPING_KEYS = new Set([
	'type',
	'universe',
	'related',
	'aliases',
	'area',
	'created',
	'updated',
]);

/** Keys that hold a list even when the current value is empty. */
const LIST_KEYS = new Set(['type', 'universe', 'related', 'aliases']);

/** Keys that always get a textarea, whatever the current length. */
const LONG_KEYS = new Set(['story-plot', 'story-emo', 'logline']);

/** The frozen `status` vocabulary. Suggestions only. The field stays free text. */
const STATUS_OPTIONS = [
	'outlined',
	'draft 1',
	'draft 2',
	'draft 3',
	'edit pass',
	'final',
];

type FieldKind =
	| 'readonly'
	| 'date'
	| 'list'
	| 'number'
	| 'boolean'
	| 'longtext'
	| 'text'
	| 'object';

/** The editor a frontmatter value gets, from its key and its current shape. */
function detectKind(key: string, value: unknown): FieldKind {
	if (READONLY_KEYS.has(key)) {
		return 'readonly';
	}
	if (Array.isArray(value) || (value === null && LIST_KEYS.has(key))) {
		return 'list';
	}
	if (
		value !== null &&
		typeof value === 'object' &&
		!(value instanceof Date)
	) {
		return 'object';
	}
	if (value instanceof Date) {
		return 'date';
	}
	if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
		return 'date';
	}
	if (typeof value === 'number') {
		return 'number';
	}
	if (typeof value === 'boolean') {
		return 'boolean';
	}
	if (
		typeof value === 'string' &&
		(LONG_KEYS.has(key) || value.length > 80)
	) {
		return 'longtext';
	}
	return 'text';
}

/** A value as one display string, for read-only fields. */
function displayString(value: unknown): string {
	if (value === null || value === undefined) {
		return '';
	}
	if (value instanceof Date) {
		return value.toISOString().slice(0, 10);
	}
	if (Array.isArray(value)) {
		return value.map((item) => String(item)).join(', ');
	}
	if (typeof value === 'object') {
		return JSON.stringify(value);
	}
	if (typeof value === 'string') {
		return value;
	}
	if (typeof value === 'number' || typeof value === 'boolean') {
		return String(value);
	}
	return '';
}

/** A date value as a `YYYY-MM-DD` string for a date input. */
function dateInputValue(value: unknown): string {
	if (value instanceof Date) {
		return value.toISOString().slice(0, 10);
	}
	if (typeof value === 'string') {
		return value.slice(0, 10);
	}
	return '';
}

/**
 * The floating metadata panel. One draggable overlay over the workspace.
 *
 * It edits the existing frontmatter keys of the active chapter only.
 * It adds no key. It never writes `updated`.
 * Writes go through `processFrontMatter`, one key at a time.
 */
export class TapestryPanel {
	plugin: TapestryPlugin;
	enabled = false;
	panelEl: HTMLElement | null = null;
	lastRenderedPath: string | null = null;
	dragOffset: { x: number; y: number } | null = null;
	moreOpen = false;

	constructor(plugin: TapestryPlugin) {
		this.plugin = plugin;
	}

	/** Registers the workspace, cache and drag listeners. Called once in `onload`. */
	register(): void {
		this.plugin.registerEvent(
			this.plugin.app.workspace.on('file-open', () => {
				this.refresh();
			}),
		);
		this.plugin.registerEvent(
			this.plugin.app.metadataCache.on('changed', (file) => {
				this.onMetadataChanged(file);
			}),
		);
		this.plugin.registerEvent(
			this.plugin.app.vault.on('rename', () => {
				this.refresh();
			}),
		);
		this.plugin.registerDomEvent(activeWindow, 'pointermove', (evt) => {
			if (!this.dragOffset || !this.panelEl) {
				return;
			}
			const x = Math.max(0, evt.clientX - this.dragOffset.x);
			const y = Math.max(0, evt.clientY - this.dragOffset.y);
			this.panelEl.style.left = `${x}px`;
			this.panelEl.style.top = `${y}px`;
			this.plugin.settings.panelPosition = { x: Math.round(x), y: Math.round(y) };
		});
		this.plugin.registerDomEvent(activeWindow, 'pointerup', () => {
			if (!this.dragOffset) {
				return;
			}
			this.dragOffset = null;
			void this.plugin.saveSettings();
		});
	}

	/** Turns the panel on or off. Turning off restores the properties block. */
	toggle(): void {
		this.enabled = !this.enabled;
		this.refresh();
	}

	/** Removes the panel element and the workspace class. Called in `onunload`. */
	destroy(): void {
		this.panelEl?.remove();
		this.panelEl = null;
		this.plugin.app.workspace.containerEl.classList.remove(HIDE_PROPERTIES_CLASS);
	}

	/**
	 * Shows or hides the panel for the active file.
	 * The panel shows only while a chapter file is active.
	 * The properties block hides only while the panel shows.
	 */
	refresh(): void {
		const file = this.plugin.app.workspace.getActiveFile();
		const visible =
			this.enabled && file !== null && isChapterFile(this.plugin.app, file);
		const containerEl = this.plugin.app.workspace.containerEl;
		if (!visible || !file) {
			this.panelEl?.classList.add(PANEL_HIDDEN_CLASS);
			containerEl.classList.remove(HIDE_PROPERTIES_CLASS);
			return;
		}
		this.ensurePanelEl();
		if (!this.panelEl) {
			return;
		}
		this.panelEl.classList.remove(PANEL_HIDDEN_CLASS);
		containerEl.classList.add(HIDE_PROPERTIES_CLASS);
		if (this.lastRenderedPath !== file.path) {
			void this.render(file);
		}
	}

	/** Creates the panel element once and places it at the saved position. */
	ensurePanelEl(): void {
		if (this.panelEl) {
			return;
		}
		const pos = this.plugin.settings.panelPosition;
		const el = this.plugin.app.workspace.containerEl.createDiv({
			cls: `tapestry-panel ${PANEL_HIDDEN_CLASS}`,
		});
		el.style.left = `${pos.x}px`;
		el.style.top = `${pos.y}px`;
		this.panelEl = el;
	}

	/**
	 * Rebuilds the panel after an external frontmatter change in the same book.
	 * A same-book change can alter the navigation row or the POV list, not
	 * only the active chapter's fields. Skips the rebuild while focus sits
	 * in the panel. A rebuild mid-typing would drop the caret.
	 * The panel's own writes echo here too.
	 */
	onMetadataChanged(file: TFile): void {
		if (!this.enabled) {
			return;
		}
		const active = this.plugin.app.workspace.getActiveFile();
		if (!active) {
			return;
		}
		if (active.path !== this.lastRenderedPath) {
			return;
		}
		const activeBook = getBookFolder(active);
		const changedBook = getBookFolder(file);
		if (
			!activeBook ||
			!changedBook ||
			changedBook.path !== activeBook.path
		) {
			return;
		}
		const focusEl = activeDocument.activeElement;
		if (this.panelEl && focusEl && this.panelEl.contains(focusEl)) {
			return;
		}
		void this.render(active);
	}

	/** Writes one existing frontmatter key. The only frontmatter write in the panel. */
	async writeKey(file: TFile, key: string, value: unknown): Promise<void> {
		await this.plugin.app.fileManager.processFrontMatter(file, (fm) => {
			const record = fm as Record<string, unknown>;
			record[key] = value;
		});
	}

	/**
	 * Builds the header, the navigation row, the synopsis editor and the fields.
	 * `number` and `story-act` show in the navigation row, not as fields.
	 * Writing keys show as fields. Bookkeeping keys fold into one section.
	 */
	async render(file: TFile): Promise<void> {
		if (!this.panelEl) {
			return;
		}
		this.lastRenderedPath = file.path;
		const app = this.plugin.app;
		const fm = frontmatterOf(app, file);
		const bookFolder = getBookFolder(file);
		const hero = bookFolder ? getHeroFile(app, bookFolder) : null;
		const plotLabels = getPlotLabels(app, hero);
		const povs = bookFolder ? getBookPovs(app, bookFolder) : [];
		const chapters = bookFolder ? getSortedChapters(app, bookFolder) : [];
		const index = chapters.findIndex((chapter) => chapter.path === file.path);
		const prev = index > 0 ? chapters[index - 1] : undefined;
		const next =
			index >= 0 && index < chapters.length - 1
				? chapters[index + 1]
				: undefined;

		const panelEl = this.panelEl;
		panelEl.empty();

		const headerEl = panelEl.createDiv({ cls: 'tapestry-panel-header' });
		headerEl.createSpan({ cls: 'tapestry-panel-title', text: 'Tapestry' });
		const binderBtn = headerEl.createEl('button', {
			cls: 'tapestry-panel-binder-btn',
			text: 'Binder',
		});
		binderBtn.setAttribute('aria-label', 'Open binder');
		binderBtn.addEventListener('click', () => {
			void this.plugin.openBinder();
		});
		const closeBtn = headerEl.createEl('button', {
			cls: 'tapestry-panel-close',
			text: '×',
		});
		closeBtn.setAttribute('aria-label', 'Close panel');
		closeBtn.addEventListener('click', () => {
			this.enabled = false;
			this.refresh();
		});
		headerEl.addEventListener('pointerdown', (evt) => {
			if ((evt.target as HTMLElement).closest('button')) {
				return;
			}
			const rect = panelEl.getBoundingClientRect();
			this.dragOffset = {
				x: evt.clientX - rect.left,
				y: evt.clientY - rect.top,
			};
		});

		const navEl = panelEl.createDiv({ cls: 'tapestry-panel-nav' });
		const prevBtn = navEl.createEl('button', {
			cls: 'tapestry-panel-nav-btn',
			text: '‹',
		});
		prevBtn.setAttribute('aria-label', 'Previous chapter');
		prevBtn.disabled = !prev;
		if (prev) {
			prevBtn.addEventListener('click', () => {
				void app.workspace.getLeaf().openFile(prev);
			});
		}
		const number = chapterNumberString(fm);
		const navTitle = [number, chapterTitle(file)].filter(Boolean).join(' ');
		navEl.createSpan({ cls: 'tapestry-panel-nav-title', text: navTitle });
		const act = fm['story-act'];
		if (
			(typeof act === 'number' || typeof act === 'string') &&
			String(act).trim() !== ''
		) {
			navEl.createSpan({
				cls: 'tapestry-panel-nav-act',
				text: `Act ${String(act)}`,
			});
		}
		const nextBtn = navEl.createEl('button', {
			cls: 'tapestry-panel-nav-btn',
			text: '›',
		});
		nextBtn.setAttribute('aria-label', 'Next chapter');
		nextBtn.disabled = !next;
		if (next) {
			nextBtn.addEventListener('click', () => {
				void app.workspace.getLeaf().openFile(next);
			});
		}

		const bodyEl = panelEl.createDiv({ cls: 'tapestry-panel-body' });

		const outlineFile = bookFolder
			? getChapterOutlineFile(app, bookFolder)
			: null;
		const numberStr = chapterNumberString(fm);
		let sectionBody: string | null = null;
		if (outlineFile && numberStr) {
			const content = await app.vault.read(outlineFile);
			if (this.lastRenderedPath !== file.path) {
				return;
			}
			const section = findOutlineSection(content, numberStr);
			sectionBody = section ? outlineBodyText(section) : null;
		}
		this.renderSynopsis(bodyEl, outlineFile, numberStr, sectionBody);

		const povListEl = bodyEl.createEl('datalist', {
			attr: { id: 'tapestry-pov-options' },
		});
		for (const pov of povs) {
			povListEl.createEl('option', { attr: { value: pov } });
		}
		const statusListEl = bodyEl.createEl('datalist', {
			attr: { id: 'tapestry-status-options' },
		});
		for (const status of STATUS_OPTIONS) {
			statusListEl.createEl('option', { attr: { value: status } });
		}

		const entries = Object.entries(fm).filter(
			([key]) => key !== 'number' && key !== 'story-act',
		);
		for (const [key, value] of entries) {
			if (!BOOKKEEPING_KEYS.has(key)) {
				this.renderField(bodyEl, file, key, value, plotLabels[key]);
			}
		}

		const bookkeeping = entries.filter(([key]) => BOOKKEEPING_KEYS.has(key));
		if (bookkeeping.length > 0) {
			const details = bodyEl.createEl('details', { cls: 'tapestry-more' });
			details.open = this.moreOpen;
			details.addEventListener('toggle', () => {
				this.moreOpen = details.open;
			});
			details.createEl('summary', {
				cls: 'tapestry-more-summary',
				text: 'Bookkeeping',
			});
			const moreBody = details.createDiv({ cls: 'tapestry-more-body' });
			for (const [key, value] of bookkeeping) {
				this.renderField(moreBody, file, key, value, plotLabels[key]);
			}
		}
	}

	/**
	 * Builds the synopsis editor for this chapter.
	 * It reads the Outline section body. It writes only that body back.
	 * A missing section or file shows a note. It never creates a heading.
	 * An unchanged synopsis writes nothing.
	 */
	renderSynopsis(
		bodyEl: HTMLElement,
		outlineFile: TFile | null,
		number: string | null,
		sectionBody: string | null,
	): void {
		const fieldEl = bodyEl.createDiv({ cls: 'tapestry-field' });
		fieldEl.dataset['key'] = 'synopsis';
		fieldEl.createEl('label', {
			cls: 'tapestry-field-label',
			text: 'Synopsis',
		});
		const note = (text: string): void => {
			fieldEl.createDiv({ cls: 'tapestry-synopsis-note', text });
		};
		if (!number) {
			note('This chapter has no number yet.');
			return;
		}
		if (!outlineFile) {
			note('No Chapter Outline file in this book folder.');
			return;
		}
		if (sectionBody === null) {
			note(`No Outline section for ${number}.`);
			return;
		}

		const area = fieldEl.createEl('textarea', {
			cls: 'tapestry-field-input tapestry-synopsis-input',
			attr: { rows: '8' },
		});
		area.value = sectionBody;

		const normalize = (text: string): string => text.replace(/\s+$/, '');
		let saved = normalize(sectionBody);
		let timer: number | undefined;
		const commit = async (): Promise<void> => {
			const value = area.value;
			if (normalize(value) === saved) {
				return;
			}
			const fresh = await this.plugin.app.vault.read(outlineFile);
			const replaced = replaceOutlineSectionBody(fresh, number, value);
			if (replaced === null) {
				return;
			}
			saved = normalize(value);
			await this.plugin.app.vault.modify(outlineFile, replaced);
		};
		area.addEventListener('input', () => {
			if (timer !== undefined) {
				window.clearTimeout(timer);
			}
			timer = window.setTimeout(() => {
				void commit();
			}, 600);
		});
		area.addEventListener('change', () => {
			if (timer !== undefined) {
				window.clearTimeout(timer);
			}
			void commit();
		});
	}

	/** Builds one labelled field. Read-only keys get a disabled input. */
	renderField(
		bodyEl: HTMLElement,
		file: TFile,
		key: string,
		value: unknown,
		plotLabel: string | undefined,
	): void {
		const kind = detectKind(key, value);
		const fieldEl = bodyEl.createDiv({ cls: 'tapestry-field' });
		fieldEl.dataset['key'] = key;
		fieldEl.createEl('label', {
			cls: 'tapestry-field-label',
			text: plotLabel ?? key,
		});

		if (kind === 'readonly' || kind === 'object') {
			const input = fieldEl.createEl('input', {
				cls: 'tapestry-field-readonly',
				attr: { type: 'text', disabled: 'disabled' },
			});
			input.value = displayString(value);
			return;
		}

		if (kind === 'list') {
			const area = fieldEl.createEl('textarea', {
				cls: 'tapestry-field-input',
				attr: { rows: '3', spellcheck: 'false' },
			});
			area.value = Array.isArray(value)
				? value.map((item) => String(item)).join('\n')
				: '';
			this.attachCommit(
				area,
				() =>
					area.value
						.split('\n')
						.map((line) => line.trim())
						.filter((line) => line.length > 0),
				file,
				key,
			);
			return;
		}

		if (kind === 'date') {
			const input = fieldEl.createEl('input', {
				cls: 'tapestry-field-input',
				attr: { type: 'date' },
			});
			input.value = dateInputValue(value);
			this.attachCommit(input, () => input.value, file, key);
			return;
		}

		if (kind === 'number') {
			const input = fieldEl.createEl('input', {
				cls: 'tapestry-field-input',
				attr: { type: 'number', step: 'any' },
			});
			input.value = String(value);
			this.attachCommit(
				input,
				() => {
					const parsed = Number(input.value);
					return input.value.trim() === '' || !Number.isFinite(parsed)
						? undefined
						: parsed;
				},
				file,
				key,
			);
			return;
		}

		if (kind === 'boolean') {
			const input = fieldEl.createEl('input', {
				cls: 'tapestry-field-input',
				attr: { type: 'checkbox' },
			});
			input.checked = value === true;
			this.attachCommit(input, () => input.checked, file, key);
			return;
		}

		if (kind === 'longtext') {
			const area = fieldEl.createEl('textarea', {
				cls: 'tapestry-field-input',
				attr: { rows: '4' },
			});
			area.value = typeof value === 'string' ? value : displayString(value);
			this.attachCommit(area, () => area.value, file, key);
			return;
		}

		const input = fieldEl.createEl('input', {
			cls: 'tapestry-field-input',
			attr: { type: 'text' },
		});
		input.value = typeof value === 'string' ? value : displayString(value);
		if (key === 'story-pov') {
			input.setAttribute('list', 'tapestry-pov-options');
		}
		if (key === 'status') {
			input.setAttribute('list', 'tapestry-status-options');
		}
		this.attachCommit(input, () => input.value, file, key);
	}

	/**
	 * Commits a field value on input (debounced) and on change (immediate).
	 * An unchanged value writes nothing. A re-render never happens here,
	 * so typing keeps focus. The metadata echo is handled in `onMetadataChanged`.
	 */
	attachCommit(
		control: HTMLInputElement | HTMLTextAreaElement,
		read: () => unknown,
		file: TFile,
		key: string,
	): void {
		let timer: number | undefined;
		let savedSerialized = JSON.stringify(read());
		const commit = async (): Promise<void> => {
			const value = read();
			if (value === undefined) {
				return;
			}
			const serialized = JSON.stringify(value);
			if (serialized === savedSerialized) {
				return;
			}
			savedSerialized = serialized;
			await this.writeKey(file, key, value);
		};
		control.addEventListener('input', () => {
			if (timer !== undefined) {
				window.clearTimeout(timer);
			}
			timer = window.setTimeout(() => {
				void commit();
			}, 600);
		});
		control.addEventListener('change', () => {
			if (timer !== undefined) {
				window.clearTimeout(timer);
			}
			void commit();
		});
	}
}
