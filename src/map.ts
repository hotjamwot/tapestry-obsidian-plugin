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

function statusCueClass(status: string): string {
	const value = status.toLowerCase();
	if (value.includes('outline')) return ' tapestry-map-seg-outlined';
	if (value.includes('edit')) return ' tapestry-map-seg-editpass';
	if (value.includes('final')) return ' tapestry-map-seg-final';
	if (value.includes('draft')) return ' tapestry-map-seg-draft';
	return '';
}

/**
 * The story map: a Bases view over a book's placed chapters.
 * One row per act, left-aligned, scaled so the longest act spans
 * the full track width. Click opens the chapter (5b); the active
 * chapter is highlighted.
 */
export class TapestryMapView extends BasesView {
	type = MAP_VIEW_TYPE;
	plugin: TapestryPlugin;
	containerEl: HTMLElement;
	wordCache = new Map<string, { mtime: number; words: number }>();
	generation = 0;
	lastWidth = 0;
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
			if (width === 0 || Math.abs(width - this.lastWidth) < 8) return;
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
		// Scale to the LONGEST act, not the whole book: the longest act
		// spans 100% of the track and every other act compares against
		// it. Track width is the current pane width (label + gaps
		// subtracted, re-measured on resize), so the map fits a normal
		// file pane with both sidebars open.
		const actWords = new Map<number, number>();
		for (const c of chapters) actWords.set(c.act, (actWords.get(c.act) ?? 0) + c.words);
		const longestActWords = Math.max(0, ...actWords.values());
		const paneWidth = root.clientWidth || 900;
		this.lastWidth = paneWidth;
		const trackWidth =
			longestActWords > 0
				? Math.max(paneWidth - 180, 240)
				: chapters.length * 24;
		const widthFor = (chapter: MapChapter): number =>
			longestActWords > 0 && chapter.words > 0
				? Math.max((chapter.words / longestActWords) * trackWidth, 6)
				: 12;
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
			heightCls: string,
		): void => {
			const hex = settings.povColours[chapter.pov] ?? settings.defaultPovColour;
			const el = parent.createDiv({
				cls: `tapestry-map-seg ${heightCls}${statusCueClass(chapter.status)}`,
			});
			el.style.left = `${leftPx}px`;
			el.style.width = `${widthFor(chapter)}px`;
			el.style.backgroundColor = hex;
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

		const scrollEl = root.createDiv({ cls: 'tapestry-map-scroll' });
		const innerEl = scrollEl.createDiv({ cls: 'tapestry-map-inner' });
		innerEl.style.width = `${trackWidth + 160}px`;

		// No Book row: the act rows alone carry the shape. Every act
		// starts at the left edge, so the full-width Book curve that
		// forced horizontal scrolling is gone.
		const acts = [...new Set(chapters.map((c) => c.act))].sort((a, b) => a - b);
		for (const act of acts) {
			const row = innerEl.createDiv({ cls: 'tapestry-map-row tapestry-map-row-act' });
			row.createDiv({ cls: 'tapestry-map-row-label', text: partLabels[act] ?? `Part ${act}` });
			const track = row.createDiv({ cls: 'tapestry-map-track' });
			track.style.width = `${trackWidth}px`;
			// Every act row starts at the left edge (x = 0). No row is
			// offset to its book position, so there is no Gantt stagger:
			// act length reads directly from where the row ends, at the
			// same words-per-pixel scale as every other row.
			let actCursor = 0;
			for (const chapter of chapters.filter((c) => c.act === act)) {
				segment(track, chapter, actCursor, 'tapestry-map-seg-act');
				actCursor += widthFor(chapter);
			}
		}

		const legend = root.createDiv({ cls: 'tapestry-map-legend' });
		legend.createSpan({ text: 'Status edge: ' });
		legend.createSpan({ cls: 'tapestry-map-legend-item tapestry-map-seg-outlined', text: 'outlined' });
		legend.createSpan({ cls: 'tapestry-map-legend-item tapestry-map-seg-draft', text: 'draft' });
		legend.createSpan({ cls: 'tapestry-map-legend-item tapestry-map-seg-editpass', text: 'edit pass' });
		legend.createSpan({ cls: 'tapestry-map-legend-item tapestry-map-seg-final', text: 'final' });
	}
}
// collectChapters + render land in the next edit chunk.
