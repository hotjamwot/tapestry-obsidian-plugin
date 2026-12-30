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
