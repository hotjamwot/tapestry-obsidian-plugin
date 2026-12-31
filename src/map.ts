import { BasesView, Keymap, TFile, type QueryController } from 'obsidian';
import type TapestryPlugin from './main';
import {
	actOfChapter,
	chapterNumberString,
	chapterTitle,
	frontmatterOf,
	getBookFolder,
	getChapterOutlineFile,
	parseChapterNumber,
} from './book';
import { parsePartLabels } from './outline';

/** The story map view type, registered in `onload` as a Bases view. */
export const MAP_VIEW_TYPE = 'tapestry-map';

/** One placed chapter ready to draw. */
interface MapChapter {
	file: TFile;
	number: string;
	title: string;
	act: number;
	pov: string;
	status: string;
	words: number;
}

/** Words in a chapter file text: frontmatter and embeds stripped. */
export function countWords(text: string): number {
	let body = text;
	if (body.startsWith('---')) {
		const end = body.indexOf('\n---', 3);
		if (end >= 0) {
			body = body.slice(end + 4);
		}
	}
	body = body
		.replace(/!\[\[[^\]]*\]\]/g, ' ')
		.replace(/\[\[([^\]|]*)(?:\|[^\]]*)?\]\]/g, '$1')
		.replace(/[#>*`~|]/g, ' ');
	return body.split(/\s+/).filter((word) => word.length > 0).length;
}

/**
 * Status as opacity only (ruled 2026-12-31): outlined 50%, draft and
 * edit pass 80%, final 100%. No borders — the strip carries POV, the
 * fade carries status, and nothing else competes.
 */
function statusCueClass(status: string): string {
	const value = status.toLowerCase();
	if (value.includes('outline')) return ' tapestry-map-status-outlined';
	if (value.includes('final')) return ' tapestry-map-status-final';
	return ' tapestry-map-status-draft';
}

/**
 * The story map: a Bases view over a book's placed chapters.
 * Wrapped KOReader-style strip: chapters flow in book order, cut
 * at row boundaries, packing several to a row. Scale is chosen
 * from the pane so the whole book fills the available height in a
 * handful of rows. Every chapter bar is the same height. Acts are
 * marked in-flow by an act pill before the act's first chapter
 * (no act rows, no boundary line). POV is a tinted fill with a
 * solid strip on top; status is opacity. Re-measures on resize.
 * Click opens the chapter; the active chapter is highlighted.
 */
export class TapestryMapView extends BasesView {
	type = MAP_VIEW_TYPE;
	plugin: TapestryPlugin;
	containerEl: HTMLElement;
	wordCache = new Map<string, { mtime: number; words: number }>();
	generation = 0;
	lastWidth = 0;
	lastHeight = 0;
	resizeTimer: number | undefined;

	constructor(controller: QueryController, containerEl: HTMLElement, plugin: TapestryPlugin) {
		super(controller);
		this.containerEl = containerEl;
		this.plugin = plugin;
		// Re-measure when the pane resizes (sidebars opening/closing,
		// window resize): the width used at first render goes stale,
		// otherwise the track keeps the old, wider pane's width.
		const observer = new ResizeObserver((entries) => {
			const width = entries[0]?.contentRect.width ?? 0;
			const height = entries[0]?.contentRect.height ?? 0;
			if (
				width === 0 ||
				(Math.abs(width - this.lastWidth) < 8 &&
					Math.abs(height - this.lastHeight) < 8)
			)
				return;
			if (this.resizeTimer !== undefined) window.clearTimeout(this.resizeTimer);
			this.resizeTimer = window.setTimeout(() => {
				this.generation += 1;
				void this.render(this.generation);
			}, 150);
		});
		observer.observe(containerEl);
		this.register(() => {
			observer.disconnect();
			if (this.resizeTimer !== undefined) window.clearTimeout(this.resizeTimer);
		});
		// Highlight the active chapter: Bases does not re-render on
		// file-open, so listen and re-render when the active file changes.
		this.registerEvent(
			this.app.workspace.on('file-open', (file) => {
				if (file?.path !== this.activePath) {
					this.generation += 1;
					void this.render(this.generation);
				}
			}),
		);
	}

	activePath: string | null = null;

	onDataUpdated(): void {
		this.generation += 1;
		void this.render(this.generation);
	}

	private async collectChapters(): Promise<MapChapter[]> {
		const app = this.app;
		const entries = this.data?.data ?? [];
		const chapters: MapChapter[] = [];
		await Promise.all(
			entries.map(async (entry) => {
				const file = entry.file;
				const fm = frontmatterOf(app, file);
				const parsed = parseChapterNumber(fm['number']);
				if (!parsed) return;
				const cached = this.wordCache.get(file.path);
				let words = cached?.mtime === file.stat.mtime ? cached.words : 0;
				if (cached?.mtime !== file.stat.mtime) {
					try {
						words = countWords(await app.vault.read(file));
					} catch {
						words = 0;
					}
					this.wordCache.set(file.path, { mtime: file.stat.mtime, words });
				}
				chapters.push({
					file,
					number: chapterNumberString(fm) ?? '',
					title: chapterTitle(file),
					act: actOfChapter(fm) ?? parsed[0],
					pov: typeof fm['story-pov'] === 'string' ? fm['story-pov'] : '',
					status: typeof fm['status'] === 'string' ? fm['status'] : '',
					words,
				});
			}),
		);
		chapters.sort((a, b) => {
			const pa = parseChapterNumber(a.number) ?? [0, 0];
			const pb = parseChapterNumber(b.number) ?? [0, 0];
			return pa[0] !== pb[0] ? pa[0] - pb[0] : pa[1] - pb[1];
		});
		return chapters;
	}

	private async render(generation: number): Promise<void> {
		const root = this.containerEl;
		root.empty();
		root.addClass('tapestry-map');
		this.activePath = this.app.workspace.getActiveFile()?.path ?? null;
		const chapters = await this.collectChapters();
		if (generation !== this.generation) return;
		if (chapters.length === 0) {
			root.createDiv({
				cls: 'tapestry-map-empty',
				text: 'No placed chapters in this view. Place chapters with the binder first.',
			});
			return;
		}

		let partLabels: Record<number, string> = {};
		const firstFile = chapters[0]?.file;
		const firstBook = firstFile ? getBookFolder(firstFile) : null;
		const outlineFile = firstBook ? getChapterOutlineFile(this.app, firstBook) : null;
		if (outlineFile) {
			try {
				partLabels = parsePartLabels(await this.app.vault.read(outlineFile));
			} catch {
				partLabels = {};
			}
		}
		if (generation !== this.generation) return;

		const totalWords = chapters.reduce((sum, c) => sum + c.words, 0);
		const settings = this.plugin.settings;
		// Scale to the PANE, not the longest chapter (revised after
		// the one-chapter-per-row test): choose words-per-row so the
		// whole book fills the available height in a small number of
		// rows at a comfortable block height. Chapters then pack
		// several to a row and run on from each other, KOReader-style.
		// Every row is finally justified to the full inner width
		// (growth clamped), so the right margin stays clean instead
		// of jagged. The last row keeps natural widths.
		const paneWidth = root.clientWidth || 900;
		const paneHeight = root.clientHeight || 600;
		this.lastWidth = paneWidth;
		this.lastHeight = paneHeight;
		const innerWidth = Math.max(paneWidth - 28, 240);
		const availableHeight = Math.max(paneHeight - 56, 120);
		const TARGET_BLOCK = 56;
		const maxRows = Math.max(1, Math.floor(availableHeight / TARGET_BLOCK));
		const wordsPerRow = totalWords > 0 ? totalWords / maxRows : 0;
		// No clamp to innerWidth: a chapter longer than a row keeps its
		// full width and the flow layout cuts it across rows. Clamping
		// here flattened every long chapter to exactly one row.
		const widthFor = (chapter: MapChapter): number => {
			if (wordsPerRow > 0 && chapter.words > 0) {
				return Math.max((chapter.words / wordsPerRow) * innerWidth, 8);
			}
			return 12;
		};
		const tooltip = (chapter: MapChapter): string =>
			[
				`${chapter.number} ${chapter.title}`,
				chapter.pov ? `POV: ${chapter.pov}` : null,
				chapter.status ? `Status: ${chapter.status}` : null,
				chapter.words > 0 ? `${chapter.words} words` : 'no word count read',
				totalWords > 0
					? `${((chapter.words / totalWords) * 100).toFixed(1)}% of the book`
					: 'word count unavailable',
			]
				.filter(Boolean)
				.join('\n');
		const segment = (
			parent: HTMLElement,
			chapter: MapChapter,
			leftPx: number,
			widthPx: number,
			showLabel: boolean,
		): void => {
			const hex = settings.povColours[chapter.pov] ?? settings.defaultPovColour;
			const el = parent.createDiv({
				cls: `tapestry-map-seg${statusCueClass(chapter.status)}`,
			});
			el.style.left = `${leftPx}px`;
			el.style.width = `${widthPx}px`;
			// POV: a thin strip at the top inside the segment over a
			// ~25% tint of the same colour, so chapters hold together
			// as a journey without the full-strength saturation.
			el.style.backgroundColor = `${hex}40`;
			const strip = el.createSpan({ cls: 'tapestry-map-seg-strip' });
			strip.style.backgroundColor = hex;
			// and only when that piece is wide enough; the full text
			// stays on the hover tooltip either way.
			const labelText = `${chapter.number} ${chapter.title}`;
			if (showLabel && widthPx >= 64) {
				el.createSpan({ cls: 'tapestry-map-seg-label', text: labelText });
			} else if (showLabel && widthPx >= 34) {
				el.createSpan({ cls: 'tapestry-map-seg-label', text: chapter.number });
			}
			// One tooltip only: Obsidian's, from aria-label. Setting the
			// browser `title` as well shows two tooltips at once.
			el.setAttribute('aria-label', tooltip(chapter));
			if (chapter.words === 0) el.addClass('tapestry-map-seg-nocount');
			if (chapter.file.path === this.activePath) {
				el.addClass('tapestry-map-seg-active');
			}
			el.dataset['path'] = chapter.file.path;
			el.addEventListener('click', (evt) => {
				const paneType = Keymap.isModEvent(evt);
				const leaf =
					paneType === true || typeof paneType === 'string'
						? this.app.workspace.getLeaf(paneType === true ? 'tab' : paneType)
						: this.app.workspace.getLeaf(false);
				void leaf.openFile(chapter.file);
			});
		};

		// Flowing strip: chapters are cut at row boundaries and
		// continue on the next row — no row is forced to start a
		// fresh chapter, and no chapter is clamped to fit. At each
		// act's first chapter an act pill (labelled, ~110px) sits
		// in the flow before that chapter: the demarcation is the
		// pill itself, with no act rows and no boundary line
		// (ruled 2026-12-31, replacing the part-bar rows). Every
		// chapter bar is one fixed height.
		const GAP = 3;
		const ACT_GAP = 14;
		const PILL_W = 112;
		interface Piece {
			chapter: MapChapter;
			width: number;
			first: boolean;
			/** Gap before this piece (0 at a row start). */
			gapBefore: number;
		}
		interface RowItem {
			kind: 'pill' | 'piece';
			act: number;
			width: number;
			gapBefore: number;
			piece?: Piece;
		}
		const stripEl = root.createDiv({ cls: 'tapestry-map-strip' });
		const rows: RowItem[][] = [];
		let currentRow: RowItem[] = [];
		let x = 0;
		let lastAct: number | null = null;
		const seenActs = new Set<number>();
		const pushRow = (): void => {
			if (currentRow.length > 0) rows.push(currentRow);
			currentRow = [];
			x = 0;
		};
		const place = (width: number, act: number, piece?: Piece): void => {
			const atRowStart = currentRow.length === 0;
			const gapBefore =
				atRowStart || lastAct === null
					? 0
					: act !== lastAct
						? ACT_GAP
						: GAP;
			if (gapBefore + width > innerWidth - x && currentRow.length > 0) {
				pushRow();
				place(width, act, piece);
				return;
			}
			x += gapBefore;
			if (piece) {
				currentRow.push({ kind: 'piece', act, width, gapBefore, piece });
			} else {
				currentRow.push({ kind: 'pill', act, width, gapBefore });
			}
			x += width;
		};
		for (const chapter of chapters) {
			if (!seenActs.has(chapter.act)) {
				seenActs.add(chapter.act);
				place(PILL_W, chapter.act);
			}
			let remaining = widthFor(chapter);
			let first = true;
			while (remaining > 0) {
				const atRowStart = currentRow.length === 0;
				const gapBefore =
					atRowStart || lastAct === null
						? 0
						: chapter.act !== lastAct
							? ACT_GAP
							: GAP;
				const space = innerWidth - x - gapBefore;
				if (space < 12 && currentRow.length > 0) {
					pushRow();
					continue;
				}
				const take = Math.min(space, remaining);
				currentRow.push({
					kind: 'piece',
					act: chapter.act,
					width: take,
					gapBefore,
					piece: { chapter, width: take, first, gapBefore },
				});
				first = false;
				remaining -= take;
				x += gapBefore + take;
				if (remaining > 0) pushRow();
			}
			lastAct = chapter.act;
		}
		pushRow();

		// Uniform chapter height (36px) on every row.
		const CHAPTER_BAR = 36;
		const rowBlockHeight = CHAPTER_BAR;

		for (const laid of rows) {
			const hasPill = laid.some((item) => item.kind === 'pill');
			const block = stripEl.createDiv({
				cls: hasPill
					? 'tapestry-map-block tapestry-map-block-part-start'
					: 'tapestry-map-block',
			});
			block.style.height = `${rowBlockHeight}px`;
			const chapterBar = block.createDiv({ cls: 'tapestry-map-chapterbar' });
			let cursor = 0;
			for (const item of laid) {
				cursor += item.gapBefore;
				if (item.kind === 'pill') {
					const pill = chapterBar.createDiv({ cls: 'tapestry-map-pill' });
					pill.style.left = `${cursor}px`;
					pill.style.width = `${item.width}px`;
					pill.createSpan({
						cls: 'tapestry-map-pill-label',
						text: partLabels[item.act] ?? `Part ${item.act}`,
					});
				} else if (item.piece) {
					segment(
						chapterBar,
						item.piece.chapter,
						cursor,
						item.piece.width,
						item.piece.first,
					);
				}
				cursor += item.width;
			}
		}

		const legend = root.createDiv({ cls: 'tapestry-map-legend' });
		legend.createSpan({ text: 'Status: ' });
		legend.createSpan({ cls: 'tapestry-map-legend-item tapestry-map-status-outlined', text: 'outlined 50%' });
		legend.createSpan({ cls: 'tapestry-map-legend-item tapestry-map-status-draft', text: 'draft 80%' });
		legend.createSpan({ cls: 'tapestry-map-legend-item tapestry-map-status-final', text: 'final 100%' });
	}
}
// collectChapters + render land in the next edit chunk.
