import { App, Modal } from 'obsidian';
import type {
	CheckReport,
	CitationHit,
	CutPlan,
	ReorderPlan,
} from './renumber';

/**
 * Confirm dialog for a reorder plan. Lists every file old name to new name.
 * Nothing executes before the user confirms here.
 */
export class ReorderConfirmModal extends Modal {
	plan: ReorderPlan;
	onConfirm: () => void;

	constructor(app: App, plan: ReorderPlan, onConfirm: () => void) {
		super(app);
		this.plan = plan;
		this.onConfirm = onConfirm;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: 'Confirm reorder' });
		contentEl.createEl('p', {
			text: `${this.plan.book.name}: ${this.plan.moves.length} file(s) change. Filenames, numbers, acts, Outline headings, H1 prefixes and transclusion anchors move together. Stale citations are reported afterward, never rewritten.`,
		});
		const listEl = contentEl.createDiv({ cls: 'tapestry-modal-list' });
		for (const move of this.plan.moves) {
			const detail =
				move.oldNumber !== move.newNumber || move.oldAct !== move.newAct
					? ` (${move.oldNumber ?? 'no number'} → ${move.newNumber})`
					: '';
			listEl.createDiv({
				cls: 'tapestry-modal-line',
				text: `${move.oldPath} → ${move.newPath}${detail}`,
			});
		}
		for (const number of this.plan.newSectionNumbers) {
			listEl.createDiv({
				cls: 'tapestry-modal-line',
				text: `New Outline section: ${number}`,
			});
		}
		const btnRow = contentEl.createDiv({ cls: 'tapestry-modal-buttons' });
		btnRow.createEl('button', { text: 'Cancel' }).addEventListener(
			'click',
			() => {
				this.close();
			},
		);
		btnRow
			.createEl('button', { cls: 'mod-cta', text: 'Confirm reorder' })
			.addEventListener('click', () => {
				this.close();
				this.onConfirm();
			});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/** Confirm dialog for a cut-scene move. */
export class CutConfirmModal extends Modal {
	plan: CutPlan;
	onConfirm: () => void;

	constructor(app: App, plan: CutPlan, onConfirm: () => void) {
		super(app);
		this.plan = plan;
		this.onConfirm = onConfirm;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: 'Confirm cut scene' });
		contentEl.createEl('p', {
			text: `${this.plan.file.basename}.md moves to Revision/Cut-Scenes/. Its Outline section travels into the cut file verbatim, then leaves the Outline. Other chapters keep their numbers.`,
		});
		if (!this.plan.sectionBlock) {
			contentEl.createEl('p', {
				text: 'No Outline section exists for this chapter. Nothing travels but the file.',
			});
		}
		const btnRow = contentEl.createDiv({ cls: 'tapestry-modal-buttons' });
		btnRow.createEl('button', { text: 'Cancel' }).addEventListener(
			'click',
			() => {
				this.close();
			},
		);
		btnRow
			.createEl('button', { cls: 'mod-cta', text: 'Confirm cut' })
			.addEventListener('click', () => {
				this.close();
				this.onConfirm();
			});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/** Report dialog: stale citations and any remaining drift. Report only. */
export class ReportModal extends Modal {
	title: string;
	entries: CitationHit[];
	total: number;
	extraLines: string[];

	constructor(
		app: App,
		title: string,
		entries: CitationHit[],
		total: number,
		extraLines: string[],
	) {
		super(app);
		this.title = title;
		this.entries = entries;
		this.total = total;
		this.extraLines = extraLines;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: this.title });
		if (this.total === 0) {
			contentEl.createEl('p', { text: 'No stale citations found.' });
		} else {
			contentEl.createEl('p', {
				text: `${this.total} stale citation(s) for old numbers. These files were not rewritten. Update them by hand.`,
			});
			const listEl = contentEl.createDiv({ cls: 'tapestry-modal-list' });
			for (const entry of this.entries) {
				const lineEl = listEl.createDiv({ cls: 'tapestry-modal-line' });
				lineEl.createDiv({
					cls: 'tapestry-report-path',
					text: `${entry.path}:${entry.line}`,
				});
				lineEl.createDiv({ cls: 'tapestry-report-text', text: entry.text });
			}
			if (this.total > this.entries.length) {
				contentEl.createEl('p', {
					text: `Showing the first ${this.entries.length} of ${this.total}. The rest are in the same files later down.`,
				});
			}
		}
		for (const line of this.extraLines) {
			contentEl.createEl('p', { cls: 'tapestry-report-text', text: line });
		}
		const btnRow = contentEl.createDiv({ cls: 'tapestry-modal-buttons' });
		btnRow.createEl('button', { text: 'Close' }).addEventListener(
			'click',
			() => {
				this.close();
			},
		);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/** Check book dialog. Read-only report. Repair arrives in a later increment. */
export class CheckBookModal extends Modal {
	report: CheckReport;

	constructor(app: App, report: CheckReport) {
		super(app);
		this.report = report;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.createEl('h2', { text: `Check book: ${this.report.bookName}` });
		if (this.report.drifts.length === 0) {
			contentEl.createEl('p', {
				text: `No drift. ${this.report.checked} chapter(s) agree across filename, number, H1 and Outline.`,
			});
		} else {
			contentEl.createEl('p', {
				text: `${this.report.drifts.length} drift(s) across ${this.report.checked} chapter(s). Nothing was repaired.`,
			});
			const listEl = contentEl.createDiv({ cls: 'tapestry-modal-list' });
			for (const drift of this.report.drifts) {
				listEl.createDiv({
					cls: 'tapestry-modal-line',
					text: `${drift.path} [${drift.kind}] ${drift.detail}`,
				});
			}
		}
		const btnRow = contentEl.createDiv({ cls: 'tapestry-modal-buttons' });
		btnRow.createEl('button', { text: 'Close' }).addEventListener(
			'click',
			() => {
				this.close();
			},
		);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
