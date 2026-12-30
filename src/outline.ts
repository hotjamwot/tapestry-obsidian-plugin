/**
 * Reading and writing one chapter section in the Chapter Outline file.
 *
 * A section starts at the heading whose text equals the chapter `number`,
 * at any heading level. An optional `[[…]]` title line follows the heading.
 * The body runs from after that line to the next heading of the same or a
 * higher level. Only the body is ever rewritten. The heading and the title
 * line travel untouched.
 */

export interface OutlineSection {
	/** Index of the heading line in the split file. */
	headingIndex: number;
	/** Heading level, 1 to 6. */
	level: number;
	/** Index of the first body line, after the heading and any title line. */
	bodyStart: number;
	/** Index of the first line after the body. The next heading, or end of file. */
	bodyEnd: number;
	/** The body lines, excluding a trailing blank separator. */
	bodyLines: string[];
}

const HEADING_PATTERN = /^(#{1,6})\s+(.*?)\s*$/;
const TITLE_LINE_PATTERN = /^\s*!?\[\[.*\]\]\s*$/;

function headingAt(line: string): { level: number; text: string } | null {
	const match = HEADING_PATTERN.exec(line);
	if (!match) {
		return null;
	}
	return { level: (match[1] ?? '').length, text: match[2] ?? '' };
}

function findInLines(lines: string[], number: string): OutlineSection | null {
	let inFence = false;
	for (let i = 0; i < lines.length; i++) {
		const line = lines[i] ?? '';
		if (line.trimStart().startsWith('```')) {
			inFence = !inFence;
			continue;
		}
		if (inFence) {
			continue;
		}
		const heading = headingAt(line);
		if (!heading || heading.text !== number) {
			continue;
		}
		let bodyStart = i + 1;
		if (
			bodyStart < lines.length &&
			TITLE_LINE_PATTERN.test(lines[bodyStart] ?? '')
		) {
			bodyStart += 1;
		}
		let bodyEnd = lines.length;
		let scanInFence = false;
		for (let j = i + 1; j < lines.length; j++) {
			const scanLine = lines[j] ?? '';
			if (scanLine.trimStart().startsWith('```')) {
				scanInFence = !scanInFence;
				continue;
			}
			if (scanInFence) {
				continue;
			}
			const next = headingAt(scanLine);
			if (next && next.level <= heading.level) {
				bodyEnd = j;
				break;
			}
		}
		const bodyLines = lines.slice(bodyStart, bodyEnd);
		while (
			bodyLines.length > 0 &&
			(bodyLines[bodyLines.length - 1] ?? '').trim() === ''
		) {
			bodyLines.pop();
		}
		return { headingIndex: i, level: heading.level, bodyStart, bodyEnd, bodyLines };
	}
	return null;
}

/**
 * Part labels from the Outline: act number to full heading text.
 * Matches headings such as `Part 1 — ...` at any level.
 */
export function parsePartLabels(content: string): Record<number, string> {
	const labels: Record<number, string> = {};
	let inFence = false;
	for (const line of content.split('\n')) {
		if (line.trimStart().startsWith('```')) {
			inFence = !inFence;
			continue;
		}
		if (inFence) {
			continue;
		}
		const heading = headingAt(line);
		if (!heading) {
			continue;
		}
		const match = /^Part\s+(\d+)\b/i.exec(heading.text);
		if (match) {
			labels[Number(match[1])] = heading.text;
		}
	}
	return labels;
}

/** Finds the section for a chapter number in the Outline text, or null. */
export function findOutlineSection(
	content: string,
	number: string,
): OutlineSection | null {
	return findInLines(content.split('\n'), number);
}

/** The section body as display text, with no trailing blank lines. */
export function outlineBodyText(section: OutlineSection): string {
	return section.bodyLines.join('\n');
}

/**
 * Returns the Outline text with one section body replaced.
 * Returns null when the section is missing. Never creates a heading.
 * Keeps one blank separator line before the next heading, as the file does.
 */
export function replaceOutlineSectionBody(
	content: string,
	number: string,
	newBody: string,
): string | null {
	const lines = content.split('\n');
	const section = findInLines(lines, number);
	if (!section) {
		return null;
	}
	const normalized = newBody.replace(/\s+$/, '');
	const bodyLines = normalized ? normalized.split('\n') : [];
	const separator = section.bodyEnd < lines.length ? [''] : [];
	return [
		...lines.slice(0, section.bodyStart),
		...bodyLines,
		...separator,
		...lines.slice(section.bodyEnd),
	].join('\n');
}

/** One chapter section block in the Outline, heading line included. */
export interface OutlineSectionItem {
	kind: 'section';
	/** Heading text. The chapter number. */
	number: string;
	/** Heading level, 1 to 6. */
	level: number;
	/** Block lines, heading first, trailing blank separator included. */
	lines: string[];
}

/** Lines that are not part of any chapter section: preamble, Part headings, trailing notes. */
export interface OutlineRawItem {
	kind: 'raw';
	lines: string[];
}

export type OutlineItem = OutlineSectionItem | OutlineRawItem;

const CHAPTER_NUMBER_PATTERN = /^\d+\.\d+$/;

/** Splits Outline text into section blocks and the raw lines between them. */
export function parseOutlineItems(content: string): OutlineItem[] {
	const lines = content.split('\n');
	const items: OutlineItem[] = [];
	let i = 0;
	const chapterHeadingAt = (
		line: string,
	): { level: number; text: string } | null => {
		const heading = headingAt(line);
		return heading && CHAPTER_NUMBER_PATTERN.test(heading.text)
			? heading
			: null;
	};
	while (i < lines.length) {
		const heading = chapterHeadingAt(lines[i] ?? '');
		if (heading) {
			let end = lines.length;
			let inFence = false;
			for (let j = i + 1; j < lines.length; j++) {
				const scanLine = lines[j] ?? '';
				if (scanLine.trimStart().startsWith('```')) {
					inFence = !inFence;
					continue;
				}
				if (inFence) {
					continue;
				}
				const next = headingAt(scanLine);
				if (
					next &&
					(next.level <= heading.level ||
						CHAPTER_NUMBER_PATTERN.test(next.text))
				) {
					end = j;
					break;
				}
			}
			items.push({
				kind: 'section',
				number: heading.text,
				level: heading.level,
				lines: lines.slice(i, end),
			});
			i = end;
			continue;
		}
		const start = i;
		while (i < lines.length && !chapterHeadingAt(lines[i] ?? '')) {
			i += 1;
		}
		items.push({ kind: 'raw', lines: lines.slice(start, i) });
	}
	return items;
}

/** Where one section block lands in a rebuilt Outline. */
export interface SectionPlacement {
	/** Current heading number. Null for a newly created section. */
	oldNumber: string | null;
	/** Heading number the block carries after the rebuild. */
	newNumber: string;
	/** Act the block belongs to after the rebuild. */
	act: number;
	/** Block lines for a newly created section. Required when `oldNumber` is null. */
	newBlockLines?: string[];
}

/**
 * Rebuilds the Outline with section blocks in placement order.
 *
 * Raw segments stay anchored by act. A raw segment before an act's first
 * original section (a Part heading and its intro) precedes that act's
 * blocks. A raw segment between two sections of one act follows the first
 * of them. Preamble and trailing raw segments keep their ends.
 * Every section in the file must appear in `placements`, or null returns.
 * Nothing is dropped silently.
 */
export function rebuildOutline(
	content: string,
	placements: SectionPlacement[],
	originalActByNumber: Map<string, number>,
): string | null {
	const items = parseOutlineItems(content);
	const sectionItems = items.filter(
		(item): item is OutlineSectionItem => item.kind === 'section',
	);
	const placementByOld = new Map<string, SectionPlacement>();
	for (const placement of placements) {
		if (placement.oldNumber !== null) {
			placementByOld.set(placement.oldNumber, placement);
		}
	}
	for (const section of sectionItems) {
		if (!placementByOld.has(section.number)) {
			return null;
		}
	}
	for (const placement of placements) {
		if (
			placement.oldNumber !== null &&
			!sectionItems.some((section) => section.number === placement.oldNumber)
		) {
			return null;
		}
		if (
			placement.oldNumber === null &&
			(placement.newBlockLines === undefined ||
				placement.newBlockLines.length === 0)
		) {
			return null;
		}
	}

	const actOf = (number: string): number => {
		const known = originalActByNumber.get(number);
		if (known !== undefined) {
			return known;
		}
		return Number.parseInt(number.split('.')[0] ?? '0', 10);
	};
	const firstSectionOfAct = new Map<number, string>();
	for (const section of sectionItems) {
		const act = actOf(section.number);
		if (!firstSectionOfAct.has(act)) {
			firstSectionOfAct.set(act, section.number);
		}
	}

	const preambleLines: string[] = [];
	const trailingLines: string[] = [];
	const preActRaws = new Map<number, string[]>();
	const postSectionRaws = new Map<string, string[]>();
	let seenSection = false;
	for (let index = 0; index < items.length; index++) {
		const item = items[index];
		if (!item || item.kind !== 'raw') {
			if (item?.kind === 'section') {
				seenSection = true;
			}
			continue;
		}
		if (!seenSection) {
			preambleLines.push(...item.lines);
			continue;
		}
		let following: OutlineSectionItem | null = null;
		let preceding: OutlineSectionItem | null = null;
		for (let j = index - 1; j >= 0; j--) {
			const candidate = items[j];
			if (candidate?.kind === 'section') {
				preceding = candidate;
				break;
			}
		}
		for (let j = index + 1; j < items.length; j++) {
			const candidate = items[j];
			if (candidate?.kind === 'section') {
				following = candidate;
				break;
			}
		}
		if (!following) {
			trailingLines.push(...item.lines);
			continue;
		}
		const act = actOf(following.number);
		if (firstSectionOfAct.get(act) === following.number) {
			const existing = preActRaws.get(act) ?? [];
			existing.push(...item.lines);
			preActRaws.set(act, existing);
		} else if (preceding) {
			const existing = postSectionRaws.get(preceding.number) ?? [];
			existing.push(...item.lines);
			postSectionRaws.set(preceding.number, existing);
		} else {
			trailingLines.push(...item.lines);
		}
	}

	const blockFor = (placement: SectionPlacement): string[] | null => {
		if (placement.oldNumber === null) {
			return placement.newBlockLines ?? null;
		}
		const section = sectionItems.find(
			(candidate) => candidate.number === placement.oldNumber,
		);
		if (!section) {
			return null;
		}
		const block = [...section.lines];
		block[0] = `${'#'.repeat(section.level)} ${placement.newNumber}`;
		return block;
	};

	const out: string[] = [...preambleLines];
	const acts = [...new Set(placements.map((placement) => placement.act))].sort(
		(a, b) => a - b,
	);
	for (const act of acts) {
		out.push(...(preActRaws.get(act) ?? []));
		for (const placement of placements.filter(
			(candidate) => candidate.act === act,
		)) {
			const block = blockFor(placement);
			if (!block) {
				return null;
			}
			out.push(...block);
			if (placement.oldNumber !== null) {
				out.push(...(postSectionRaws.get(placement.oldNumber) ?? []));
			}
		}
	}
	out.push(...trailingLines);
	return out.join('\n');
}

/** Returns the Outline text with one section block removed, or null when absent. */
export function removeOutlineSection(
	content: string,
	number: string,
): string | null {
	const items = parseOutlineItems(content);
	if (
		!items.some(
			(item) => item.kind === 'section' && item.number === number,
		)
	) {
		return null;
	}
	return items
		.filter((item) => !(item.kind === 'section' && item.number === number))
		.flatMap((item) => item.lines)
		.join('\n');
}

/** The section block lines for a chapter number, heading first, or null. */
export function outlineSectionBlock(
	content: string,
	number: string,
): string[] | null {
	const items = parseOutlineItems(content);
	const section = items.find(
		(item): item is OutlineSectionItem =>
			item.kind === 'section' && item.number === number,
	);
	return section ? [...section.lines] : null;
}

/** The most common section heading level in the file. Defaults to 2. */
export function modeSectionLevel(content: string): number {
	const counts = new Map<number, number>();
	for (const item of parseOutlineItems(content)) {
		if (item.kind === 'section') {
			counts.set(item.level, (counts.get(item.level) ?? 0) + 1);
		}
	}
	let best = 2;
	let bestCount = 0;
	for (const [level, count] of counts) {
		if (count > bestCount) {
			best = level;
			bestCount = count;
		}
	}
	return best;
}
