import { App, TFile, TFolder } from 'obsidian';

/** A chapter or hero frontmatter block, as read from `metadataCache`. */
export type Frontmatter = Record<string, unknown>;

/** The frontmatter of a file, or an empty record when it has none. */
export function frontmatterOf(app: App, file: TFile): Frontmatter {
	const fm = app.metadataCache.getFileCache(file)?.frontmatter;
	return fm ?? {};
}

/** A frontmatter value read as a list of strings. A bare string is a one-item list. */
export function stringList(value: unknown): string[] | null {
	if (Array.isArray(value)) {
		return value.map((item) => (typeof item === 'string' ? item : String(item)));
	}
	if (typeof value === 'string') {
		return [value];
	}
	return null;
}

/** True when the frontmatter `type` key names `target`, as a string or a list. */
export function typeIncludes(fm: Frontmatter, target: string): boolean {
	return stringList(fm['type'])?.includes(target) ?? false;
}

/** True when the file is a chapter file, by its `type` key alone. */
export function isChapterFile(app: App, file: TFile): boolean {
	return typeIncludes(frontmatterOf(app, file), 'chapter');
}

/**
 * The book folder of a chapter file.
 * A placed chapter sits in `<book>/Chapters/`, so the book is the grandparent.
 * Any other chapter sits in the book folder itself.
 */
export function getBookFolder(file: TFile): TFolder | null {
	const parent = file.parent;
	if (!parent) {
		return null;
	}
	if (parent.name === 'Chapters') {
		return parent.parent;
	}
	return parent;
}

/**
 * The hero of a book: a direct child of the book folder with
 * `type: project` and `category: book`.
 * Falls back to any direct child with `type: project`.
 */
export function getHeroFile(app: App, bookFolder: TFolder): TFile | null {
	const children = bookFolder.children.filter(
		(child): child is TFile => child instanceof TFile,
	);
	const heroes = children.filter((child) =>
		typeIncludes(frontmatterOf(app, child), 'project'),
	);
	return (
		heroes.find((hero) => frontmatterOf(app, hero)['category'] === 'book') ??
		heroes[0] ??
		null
	);
}

/**
 * The thread names a hero gives its `plot-a`, `plot-b` and `plot-c` keys.
 * A missing hero value leaves the key out. The panel then shows the key.
 */
export function getPlotLabels(app: App, hero: TFile | null): Record<string, string> {
	const labels: Record<string, string> = {};
	if (!hero) {
		return labels;
	}
	const fm = frontmatterOf(app, hero);
	for (const key of ['plot-a', 'plot-b', 'plot-c']) {
		const value = fm[key];
		if (typeof value === 'string' && value.trim()) {
			labels[key] = value;
		}
	}
	return labels;
}

/** Every distinct `story-pov` value on chapter files in the book, sorted. */
export function getBookPovs(app: App, bookFolder: TFolder): string[] {
	const prefix = `${bookFolder.path}/`;
	const povs = new Set<string>();
	for (const file of app.vault.getMarkdownFiles()) {
		if (!file.path.startsWith(prefix)) {
			continue;
		}
		const fm = frontmatterOf(app, file);
		if (!typeIncludes(fm, 'chapter')) {
			continue;
		}
		const pov = fm['story-pov'];
		if (typeof pov === 'string' && pov.trim()) {
			povs.add(pov);
		}
	}
	return [...povs].sort((a, b) => a.localeCompare(b));
}

/** A chapter `number` such as `"1.05"` read as `[act, sequence]`, or null. */
export function parseChapterNumber(value: unknown): [number, number] | null {
	if (typeof value !== 'number' && typeof value !== 'string') {
		return null;
	}
	const match = /^\s*(\d+)\.(\d+)\s*$/.exec(String(value));
	if (!match) {
		return null;
	}
	return [Number(match[1]), Number(match[2])];
}

/** The `number` of a chapter as a string, or null when it has none. */
export function chapterNumberString(fm: Frontmatter): string | null {
	const value = fm['number'];
	if (typeof value === 'string' && value.trim()) {
		return value;
	}
	if (typeof value === 'number') {
		return String(value);
	}
	return null;
}

/** The chapter files in `<book>/Chapters/` that carry a number, in story order. */
export function getSortedChapters(app: App, bookFolder: TFolder): TFile[] {
	const chaptersFolder = bookFolder.children.find(
		(child): child is TFolder =>
			child instanceof TFolder && child.name === 'Chapters',
	);
	if (!chaptersFolder) {
		return [];
	}
	return chaptersFolder.children
		.filter(
			(child): child is TFile =>
				child instanceof TFile && child.extension === 'md',
		)
		.filter((file) => {
			const fm = frontmatterOf(app, file);
			return (
				typeIncludes(fm, 'chapter') && parseChapterNumber(fm['number']) !== null
			);
		})
		.sort((a, b) => {
			const parsedA = parseChapterNumber(frontmatterOf(app, a)['number']) ?? [0, 0];
			const parsedB = parseChapterNumber(frontmatterOf(app, b)['number']) ?? [0, 0];
			if (parsedA[0] !== parsedB[0]) {
				return parsedA[0] - parsedB[0];
			}
			if (parsedA[1] !== parsedB[1]) {
				return parsedA[1] - parsedB[1];
			}
			return a.basename.localeCompare(b.basename);
		});
}

/**
 * A `related` value names the hero when it is the hero's basename or path,
 * as a bare name, a `[[wikilink]]`, or one item of a list.
 */
export function relatedNamesHero(value: unknown, hero: TFile): boolean {
	const names = stringList(value) ?? [];
	return names.some((name) => {
		const cleaned = name
			.trim()
			.replace(/^\[\[/, '')
			.replace(/\]\]$/, '')
			.split('|')[0]
			?.trim();
		return cleaned === hero.basename || cleaned === hero.path;
	});
}

/**
 * A book satellite file in the book folder: the hero's basename plus a
 * fixed suffix, e.g. `<Hero> - Chapter Outline.md`. The folder name is
 * not the key — folders carry series prefixes (`4 - A Supermodel Slain/`)
 * while satellites name the hero (§R2). The hero is the anchor.
 */
function satelliteByName(app: App, bookFolder: TFolder, suffix: string): TFile | null {
	const hero = getHeroFile(app, bookFolder);
	if (!hero) {
		return null;
	}
	const file = app.vault.getAbstractFileByPath(
		`${bookFolder.path}/${hero.basename}${suffix}.md`,
	);
	return file instanceof TFile ? file : null;
}

/**
 * The Chapter Outline file of a book.
 *
 * Primary, per §R2/R1: a file in the book folder named
 * `<Hero> - Chapter Outline` whose `related` names the hero.
 * The Outline's `type` is `story-draft` — the umbrella type for
 * outlines, beats and working copies — so the type alone never
 * identifies it; the name plus the `related` link do.
 * Fallbacks, in order: any `story-draft` in the book folder whose
 * `related` names the hero; `<Hero> - Chapter Outline.md` by name
 * alone; `<book folder name> - Chapter Outline.md` by name alone.
 * Returns null when the book has no such file.
 */
export function getChapterOutlineFile(app: App, bookFolder: TFolder): TFile | null {
	const prefix = `${bookFolder.path}/`;
	const candidates: TFile[] = [];
	for (const file of app.vault.getMarkdownFiles()) {
		if (file.path.startsWith(prefix)) {
			candidates.push(file);
		}
	}
	const hero = getHeroFile(app, bookFolder);
	if (hero) {
		const named = candidates.find(
			(file) =>
				file.basename === `${hero.basename} - Chapter Outline` &&
				relatedNamesHero(frontmatterOf(app, file)['related'], hero),
		);
		if (named) {
			return named;
		}
		const drafted = candidates.find(
			(file) =>
				typeIncludes(frontmatterOf(app, file), 'story-draft') &&
				relatedNamesHero(frontmatterOf(app, file)['related'], hero),
		);
		if (drafted) {
			return drafted;
		}
		const byHeroName = satelliteByName(app, bookFolder, ' - Chapter Outline');
		if (byHeroName) {
			return byHeroName;
		}
	}
	const byFolderName = app.vault.getAbstractFileByPath(
		`${bookFolder.path}/${bookFolder.name} - Chapter Outline.md`,
	);
	return byFolderName instanceof TFile ? byFolderName : null;
}

/**
 * Every book in the vault, by its hero file.
 * A book folder holds a direct child with `type: project` and `category: book`.
 * Falls back to the folders that hold chapter files when no hero exists.
 * Sorted by folder name.
 */
export function getBooks(app: App): TFolder[] {
	const byPath = new Map<string, TFolder>();
	for (const file of app.vault.getMarkdownFiles()) {
		const fm = frontmatterOf(app, file);
		if (typeIncludes(fm, 'project') && fm['category'] === 'book') {
			const parent = file.parent;
			if (parent) {
				byPath.set(parent.path, parent);
			}
		}
	}
	if (byPath.size === 0) {
		for (const file of app.vault.getMarkdownFiles()) {
			if (isChapterFile(app, file)) {
				const book = getBookFolder(file);
				if (book) {
					byPath.set(book.path, book);
				}
			}
		}
	}
	return [...byPath.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The act of a chapter: `story-act` when present, else the act component
 * of its `number`. Null when neither exists.
 */
export function actOfChapter(fm: Frontmatter): number | null {
	const rawAct = fm['story-act'];
	if (typeof rawAct === 'number' && Number.isFinite(rawAct)) {
		return rawAct;
	}
	if (typeof rawAct === 'string' && /^\d+$/.test(rawAct.trim())) {
		return Number(rawAct.trim());
	}
	return parseChapterNumber(fm['number'])?.[0] ?? null;
}

/** The `<book>/Chapters/` folder of a book, or null when it has none. */
export function getChaptersFolder(book: TFolder): TFolder | null {
	const folder = book.children.find(
		(child): child is TFolder =>
			child instanceof TFolder && child.name === 'Chapters',
	);
	return folder ?? null;
}

/** A chapter title: the filename with any number prefix removed. */
export function chapterTitle(file: TFile): string {
	return file.basename.replace(/^\s*\d+\.\d+\s+/, '');
}
