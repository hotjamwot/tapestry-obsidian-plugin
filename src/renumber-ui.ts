import { App, Modal } from 'obsidian';
import type {
	CheckReport,
	CitationHit,
	CutPlan,
	RepairPlan,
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

/** Check book dialog. Reports drift; offers repair when a plan exists. */
export class CheckBookModal extends Modal {
	report: CheckReport;
	plan: RepairPlan | null;
	onRepair: (() => void) | null;

	constructor(
		app: App,
		report: CheckReport,
		plan: RepairPlan | null,
		onRepair: (() => void) | null,
	) {
		super(app);
		this.report = report;
		this.plan = plan;
		this.onRepair = onRepair;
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
				text: `${this.report.drifts.length} drift(s) across ${this.report.checked} chapter(s).`,
			});
			if (this.plan) {
				const plan = this.plan;
				const parts: string[] = [];
				if (plan.moves.length > 0) parts.push(`${plan.moves.length} rename(s) to match number`);
				if (plan.frontmatterFixes.length > 0) parts.push(`${plan.frontmatterFixes.length} story-act fix(es)`);
				if (plan.h1Fixes.length > 0) parts.push(`${plan.h1Fixes.length} H1 prefix fix(es)`);
				if (plan.newSectionNumbers.length > 0) parts.push(`${plan.newSectionNumbers.length} new Outline section(s)`);
				if (plan.orderChanges) parts.push('Outline section order');
				contentEl.createEl('p', {
					text: `Repair follows number. Numbers never change, so citations stay valid. ${parts.join('; ') || 'No changes planned'}.`,
				});
				if (plan.unrepairable.length > 0) {
					contentEl.createEl('p', {
						text: `${plan.unrepairable.length} drift(s) need a hand decision and will remain after repair.`,
					});
				}
			}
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
		if (this.plan && this.onRepair && this.report.drifts.length > 0) {
			btnRow
				.createEl('button', { cls: 'mod-cta', text: 'Repair book' })
				.addEventListener('click', () => {
					this.close();
					this.onRepair?.();
				});
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
