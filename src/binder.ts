import { ItemView, TFile, TFolder, type WorkspaceLeaf } from 'obsidian';
import type TapestryPlugin from './main';
import {
	chapterNumberString,
	chapterTitle,
	frontmatterOf,
	getBookFolder,
	getBooks,
	getChapterOutlineFile,
	getSortedChapters,
	isChapterFile,
} from './book';
import { parsePartLabels } from './outline';

/** The binder view type, registered in `onload`. */
export const BINDER_VIEW_TYPE = 'tapestry-binder';

/**
 * The binder: the replacement for the file explorer while writing.
 * Increment 3 is read-only. Drag ordering arrives with the renumber path.
 *
 * Placed chapters sit in `<book>/Chapters/` and group by `story-act`.
 * Unplaced chapters sit elsewhere in the book folder, outside `Chapters/`
 * and outside `Revision/`, and list under **New** at the bottom.
 * The view reads `metadataCache` only. It writes nothing.
 */
export class TapestryBinderView extends ItemView {
	plugin: TapestryPlugin;
	currentBookPath: string | null = null;
	bookSelect: HTMLSelectElement | null = null;
	bookSelectSignature = '';
	bodyEl: HTMLElement | null = null;
	renderTimer: number | undefined;

	constructor(leaf: WorkspaceLeaf, plugin: TapestryPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return BINDER_VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'Binder';
	}

	getIcon(): string {
		return 'layers';
	}

	async onOpen(): Promise<void> {
		const rootEl = this.contentEl.createDiv({ cls: 'tapestry-binder' });
		const headerEl = rootEl.createDiv({ cls: 'tapestry-binder-header' });
		this.bookSelect = headerEl.createEl('select', {
			cls: 'tapestry-binder-select',
		});
		this.bookSelect.setAttribute('aria-label', 'Book');
		this.bookSelect.addEventListener('change', () => {
			this.currentBookPath = this.bookSelect?.value ?? null;
			void this.render(false);
		});
		this.bodyEl = rootEl.createDiv({ cls: 'tapestry-binder-body' });

		this.registerEvent(
			this.app.metadataCache.on('changed', () => {
				this.scheduleRender();
			}),
		);
		this.registerEvent(
			this.app.vault.on('create', () => {
				this.scheduleRender();
			}),
		);
		this.registerEvent(
			this.app.vault.on('delete', () => {
				this.scheduleRender();
			}),
		);
		this.registerEvent(
			this.app.vault.on('rename', () => {
				this.scheduleRender();
			}),
		);
		this.registerEvent(
			this.app.workspace.on('file-open', () => {
				this.syncBookToActive();
				void this.render(true);
			}),
		);

		this.syncBookToActive();
		await this.render(true);
	}

	onClose(): Promise<void> {
		if (this.renderTimer !== undefined) {
			window.clearTimeout(this.renderTimer);
		}
		return Promise.resolve();
	}

	/** Points the header selector at the active chapter's book, when there is one. */
	syncBookToActive(): void {
		const active = this.app.workspace.getActiveFile();
		if (!active || !isChapterFile(this.app, active)) {
			return;
		}
		const book = getBookFolder(active);
		if (book) {
			this.currentBookPath = book.path;
		}
	}

	/** Debounced re-render for data changes. File-open renders stay immediate. */
	scheduleRender(): void {
		if (this.renderTimer !== undefined) {
			window.clearTimeout(this.renderTimer);
		}
		this.renderTimer = window.setTimeout(() => {
			void this.render(false);
		}, 120);
	}

	/** Rebuilds the selector options only when the book list itself changed. */
	syncBookSelect(books: TFolder[]): void {
		if (!this.bookSelect) {
			return;
		}
		const signature = books.map((book) => book.path).join('|');
		if (signature !== this.bookSelectSignature) {
			this.bookSelectSignature = signature;
			this.bookSelect.empty();
			for (const book of books) {
				this.bookSelect.createEl('option', {
					attr: { value: book.path },
					text: book.name,
				});
			}
		}
		if (this.currentBookPath) {
			this.bookSelect.value = this.currentBookPath;
		}
	}

	/** Builds the groups and rows for the current book. */
	async render(scrollToActive: boolean): Promise<void> {
		if (!this.bodyEl) {
			return;
		}
		const app = this.app;
		const books = getBooks(app);
		this.syncBookSelect(books);
		const book =
			books.find((candidate) => candidate.path === this.currentBookPath) ??
			books[0];
		const bodyEl = this.bodyEl;
		const scrollTop = bodyEl.scrollTop;
		bodyEl.empty();

		if (!book) {
			bodyEl.createDiv({
				cls: 'tapestry-binder-empty',
				text: 'No books found.',
			});
			return;
		}
		this.currentBookPath = book.path;
		if (this.bookSelect) {
			this.bookSelect.value = book.path;
		}

		const outlineFile = getChapterOutlineFile(app, book);
		const partLabels = outlineFile
			? parsePartLabels(await app.vault.read(outlineFile))
			: {};

		const placed = getSortedChapters(app, book);
		const chaptersFolder = book.children.find(
			(child): child is TFolder =>
				child instanceof TFolder && child.name === 'Chapters',
		);
		const placedNoAct: TFile[] = [];
		if (chaptersFolder) {
			for (const child of chaptersFolder.children) {
				if (
					child instanceof TFile &&
					child.extension === 'md' &&
					isChapterFile(app, child) &&
					!placed.includes(child)
				) {
					placedNoAct.push(child);
				}
			}
		}

		const byAct = new Map<number, TFile[]>();
		for (const file of placed) {
			const fm = frontmatterOf(app, file);
			const rawAct = fm['story-act'];
			const act =
				typeof rawAct === 'number'
					? rawAct
					: typeof rawAct === 'string' && /^\d+$/.test(rawAct.trim())
						? Number(rawAct.trim())
						: null;
			if (act === null) {
				placedNoAct.push(file);
				continue;
			}
			const group = byAct.get(act) ?? [];
			group.push(file);
			byAct.set(act, group);
		}
		const acts = [...byAct.keys()].sort((a, b) => a - b);

		const prefix = `${book.path}/`;
		const unplaced = app.vault
			.getMarkdownFiles()
			.filter((file) => {
				if (!file.path.startsWith(prefix)) {
					return false;
				}
				const relative = file.path.slice(prefix.length);
				const firstSegment = relative.split('/')[0];
				if (firstSegment === 'Chapters' || firstSegment === 'Revision') {
					return false;
				}
				return isChapterFile(app, file);
			})
			.sort((a, b) => a.basename.localeCompare(b.basename));

		if (acts.length === 0 && placedNoAct.length === 0 && unplaced.length === 0) {
			bodyEl.createDiv({
				cls: 'tapestry-binder-empty',
				text: 'No chapters in this book yet.',
			});
			return;
		}

		const collapsed = this.plugin.settings.binderCollapsed[book.name] ?? [];
		for (const act of acts) {
			const files = byAct.get(act) ?? [];
			this.renderGroup(
				bodyEl,
				partLabels[act] ?? `Part ${act}`,
				files,
				collapsed.includes(act),
				() => {
					this.toggleAct(book.name, act);
				},
			);
		}
		if (placedNoAct.length > 0) {
			this.renderGroup(bodyEl, 'No act', placedNoAct, false, null);
		}
		if (unplaced.length > 0) {
			this.renderGroup(bodyEl, 'New', unplaced, false, null);
		}

		if (scrollToActive) {
			const activePath = app.workspace.getActiveFile()?.path;
			const activeRow = activePath
				? bodyEl.querySelector<HTMLElement>(
						`.tapestry-binder-row[data-path="${CSS.escape(activePath)}"]`,
				  )
				: null;
			activeRow?.scrollIntoView({ block: 'nearest' });
		} else {
			bodyEl.scrollTop = scrollTop;
		}
	}

	/** Flips one act's fold state, saves it to `data.json`, and re-renders. */
	toggleAct(bookName: string, act: number): void {
		const settings = this.plugin.settings;
		const current = settings.binderCollapsed[bookName] ?? [];
		settings.binderCollapsed[bookName] = current.includes(act)
			? current.filter((value) => value !== act)
			: [...current, act];
		void this.plugin.saveSettings();
		void this.render(false);
	}

	/** Builds one group header and, when open, its chapter rows. */
	renderGroup(
		parentEl: HTMLElement,
		label: string,
		files: TFile[],
		folded: boolean,
		onToggle: (() => void) | null,
	): void {
		const headerEl = parentEl.createDiv({ cls: 'tapestry-binder-group' });
		const headerRow = headerEl.createDiv({
			cls: 'tapestry-binder-group-header',
		});
		headerRow.createSpan({
			cls: 'tapestry-binder-group-chevron',
			text: folded ? '▸' : '▾',
		});
		headerRow.createSpan({ cls: 'tapestry-binder-group-label', text: label });
		headerRow.createSpan({
			cls: 'tapestry-binder-group-count',
			text: String(files.length),
		});
		if (onToggle) {
			headerRow.addEventListener('click', onToggle);
		}
		if (folded) {
			return;
		}
		for (const file of files) {
			this.renderRow(headerEl, file);
		}
	}

	/** Builds one chapter row. A click opens the chapter in the current leaf. */
	renderRow(parentEl: HTMLElement, file: TFile): void {
		const app = this.app;
		const fm = frontmatterOf(app, file);
		const pov = typeof fm['story-pov'] === 'string' ? fm['story-pov'] : '';
		const hex =
			this.plugin.settings.povColours[pov] ??
			this.plugin.settings.defaultPovColour;
		const isActive = app.workspace.getActiveFile()?.path === file.path;

		const rowEl = parentEl.createDiv({
			cls: isActive
				? 'tapestry-binder-row tapestry-binder-row-active'
				: 'tapestry-binder-row',
		});
		rowEl.dataset['path'] = file.path;
		rowEl.style.backgroundColor = `${hex}24`;
		rowEl.style.borderLeftColor = hex;
		rowEl.createSpan({
			cls: 'tapestry-binder-number',
			text: chapterNumberString(fm) ?? '—',
		});
		rowEl.createSpan({
			cls: 'tapestry-binder-title',
			text: chapterTitle(file),
		});
		const status = fm['status'];
		if (typeof status === 'string' && status.trim()) {
			rowEl.createSpan({ cls: 'tapestry-binder-status', text: status });
		}
		rowEl.addEventListener('click', () => {
			void app.workspace.getLeaf().openFile(file);
		});
	}
}
