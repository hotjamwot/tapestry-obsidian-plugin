import { App, TFile, TFolder } from 'obsidian';
import {
	actOfChapter,
	chapterNumberString,
	chapterTitle,
	frontmatterOf,
	getChapterOutlineFile,
	getChaptersFolder,
	getHeroFile,
	isChapterFile,
	parseChapterNumber,
	relatedNamesHero,
} from './book';
import {
	modeSectionLevel,
	outlineSectionBlock,
	parseOutlineItems,
	rebuildOutline,
	removeOutlineSection,
	type SectionPlacement,
} from './outline';

/**
 * The renumber path: the one operation that rewrites order everywhere.
 *
 * Order lives in the filename prefix, the `number` key, the Outline heading
 * and section position, the transclusion anchor and the H1 prefix.
 * One move rewrites all of them: full plan, one confirm, two-phase renames,
 * then frontmatter, Outline, anchors and H1s. Afterward the vault is scanned
 * for stale citations. The scan reports. It never rewrites.
 */

/** One chapter in a desired post-drag order. */
export interface DesiredChapter {
	file: TFile;
	act: number;
}

/** One chapter whose filename, number or act changes. */
export interface ReorderMove {
	file: TFile;
	oldNumber: string | null;
	newNumber: string;
	oldAct: number | null;
	newAct: number;
	oldBasename: string;
	newBasename: string;
	oldPath: string;
	newPath: string;
}

/** A complete, confirmed-before-execution reorder. */
export interface ReorderPlan {
	book: TFolder;
	outlineFile: TFile | null;
	moves: ReorderMove[];
	placements: SectionPlacement[];
	originalActByNumber: Map<string, number>;
	newSectionNumbers: string[];
}

/** A plan to move one chapter to Cut-Scenes, section travelling with it. */
export interface CutPlan {
	book: TFolder;
	file: TFile;
	oldNumber: string | null;
	destFolderPath: string;
	destPath: string;
	outlineFile: TFile | null;
	sectionBlock: string[] | null;
}

/** One old-to-new number pairing for the stale-citation scan. */
export interface ScanPair {
	oldNumber: string;
	newNumber: string;
	filePath: string;
}

/** One stale citation hit. */
export interface CitationHit {
	path: string;
	line: number;
	text: string;
}

/** The scan result. Entries cap at 200. The total counts everything. */
export interface ScanReport {
	entries: CitationHit[];
	total: number;
}

/** One drift found by Check book. */
export interface DriftEntry {
	path: string;
	kind: string;
	detail: string;
}

/** The Check book result. */
export interface CheckReport {
	bookName: string;
	drifts: DriftEntry[];
	checked: number;
}

/** One chapter whose H1 number prefix repair rewrites. */
export interface H1Fix {
	file: TFile;
	newPath: string;
	number: string;
}

/** One chapter whose `number`/`story-act` repair writes from the truth. */
export interface FrontmatterFix {
	file: TFile;
	newPath: string;
	number: string;
	act: number;
}

/**
 * A Check book repair plan. Numbers never change under repair, so
 * citations are untouched: filename, H1 prefix, `story-act` and the
 * Outline are brought back in line with the existing `number`.
 */
export interface RepairPlan {
	book: TFolder;
	outlineFile: TFile;
	moves: ReorderMove[];
	placements: SectionPlacement[];
	originalActByNumber: Map<string, number>;
	newSectionNumbers: string[];
	h1Fixes: H1Fix[];
	frontmatterFixes: FrontmatterFix[];
	orderChanges: boolean;
	unrepairable: DriftEntry[];
}

function formatChapterNumber(act: number, sequence: number): string {
	return `${act}.${String(sequence).padStart(2, '0')}`;
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

type PlanResult<T> = { plan: T } | { error: string };

/**
 * Builds the full reorder plan from current state.
 * Refuses on a missing Outline heading, a taken filename, a duplicate
 * heading, or a missing Outline file. Writes nothing.
 */
export async function buildReorderPlan(
	app: App,
	book: TFolder,
	desired: DesiredChapter[],
): Promise<PlanResult<ReorderPlan>> {
	const chaptersFolder = getChaptersFolder(book);
	if (!chaptersFolder) {
		return { error: `No Chapters folder in ${book.name}. Refusing to renumber.` };
	}
	const outlineFile = getChapterOutlineFile(app, book);
	if (!outlineFile) {
		return {
			error: `No Chapter Outline file in ${book.name}. Refusing to renumber.`,
		};
	}
	const content = await app.vault.read(outlineFile);
	const items = parseOutlineItems(content);
	const sectionNumbers: string[] = [];
	for (const item of items) {
		if (item.kind === 'section') {
			if (sectionNumbers.includes(item.number)) {
				return {
					error: `Duplicate Outline heading ${item.number}. Refusing to renumber.`,
				};
			}
			sectionNumbers.push(item.number);
		}
	}
	const level = modeSectionLevel(content);

	const desiredPaths = new Set<string>();
	for (const entry of desired) {
		if (desiredPaths.has(entry.file.path)) {
			return { error: `Duplicate chapter in plan: ${entry.file.basename}.` };
		}
		desiredPaths.add(entry.file.path);
	}

	const byAct = new Map<number, DesiredChapter[]>();
	for (const entry of desired) {
		const group = byAct.get(entry.act) ?? [];
		group.push(entry);
		byAct.set(entry.act, group);
	}

	const moves: ReorderMove[] = [];
	const placements: SectionPlacement[] = [];
	const originalActByNumber = new Map<string, number>();
	const newSectionNumbers: string[] = [];
	const finalPaths = new Set<string>();
	const finalHeadings = new Set<string>();

	for (const act of [...byAct.keys()].sort((a, b) => a - b)) {
		const group = byAct.get(act) ?? [];
		let sequence = 0;
		for (const entry of group) {
			sequence += 1;
			const newNumber = formatChapterNumber(act, sequence);
			const fm = frontmatterOf(app, entry.file);
			const oldNumber = chapterNumberString(fm);
			const oldAct = actOfChapter(fm);
			if (oldNumber !== null) {
				if (!sectionNumbers.includes(oldNumber)) {
					return {
						error: `Missing Outline heading for ${oldNumber} (${entry.file.basename}). Refusing to renumber.`,
					};
				}
				originalActByNumber.set(oldNumber, oldAct ?? act);
			}
			const newBasename = `${newNumber} ${chapterTitle(entry.file)}`;
			const newPath = `${chaptersFolder.path}/${newBasename}.md`;
			if (finalPaths.has(newPath)) {
				return { error: `Duplicate filename in plan: ${newBasename}.md.` };
			}
			finalPaths.add(newPath);
			if (finalHeadings.has(newNumber)) {
				return { error: `Duplicate Outline heading ${newNumber} in plan.` };
			}
			finalHeadings.add(newNumber);
			const occupant = app.vault.getAbstractFileByPath(newPath);
			if (
				occupant instanceof TFile &&
				!desiredPaths.has(occupant.path)
			) {
				return { error: `Filename taken: ${newBasename}.md. Refusing to renumber.` };
			}
			if (oldNumber === null) {
				newSectionNumbers.push(newNumber);
				placements.push({
					oldNumber: null,
					newNumber,
					act,
					newBlockLines: [
						`${'#'.repeat(level)} ${newNumber}`,
						`[[${newBasename}]]`,
						'',
					],
				});
			} else {
				placements.push({ oldNumber, newNumber, act });
			}
			if (
				newPath !== entry.file.path ||
				newNumber !== oldNumber ||
				act !== oldAct
			) {
				moves.push({
					file: entry.file,
					oldNumber,
					newNumber,
					oldAct,
					newAct: act,
					oldBasename: entry.file.basename,
					newBasename,
					oldPath: entry.file.path,
					newPath,
				});
			}
		}
	}

	// Sections with no placed chapter stay in the Outline, in place by act.
	const desiredOldNumbers = new Set(
		placements
			.map((placement) => placement.oldNumber)
			.filter((value): value is string => value !== null),
	);
	const orphans = sectionNumbers
		.filter((number) => !desiredOldNumbers.has(number))
		.sort((a, b) => {
			const pa = parseChapterNumber(a) ?? [0, 0];
			const pb = parseChapterNumber(b) ?? [0, 0];
			return pa[0] - pb[0] || pa[1] - pb[1];
		});
	for (const number of orphans) {
		if (finalHeadings.has(number)) {
			return { error: `Duplicate Outline heading ${number} in plan.` };
		}
		finalHeadings.add(number);
		const act = parseChapterNumber(number)?.[0] ?? 0;
		originalActByNumber.set(number, act);
		placements.push({ oldNumber: number, newNumber: number, act });
	}
	placements.sort((a, b) => a.act - b.act);

	return {
		plan: {
			book,
			outlineFile,
			moves,
			placements,
			originalActByNumber,
			newSectionNumbers,
		},
	};
}

/** Rewrites the H1 number prefix and transclusion anchors in one chapter body. */
function rewriteChapterBody(
	content: string,
	oldNumber: string,
	newNumber: string,
	outlineBasename: string,
): string {
	const lines = content.split('\n');
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i] ?? '';
		if (/^#\s+\d+\.\d+(\s+|$)/.test(line)) {
			lines[i] = line.replace(/^#\s+\d+\.\d+/, `# ${newNumber}`);
			break;
		}
	}
	let next = lines.join('\n');
	if (outlineBasename) {
		const oldAnchor = `![[${outlineBasename}#${oldNumber}]]`;
		const newAnchor = `![[${outlineBasename}#${newNumber}]]`;
		next = next.split(oldAnchor).join(newAnchor);
	}
	return next;
}

/**
 * Executes a confirmed reorder plan.
 * Renames go through temporary names first, so a chain of moves cannot collide.
 * The Outline rebuild reads fresh content after the renames, so the title
 * lines Obsidian repaired during renameFile are the ones that travel.
 */
export async function executeReorderPlan(
	app: App,
	plan: ReorderPlan,
): Promise<{ scanPairs: ScanPair[] }> {
	const renames = plan.moves.filter((move) => move.newPath !== move.oldPath);
	const tempByOldPath = new Map<string, string>();
	let counter = 0;
	for (const move of renames) {
		const folder = move.newPath.slice(
			0,
			move.newPath.lastIndexOf('/'),
		);
		let tempPath = `${folder}/.tapestry-tmp-${counter}.md`;
		while (app.vault.getAbstractFileByPath(tempPath)) {
			counter += 1;
			tempPath = `${folder}/.tapestry-tmp-${counter}.md`;
		}
		counter += 1;
		await app.fileManager.renameFile(move.file, tempPath);
		tempByOldPath.set(move.oldPath, tempPath);
	}
	for (const move of renames) {
		const tempPath = tempByOldPath.get(move.oldPath);
		const tempFile = tempPath ? app.vault.getFileByPath(tempPath) : null;
		if (!tempFile) {
			throw new Error(`Temporary rename missing for ${move.oldBasename}.`);
		}
		await app.fileManager.renameFile(tempFile, move.newPath);
	}

	if (plan.outlineFile) {
		const fresh = await app.vault.read(plan.outlineFile);
		const rebuilt = rebuildOutline(
			fresh,
			plan.placements,
			plan.originalActByNumber,
		);
		if (rebuilt === null) {
			throw new Error(
				'Outline rebuild failed. Files were renamed. Run Check book before writing more.',
			);
		}
		if (rebuilt !== fresh) {
			await app.vault.modify(plan.outlineFile, rebuilt);
		}
	}

	for (const move of plan.moves) {
		if (move.newNumber === move.oldNumber && move.newAct === move.oldAct) {
			continue;
		}
		const file = app.vault.getFileByPath(move.newPath) ?? move.file;
		await app.fileManager.processFrontMatter(file, (fm) => {
			const record = fm as Record<string, unknown>;
			record['number'] = move.newNumber;
			record['story-act'] = move.newAct;
		});
	}

	const outlineBasename = plan.outlineFile?.basename ?? '';
	for (const move of plan.moves) {
		if (!move.oldNumber || move.newNumber === move.oldNumber) {
			continue;
		}
		const file = app.vault.getFileByPath(move.newPath) ?? move.file;
		const content = await app.vault.read(file);
		const next = rewriteChapterBody(
			content,
			move.oldNumber,
			move.newNumber,
			outlineBasename,
		);
		if (next !== content) {
			await app.vault.modify(file, next);
		}
	}

	return {
		scanPairs: plan.moves
			.filter(
				(move): move is ReorderMove & { oldNumber: string } =>
					move.oldNumber !== null && move.newNumber !== move.oldNumber,
			)
			.map((move) => ({
				oldNumber: move.oldNumber,
				newNumber: move.newNumber,
				filePath: move.newPath,
			})),
	};
}

/** Builds a cut-scene plan. Refuses when the destination name is taken. */
export async function buildCutPlan(
	app: App,
	book: TFolder,
	file: TFile,
): Promise<PlanResult<CutPlan>> {
	const destFolderPath = `${book.path}/Revision/Cut-Scenes`;
	const destPath = `${destFolderPath}/${file.basename}.md`;
	if (app.vault.getAbstractFileByPath(destPath)) {
		return { error: `Filename taken in Cut-Scenes: ${file.basename}.md.` };
	}
	const outlineFile = getChapterOutlineFile(app, book);
	const oldNumber = chapterNumberString(frontmatterOf(app, file));
	let sectionBlock: string[] | null = null;
	if (outlineFile && oldNumber) {
		const content = await app.vault.read(outlineFile);
		sectionBlock = outlineSectionBlock(content, oldNumber);
	}
	return {
		plan: {
			book,
			file,
			oldNumber,
			destFolderPath,
			destPath,
			outlineFile,
			sectionBlock,
		},
	};
}

/**
 * Executes a confirmed cut.
 * The Outline section is appended to the chapter file first, verbatim,
 * after a `---` separator. Then the file moves. Then the section leaves
 * the Outline. A failure mid-way duplicates rather than loses prose.
 */
export async function executeCutPlan(
	app: App,
	plan: CutPlan,
): Promise<{ scanPairs: ScanPair[] }> {
	if (plan.sectionBlock && plan.sectionBlock.length > 0) {
		const content = await app.vault.read(plan.file);
		const blockText = plan.sectionBlock.join('\n').replace(/\s+$/, '');
		const base = content.endsWith('\n') ? content : `${content}\n`;
		await app.vault.modify(plan.file, `${base}\n---\n\n${blockText}\n`);
	}
	if (!app.vault.getAbstractFileByPath(plan.destFolderPath)) {
		await app.vault.createFolder(plan.destFolderPath);
	}
	await app.fileManager.renameFile(plan.file, plan.destPath);
	if (plan.outlineFile && plan.oldNumber) {
		const fresh = await app.vault.read(plan.outlineFile);
		const removed = removeOutlineSection(fresh, plan.oldNumber);
		if (removed !== null && removed !== fresh) {
			await app.vault.modify(plan.outlineFile, removed);
		}
	}
	return {
		scanPairs: plan.oldNumber
			? [
					{
						oldNumber: plan.oldNumber,
						newNumber: '(cut)',
						filePath: plan.destPath,
					},
				]
			: [],
	};
}

/**
 * Scans for old chapter numbers as plain text, two-tier scope (§9 Q6):
 * the book folder subtree, plus any file anywhere whose `related`
 * links the book's hero. Numbers repeat across books, so a vault-wide
 * scan floods the report with other books' same-number chapters.
 * Reports only. It never rewrites a hit. The moved chapters and the
 * Outline itself are excluded. They were just rewritten correctly.
 */
export async function scanStaleCitations(
	app: App,
	book: TFolder,
	pairs: ScanPair[],
	excludePaths: Set<string>,
): Promise<ScanReport> {
	const entries: CitationHit[] = [];
	let total = 0;
	if (pairs.length === 0) {
		return { entries, total };
	}
	const patterns = pairs.map(
		(pair) =>
			new RegExp(`(?<![0-9.])${escapeRegExp(pair.oldNumber)}(?![0-9])`),
	);
	const hero = getHeroFile(app, book);
	const prefix = `${book.path}/`;
	const files = app.vault
		.getMarkdownFiles()
		.filter((file) => {
			if (file.path.startsWith(prefix)) return true;
			if (!hero) return false;
			return relatedNamesHero(frontmatterOf(app, file)['related'], hero);
		})
		.sort((a, b) => a.path.localeCompare(b.path));
	for (const file of files) {
		if (excludePaths.has(file.path)) {
			continue;
		}
		let content: string;
		try {
			content = await app.vault.cachedRead(file);
		} catch {
			continue;
		}
		const lines = content.split('\n');
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i] ?? '';
			if (!patterns.some((pattern) => pattern.test(line))) {
				continue;
			}
			total += 1;
			if (entries.length < 200) {
				entries.push({
					path: file.path,
					line: i + 1,
					text: line.trim().slice(0, 140),
				});
			}
		}
	}
	return { entries, total };
}

/**
 * Check book, read-only. Compares filename prefix, H1 prefix, Outline
 * heading and section order against the `number` and `story-act` truth.
 * Reports every drift. Repairs nothing.
 */
export async function checkBook(
	app: App,
	book: TFolder,
): Promise<CheckReport> {
	const drifts: DriftEntry[] = [];
	const chaptersFolder = getChaptersFolder(book);
	if (!chaptersFolder) {
		return {
			bookName: book.name,
			checked: 0,
			drifts: [
				{ path: book.path, kind: 'book', detail: 'No Chapters folder.' },
			],
		};
	}
	const outlineFile = getChapterOutlineFile(app, book);
	let outlineNumbers: string[] = [];
	if (outlineFile) {
		const content = await app.vault.read(outlineFile);
		outlineNumbers = parseOutlineItems(content)
			.filter((item) => item.kind === 'section')
			.map((item) => (item.kind === 'section' ? item.number : ''));
	}
	const placed = chaptersFolder.children.filter(
		(child): child is TFile =>
			child instanceof TFile &&
			child.extension === 'md' &&
			isChapterFile(app, child),
	);
	for (const file of placed) {
		const fm = frontmatterOf(app, file);
		const number = chapterNumberString(fm);
		if (!number) {
			drifts.push({
				path: file.path,
				kind: 'number',
				detail: 'No number. The renumber path has not placed this chapter.',
			});
			continue;
		}
		const act = actOfChapter(fm);
		const parsed = parseChapterNumber(number);
		if (act !== null && parsed && act !== parsed[0]) {
			drifts.push({
				path: file.path,
				kind: 'act',
				detail: `story-act is ${act}; number act is ${parsed[0]}.`,
			});
		}
		const expectedBasename = `${number} ${chapterTitle(file)}`;
		if (file.basename !== expectedBasename) {
			drifts.push({
				path: file.path,
				kind: 'filename',
				detail: `Filename is ${file.basename}.md; number says ${expectedBasename}.md.`,
			});
		}
		const content = await app.vault.read(file);
		const h1 = content
			.split('\n')
			.find((line) => /^#\s+\S/.test(line));
		if (!h1) {
			drifts.push({
				path: file.path,
				kind: 'h1',
				detail: 'No H1 in the chapter.',
			});
		} else if (!/^#\s+\d+\.\d+(\s+|$)/.test(h1)) {
			drifts.push({
				path: file.path,
				kind: 'h1',
				detail: 'H1 has no number prefix.',
			});
		} else if (!h1.startsWith(`# ${number} `) && h1.trim() !== `# ${number}`) {
			drifts.push({
				path: file.path,
				kind: 'h1',
				detail: `H1 prefix disagrees with number ${number}.`,
			});
		}
		if (!outlineNumbers.includes(number)) {
			drifts.push({
				path: file.path,
				kind: 'heading',
				detail: `No Outline heading for ${number}.`,
			});
		}
	}
	const expectedOrder = placed
		.map((file) => chapterNumberString(frontmatterOf(app, file)))
		.filter((value): value is string => value !== null)
		.sort((a, b) => {
			const pa = parseChapterNumber(a) ?? [0, 0];
			const pb = parseChapterNumber(b) ?? [0, 0];
			return pa[0] - pb[0] || pa[1] - pb[1];
		});
	const actualOrder = outlineNumbers.filter((number) =>
		expectedOrder.includes(number),
	);
	if (actualOrder.join(',') !== expectedOrder.join(',')) {
		drifts.push({
			path: outlineFile?.path ?? book.path,
			kind: 'order',
			detail: 'Outline section order differs from number order.',
		});
	}
	return { bookName: book.name, drifts, checked: placed.length };
}
/**
 * Builds a Check book repair plan. `number` is the truth and never
 * changes, so no citation goes stale: the filename, the H1 prefix,
 * `story-act`, the Outline heading, and the Outline section order are
 * brought back in line with it. Drifts that need a human decision —
 * a chapter with no number, a `story-act` that disagrees with the
 * number's act, a missing H1 — are listed as unrepairable.
 * Refuses on duplicate numbers or a taken filename. Writes nothing.
 */
export async function buildRepairPlan(
	app: App,
	book: TFolder,
): Promise<PlanResult<RepairPlan>> {
	const chaptersFolder = getChaptersFolder(book);
	if (!chaptersFolder) {
		return { error: `No Chapters folder in ${book.name}. Refusing to repair.` };
	}
	const outlineFile = getChapterOutlineFile(app, book);
	if (!outlineFile) {
		return {
			error: `No Chapter Outline file in ${book.name}. Refusing to repair. Create one with the Create chapter outline command first.`,
		};
	}
	const content = await app.vault.read(outlineFile);
	const items = parseOutlineItems(content);
	const sectionNumbers: string[] = [];
	for (const item of items) {
		if (item.kind === 'section') {
			if (sectionNumbers.includes(item.number)) {
				return {
					error: `Duplicate Outline heading ${item.number}. Refusing to repair.`,
				};
			}
			sectionNumbers.push(item.number);
		}
	}
	const level = modeSectionLevel(content);
	const placed = chaptersFolder.children.filter(
		(child): child is TFile =>
			child instanceof TFile &&
			child.extension === 'md' &&
			isChapterFile(app, child),
	);

	const unrepairable: DriftEntry[] = [];
	const seenNumbers = new Map<string, string>();
	const desired: { file: TFile; number: string; act: number }[] = [];
	for (const file of placed) {
		const fm = frontmatterOf(app, file);
		const number = chapterNumberString(fm);
		if (!number) {
			unrepairable.push({
				path: file.path,
				kind: 'number',
				detail: 'No number. Place it with the binder first.',
			});
			continue;
		}
		const parsed = parseChapterNumber(number);
		if (!parsed) {
			unrepairable.push({
				path: file.path,
				kind: 'number',
				detail: `Number '${number}' is not act.sequence. Fix it by hand.`,
			});
			continue;
		}
		if (seenNumbers.has(number)) {
			return {
				error: `Duplicate number ${number} (${seenNumbers.get(number)} and ${file.basename}). Refusing to repair.`,
			};
		}
		seenNumbers.set(number, file.basename);
		const act = parsed[0];
		const statedAct = actOfChapter(fm);
		if (statedAct !== null && statedAct !== act) {
			unrepairable.push({
				path: file.path,
				kind: 'act',
				detail: `story-act is ${statedAct}; number act is ${act}. Repair follows number; fix the mismatch by hand if number is wrong.`,
			});
		}
		desired.push({ file, number, act });
	}
	desired.sort((a, b) => {
		const pa = parseChapterNumber(a.number) ?? [0, 0];
		const pb = parseChapterNumber(b.number) ?? [0, 0];
		return pa[0] - pb[0] || pa[1] - pb[1];
	});
	return buildRepairPlanRest(app, book, {
		chaptersFolder, outlineFile, sectionNumbers, level, desired, unrepairable,
	});
}


interface RepairContext {
	chaptersFolder: TFolder;
	outlineFile: TFile;
	sectionNumbers: string[];
	level: number;
	desired: { file: TFile; number: string; act: number }[];
	unrepairable: DriftEntry[];
}

async function buildRepairPlanRest(
	app: App,
	book: TFolder,
	ctx: RepairContext,
): Promise<PlanResult<RepairPlan>> {
	const { chaptersFolder, outlineFile, sectionNumbers, level, desired, unrepairable } = ctx;
	const moves: ReorderMove[] = [];
	const placements: SectionPlacement[] = [];
	const originalActByNumber = new Map<string, number>();
	const newSectionNumbers: string[] = [];
	const h1Fixes: H1Fix[] = [];
	const frontmatterFixes: FrontmatterFix[] = [];
	const finalPaths = new Set<string>();
	const desiredPaths = new Set(desired.map((entry) => entry.file.path));

	for (const entry of desired) {
		const { file, number, act } = entry;
		const fm = frontmatterOf(app, file);
		const statedAct = actOfChapter(fm);
		const newBasename = `${number} ${chapterTitle(file)}`;
		const newPath = `${chaptersFolder.path}/${newBasename}.md`;
		if (finalPaths.has(newPath)) {
			return { error: `Duplicate filename in plan: ${newBasename}.md.` };
		}
		finalPaths.add(newPath);
		const occupant = app.vault.getAbstractFileByPath(newPath);
		if (occupant instanceof TFile && !desiredPaths.has(occupant.path)) {
			return { error: `Filename taken: ${newBasename}.md. Refusing to repair.` };
		}
		if (sectionNumbers.includes(number)) {
			originalActByNumber.set(number, act);
			placements.push({ oldNumber: number, newNumber: number, act });
		} else {
			newSectionNumbers.push(number);
			placements.push({
				oldNumber: null,
				newNumber: number,
				act,
				newBlockLines: [`${'#'.repeat(level)} ${number}`, `[[${newBasename}]]`, ''],
			});
		}
		if (newPath !== file.path || statedAct !== act) {
			moves.push({
				file,
				oldNumber: number,
				newNumber: number,
				oldAct: statedAct,
				newAct: act,
				oldBasename: file.basename,
				newBasename,
				oldPath: file.path,
				newPath,
			});
		}
		if (statedAct !== act) {
			frontmatterFixes.push({ file, newPath, number, act });
		}
		const body = await app.vault.read(file);
		const h1 = body.split('\n').find((line) => /^#\s+\S/.test(line));
		if (!h1) {
			unrepairable.push({
				path: file.path,
				kind: 'h1',
				detail: 'No H1 in the chapter. Repair never invents one.',
			});
		} else if (
			!/^#\s+\d+\.\d+(\s+|$)/.test(h1) ||
			(!h1.startsWith(`# ${number} `) && h1.trim() !== `# ${number}`)
		) {
			h1Fixes.push({ file, newPath, number });
		}
	}

	const desiredNumbers = new Set(desired.map((entry) => entry.number));
	const orphans = sectionNumbers
		.filter((number) => !desiredNumbers.has(number))
		.sort((a, b) => {
			const pa = parseChapterNumber(a) ?? [0, 0];
			const pb = parseChapterNumber(b) ?? [0, 0];
			return pa[0] - pb[0] || pa[1] - pb[1];
		});
	for (const number of orphans) {
		const act = parseChapterNumber(number)?.[0] ?? 0;
		originalActByNumber.set(number, act);
		placements.push({ oldNumber: number, newNumber: number, act });
	}
	placements.sort((a, b) => a.act - b.act);

	const expectedOrder = desired.map((entry) => entry.number);
	const actualOrder = sectionNumbers.filter((number) => desiredNumbers.has(number));
	const orderChanges = actualOrder.join(',') !== expectedOrder.join(',');

	return {
		plan: {
			book,
			outlineFile,
			moves,
			placements,
			originalActByNumber,
			newSectionNumbers,
			h1Fixes,
			frontmatterFixes,
			orderChanges,
			unrepairable,
		},
	};
}


/**
 * Executes a confirmed repair plan. Order of operations mirrors the
 * renumber path: two-phase renames first, then the Outline rebuild
 * (so repaired wikilinks travel), then `story-act`, then H1 prefixes.
 * Numbers never change, so no citation scan is needed.
 */
export async function executeRepairPlan(
	app: App,
	plan: RepairPlan,
): Promise<void> {
	const renames = plan.moves.filter((move) => move.newPath !== move.oldPath);
	const tempByOldPath = new Map<string, string>();
	let counter = 0;
	for (const move of renames) {
		const folder = move.newPath.slice(0, move.newPath.lastIndexOf('/'));
		let tempPath = `${folder}/.tapestry-tmp-${counter}.md`;
		while (app.vault.getAbstractFileByPath(tempPath)) {
			counter += 1;
			tempPath = `${folder}/.tapestry-tmp-${counter}.md`;
		}
		counter += 1;
		await app.fileManager.renameFile(move.file, tempPath);
		tempByOldPath.set(move.oldPath, tempPath);
	}
	for (const move of renames) {
		const tempPath = tempByOldPath.get(move.oldPath);
		const tempFile = tempPath ? app.vault.getFileByPath(tempPath) : null;
		if (!tempFile) {
			throw new Error(`Temporary rename missing for ${move.oldBasename}.`);
		}
		await app.fileManager.renameFile(tempFile, move.newPath);
	}

	const fresh = await app.vault.read(plan.outlineFile);
	const rebuilt = rebuildOutline(fresh, plan.placements, plan.originalActByNumber);
	if (rebuilt === null) {
		throw new Error(
			'Outline rebuild failed during repair. Files were renamed. Run Check book before writing more.',
		);
	}
	if (rebuilt !== fresh) {
		await app.vault.modify(plan.outlineFile, rebuilt);
	}

	for (const fix of plan.frontmatterFixes) {
		const file = app.vault.getFileByPath(fix.newPath) ?? fix.file;
		await app.fileManager.processFrontMatter(file, (fm) => {
			const record = fm as Record<string, unknown>;
			record['story-act'] = fix.act;
		});
	}

	for (const fix of plan.h1Fixes) {
		const file = app.vault.getFileByPath(fix.newPath) ?? fix.file;
		const body = await app.vault.read(file);
		const lines = body.split('\n');
		const h1Index = lines.findIndex((line) => /^#\s+\S/.test(line));
		if (h1Index < 0) continue;
		const h1 = lines[h1Index] ?? '';
		if (/^#\s+\d+\.\d+(\s+|$)/.test(h1)) {
			lines[h1Index] = h1.replace(/^#\s+\d+\.\d+/, `# ${fix.number}`);
		} else {
			// No prefix yet: insert it after `# `, keeping the title.
			lines[h1Index] = h1.replace(/^#\s+/, `# ${fix.number} `);
		}
		const next = lines.join('\n');
		if (next !== body) {
			await app.vault.modify(file, next);
		}
	}
}

