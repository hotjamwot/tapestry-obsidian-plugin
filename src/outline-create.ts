import { App, Notice, TFile, TFolder } from 'obsidian';
import {
	chapterNumberString,
	frontmatterOf,
	getBookFolder,
	getChapterOutlineFile,
	getHeroFile,
	getSortedChapters,
} from './book';

/**
 * The `Create chapter outline` command (spec §9 Q7).
 *
 * Writes `<Hero> - Chapter Outline.md` in the book folder with one
 * empty section per placed chapter: heading the `number`, title line
 * `[[basename]]`, empty body — the renumber path's own new-section
 * format. Explicit command only. Refuses when an Outline already
 * exists. Never created silently inside a reorder.
 */
export async function createChapterOutline(
	app: App,
	activeFile: TFile | null,
): Promise<void> {
	if (!activeFile) {
		new Notice('Open a chapter in the book first.');
		return;
	}
	const bookFolder: TFolder | null = getBookFolder(activeFile);
	if (!bookFolder) {
		new Notice('Tapestry: could not find the book folder for this chapter.');
		return;
	}
	const existing = getChapterOutlineFile(app, bookFolder);
	if (existing) {
		new Notice(`Tapestry: this book already has a Chapter Outline (${existing.name}).`);
		return;
	}
	const hero = getHeroFile(app, bookFolder);
	if (!hero) {
		new Notice('Tapestry: no hero file found in this book folder. Create the outline by hand.');
		return;
	}
	const chapters = getSortedChapters(app, bookFolder);
	if (chapters.length === 0) {
		new Notice('Tapestry: no placed chapters yet. Place a chapter with the binder first.');
		return;
	}

	const level = 2;
	const lines: string[] = [
		'---',
		'type:',
		'  - story-draft',
		'related:',
		`  - "[[${hero.basename}]]"`,
		'area: "[[story]]"',
		'---',
		'',
		`# ${hero.basename} — Chapter Outline`,
		'',
		'> [!note] Created by Tapestry',
		'> One section per placed chapter. The heading is the chapter number alone; the title rides on the `[[\u2026]]` line beneath it. Edit the body here or in the panel.',
		'',
	];
	for (const file of chapters) {
		const number = chapterNumberString(frontmatterOf(app, file));
		if (!number) continue;
		lines.push(`${'#'.repeat(level)} ${number}`, `[[${file.basename}]]`, '');
		lines.push('');
	}
	const path = `${bookFolder.path}/${hero.basename} - Chapter Outline.md`;
	if (app.vault.getAbstractFileByPath(path)) {
		new Notice(`Tapestry: ${path} already exists. Refusing to overwrite.`);
		return;
	}
	const created = await app.vault.create(path, lines.join('\n'));
	new Notice(`Tapestry: created ${created.name} with ${chapters.length} section(s).`);
	await app.workspace.getLeaf().openFile(created);
}