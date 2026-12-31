import { keymap as cmKeymap } from '@codemirror/view';
import { EditorSelection, Prec } from '@codemirror/state';
import { isChapterFile, type Frontmatter } from './book';
import type { App, TFile } from 'obsidian';

/**
 * Chapter-only editor behaviour for Live Preview.
 *
 * 1. Double Return: pressing Enter inserts a paragraph break
 *    (newline + blank line + newline) instead of a soft wrap, unless
 *    the caret is inside a list item, where the list's own Enter
 *    handling must win. Scoped to chapter files only.
 * 2. The chapter POV side line is CSS-driven from the active
 *    chapter's `story-pov` (see `syncPovLine`); this module owns
 *    the Return behaviour only.
 */

/** True when the caret line is a Markdown list item. */
function inListItem(line: string): boolean {
	return /^\s*(?:[-*+]|\d+[.)])\s+/.test(line);
}

/**
 * The editor extension registered in `onload`.
 * Gating on the active file happens per keystroke: the extension
 * checks the workspace's active file through the plugin reference.
 */
export function chapterEditorExtension(plugin: {
	app: App;
	couldNotLoad?: never;
}): import('@codemirror/state').Extension {
	// Prec.highest: Obsidian's own Enter keymap (insertNewlineContinueMarkup)
	// otherwise runs first and our handler never sees the key. Returning
	// false from inside a list/selection lets the next binding handle it.
	return Prec.highest(cmKeymap.of([
		{
			key: 'Enter',
			run: (view) => {
				const active: TFile | null = plugin.app.workspace.getActiveFile();
				if (!active || !isChapterFile(plugin.app, active)) {
					return false;
				}
				const state = view.state;
				const range = state.selection.main;
				if (!range.empty) {
					return false;
				}
				const line = state.doc.lineAt(range.head);
				if (inListItem(line.text)) {
					return false;
				}
				// If the next line is already blank, a plain Enter
				// would create a triple break. A single Enter lands
				// the caret on the existing blank-line boundary.
				const atEnd = range.head === line.to;
				const nextIsBlank =
					line.number < state.doc.lines &&
					state.doc.line(line.number + 1).text.trim() === '';
				if (atEnd && nextIsBlank) {
					// Move to the start of the next (blank) line.
					view.dispatch({
						selection: EditorSelection.cursor(line.to + 1),
						scrollIntoView: true,
					});
					return true;
				}
				view.dispatch({
					changes: { from: range.head, to: range.head, insert: '\n\n' },
					// +2 lands past BOTH newlines, at the start of the new
					// paragraph line. (+1 would leave the caret on the
					// blank line, so typed text fills it and eats the break.)
					selection: EditorSelection.cursor(range.head + 2),
					scrollIntoView: true,
				});
				return true;
			},
		},
	]));
}

/** Re-exported for callers that read chapter frontmatter shapes. */
export type { Frontmatter };
