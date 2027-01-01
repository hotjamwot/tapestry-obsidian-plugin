import { ItemView, Notice, TFile, TFolder, setIcon, type WorkspaceLeaf } from 'obsidian';
import type TapestryPlugin from './main';
import {
	actOfChapter,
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
import {
	buildCutPlan,
	buildReorderPlan,
	checkBook,
	executeCutPlan,
	executeReorderPlan,
	scanStaleCitations,
	type CutPlan,
	type ReorderPlan,
	type ScanPair,
} from './renumber';
import {
	CutConfirmModal,
	ReorderConfirmModal,
	ReportModal,
} from './renumber-ui';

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
	draggedPath: string | null = null;
	/** Row signature of the last render; prose saves must not rebuild the binder. */
	lastSignature = '';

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
		// Selector and map icon share one row: the icon opens the
		// selected book's story map, the selector picks the book.
		const headerRow = headerEl.createDiv({ cls: 'tapestry-binder-header-row' });
		this.bookSelect = headerRow.createEl('select', {
			cls: 'tapestry-binder-select',
		});
		this.bookSelect.setAttribute('aria-label', 'Book');
		this.bookSelect.addEventListener('change', () => {
			this.currentBookPath = this.bookSelect?.value ?? null;
			void this.render(false);
		});
		const mapBtn = headerRow.createEl('button', {
			cls: 'tapestry-binder-map-btn clickable-icon',
		});
		setIcon(mapBtn, 'route');
		mapBtn.setAttribute('aria-label', 'Open story map for this book');
		mapBtn.addEventListener('click', () => {
			if (this.currentBookPath) {
				void this.plugin.openStoryMap(this.currentBookPath);
			}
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

	/**
	 * Debounced re-render for data changes. File-open renders stay immediate.
	 * Typing prose fires metadataCache on every autosave; re-rendering the
	 * whole binder then flickers the sidebar. Guard on a signature of
	 * exactly what the rows display (path, number, act, POV, status):
	 * unchanged signature means the rebuild would draw the same thing.
	 */
	scheduleRender(): void {
		if (this.renderTimer !== undefined) {
			window.clearTimeout(this.renderTimer);
		}
		this.renderTimer = window.setTimeout(() => {
			if (this.binderSignature() === this.lastSignature) {
				return;
			}
			void this.render(false);
		}, 120);
	}

	/** What the binder rows display for the current book, as one string. */
	private binderSignature(): string {
		const app = this.app;
		const books = getBooks(app);
		const book =
			books.find((candidate) => candidate.path === this.currentBookPath) ??
			books[0];
		if (!book) return '';
		let signature = book.path;
		for (const file of app.vault.getMarkdownFiles()) {
			const fm = frontmatterOf(app, file);
			if (!isChapterFile(app, file)) continue;
			if (!file.path.startsWith(`${book.path}/`)) continue;
			const part = (key: string): string => {
				const value = fm[key];
				return typeof value === 'string' || typeof value === 'number'
					? String(value)
					: '';
			};
			signature += `|${file.path}:${part('number')}:${part('story-act')}:${part('story-pov')}:${part('status')}`;
		}
		return signature;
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
		this.lastSignature = this.binderSignature();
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
				act,
				'act',
			);
		}
		if (placedNoAct.length > 0) {
			this.renderGroup(bodyEl, 'No act', placedNoAct, false, null, null, 'noact');
		}
		if (unplaced.length > 0) {
			this.renderGroup(bodyEl, 'New', unplaced, false, null, null, 'new');
		}

		const cutEl = bodyEl.createDiv({
			cls: 'tapestry-binder-cutzone',
			text: 'Cut scenes — drag a chapter here to remove it',
		});
		cutEl.addEventListener('dragover', (evt) => {
			if (!this.draggedPath) {
				return;
			}
			evt.preventDefault();
			if (evt.dataTransfer) {
				evt.dataTransfer.dropEffect = 'move';
			}
			cutEl.classList.add('tapestry-binder-cutzone-drop');
		});
		cutEl.addEventListener('dragleave', () => {
			cutEl.classList.remove('tapestry-binder-cutzone-drop');
		});
		cutEl.addEventListener('drop', (evt) => {
			if (!this.draggedPath) {
				return;
			}
			evt.preventDefault();
			cutEl.classList.remove('tapestry-binder-cutzone-drop');
			const dragged = this.draggedPath;
			void this.handleCutDrop(dragged);
		});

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
		act: number | null,
		kind: 'act' | 'noact' | 'new',
	): void {
		const headerEl = parentEl.createDiv({ cls: 'tapestry-binder-group' });
		headerEl.dataset['kind'] = kind;
		if (act !== null) {
			headerEl.dataset['act'] = String(act);
		}
		const headerRow = headerEl.createDiv({
			cls: 'tapestry-binder-group-header',
		});
		headerRow.createSpan({
			cls: 'tapestry-binder-group-chevron',
			text: folded ? '▸' : '▾',
		});
		headerRow.createSpan({ cls: 'tapestry-binder-group-label', text: label });
		if (onToggle) {
			headerRow.addEventListener('click', onToggle);
		}
		if (kind === 'act' && act !== null) {
			const targetAct = act;
			headerEl.addEventListener('dragover', (evt) => {
				if (!this.draggedPath) {
					return;
				}
				evt.preventDefault();
				if (evt.dataTransfer) {
					evt.dataTransfer.dropEffect = 'move';
				}
				this.clearDragHints();
				const rowEl = (evt.target as HTMLElement).closest<HTMLElement>(
					'.tapestry-binder-row',
				);
				if (rowEl && headerEl.contains(rowEl)) {
					rowEl.classList.add('tapestry-binder-drop-before');
				} else {
					headerRow.classList.add('tapestry-binder-group-drop');
				}
			});
			headerEl.addEventListener('dragleave', () => {
				this.clearDragHints();
			});
			headerEl.addEventListener('drop', (evt) => {
				if (!this.draggedPath) {
					return;
				}
				evt.preventDefault();
				const dragged = this.draggedPath;
				this.clearDragHints();
				const rowEl = (evt.target as HTMLElement).closest<HTMLElement>(
					'.tapestry-binder-row',
				);
				const targetPath =
					rowEl && headerEl.contains(rowEl)
						? (rowEl.dataset['path'] ?? null)
						: null;
				void this.handleDrop(dragged, targetAct, targetPath);
			});
		}
		if (folded) {
			return;
		}
		for (const file of files) {
			this.renderRow(headerEl, file);
		}
	}

	/** Removes every drag hint class inside the binder body. */
	clearDragHints(): void {
		this.bodyEl
			?.querySelectorAll(
				'.tapestry-binder-drop-before, .tapestry-binder-group-drop',
			)
			.forEach((el) => {
				el.classList.remove(
					'tapestry-binder-drop-before',
					'tapestry-binder-group-drop',
				);
			});
	}

	/** The placed chapters of a book, grouped by act in story order. */
	collectActGroups(book: TFolder): Map<number, TFile[]> {
		const groups = new Map<number, TFile[]>();
		for (const file of getSortedChapters(this.app, book)) {
			const act = actOfChapter(frontmatterOf(this.app, file));
			if (act === null) {
				continue;
			}
			const group = groups.get(act) ?? [];
			group.push(file);
			groups.set(act, group);
		}
		return groups;
	}

	/**
	 * Handles a drop into an act group.
	 * Builds the full desired order, plans the renumber, and confirms.
	 * Nothing executes before the confirm dialog.
	 */
	async handleDrop(
		draggedPath: string,
		targetAct: number,
		targetFilePath: string | null,
	): Promise<void> {
		const app = this.app;
		this.draggedPath = null;
		if (targetFilePath === draggedPath) {
			return;
		}
		const draggedFile = app.vault.getFileByPath(draggedPath);
		const book = getBooks(app).find(
			(candidate) => candidate.path === this.currentBookPath,
		);
		if (!draggedFile || !book) {
			return;
		}
		const groups = this.collectActGroups(book);
		for (const list of groups.values()) {
			const index = list.findIndex((file) => file.path === draggedPath);
			if (index >= 0) {
				list.splice(index, 1);
			}
		}
		const target = groups.get(targetAct) ?? [];
		let insertAt = targetFilePath
			? target.findIndex((file) => file.path === targetFilePath)
			: -1;
		if (insertAt < 0) {
			insertAt = target.length;
		}
		target.splice(insertAt, 0, draggedFile);
		groups.set(targetAct, target);

		const desired: { file: TFile; act: number }[] = [];
		for (const act of [...groups.keys()].sort((a, b) => a - b)) {
			for (const file of groups.get(act) ?? []) {
				desired.push({ file, act });
			}
		}
		const result = await buildReorderPlan(app, book, desired);
		if ('error' in result) {
			new Notice(`Tapestry: ${result.error}`);
			return;
		}
		const plan = result.plan;
		if (plan.moves.length === 0 && plan.newSectionNumbers.length === 0) {
			new Notice('Tapestry binder: no change.');
			return;
		}
		new ReorderConfirmModal(app, plan, () => {
			void this.executeReorder(book, plan);
		}).open();
	}

	/** Executes a confirmed reorder, then scans and reports. */
	async executeReorder(book: TFolder, plan: ReorderPlan): Promise<void> {
		try {
			const { scanPairs } = await executeReorderPlan(this.app, plan);
			const exclude = new Set<string>([
				...plan.moves.map((move) => move.newPath),
				...plan.moves.map((move) => move.oldPath),
			]);
			if (plan.outlineFile) {
				exclude.add(plan.outlineFile.path);
			}
			await this.finishWithReport(book, 'Reorder complete', scanPairs, exclude);
		} catch (error) {
			new Notice(
				`Tapestry reorder failed: ${error instanceof Error ? error.message : String(error)}`,
			);
			void this.render(false);
		}
	}

	/** Handles a drop on the cut zone. Plans, confirms, then executes. */
	async handleCutDrop(draggedPath: string): Promise<void> {
		const app = this.app;
		this.draggedPath = null;
		const file = app.vault.getFileByPath(draggedPath);
		const book = getBooks(app).find(
			(candidate) => candidate.path === this.currentBookPath,
		);
		if (!file || !book) {
			return;
		}
		const result = await buildCutPlan(app, book, file);
		if ('error' in result) {
			new Notice(`Tapestry: ${result.error}`);
			return;
		}
		const plan = result.plan;
		new CutConfirmModal(app, plan, () => {
			void this.executeCut(book, plan);
		}).open();
	}

	/** Executes a confirmed cut, then scans and reports. */
	async executeCut(book: TFolder, plan: CutPlan): Promise<void> {
		try {
			const { scanPairs } = await executeCutPlan(this.app, plan);
			const exclude = new Set<string>([plan.destPath, plan.file.path]);
			if (plan.outlineFile) {
				exclude.add(plan.outlineFile.path);
			}
			await this.finishWithReport(
				book,
				'Cut scene complete',
				scanPairs,
				exclude,
			);
		} catch (error) {
			new Notice(
				`Tapestry cut failed: ${error instanceof Error ? error.message : String(error)}`,
			);
			void this.render(false);
		}
	}

	/**
	 * Runs the stale-citation scan and a read-only Check book,
	 * then shows one combined report. Reports only. Writes nothing more.
	 */
	async finishWithReport(
		book: TFolder,
		title: string,
		scanPairs: ScanPair[],
		excludePaths: Set<string>,
	): Promise<void> {
		const report = await scanStaleCitations(
			this.app,
			book,
			scanPairs,
			excludePaths,
		);
		const extraLines: string[] = [];
		try {
			const check = await checkBook(this.app, book);
			if (check.drifts.length > 0) {
				extraLines.push(
					`Check book: ${check.drifts.length} drift(s) remain.`,
					...check.drifts
						.slice(0, 20)
						.map(
							(drift) =>
								`${drift.path} [${drift.kind}] ${drift.detail}`,
						),
				);
			}
		} catch {
			extraLines.push('Check book did not complete. Run it from the palette.');
		}
		new ReportModal(
			this.app,
			title,
			report.entries,
			report.total,
			extraLines,
		).open();
		void this.render(false);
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
		// POV as the left strip only — no row fill. The binder stays
		// calm; colour lives in the 3px edge, tint only on hover/active.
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
		rowEl.setAttribute('draggable', 'true');
		rowEl.addEventListener('dragstart', (evt) => {
			this.draggedPath = file.path;
			rowEl.classList.add('tapestry-binder-row-dragging');
			if (evt.dataTransfer) {
				evt.dataTransfer.setData('text/plain', file.path);
				evt.dataTransfer.effectAllowed = 'move';
			}
		});
		rowEl.addEventListener('dragend', () => {
			this.draggedPath = null;
			rowEl.classList.remove('tapestry-binder-row-dragging');
			this.clearDragHints();
		});
		rowEl.addEventListener('click', () => {
			void app.workspace.getLeaf().openFile(file);
		});
	}
}
