# Tapestry

A personal Obsidian plugin for writing novels. It replaces Scrivener for novel work only.

Spec: `Nexus/copilot/projects/Tapestry/Tapestry - Plugin Spec.md` (Draft 0.5). This repo is the source. The vault copy is a build output.

## Status

- Increment 0: done. The plugin loads. The settings tab holds the POV hex map.
- Increment 1: done. The floating panel edits a chapter's existing frontmatter keys.
- Increment 2: done. The panel edits the chapter's Outline synopsis section.
- Increment 3: done. The binder lists a book's chapters by act, read-only.
- Increment 4: done. Drag to place, reorder and cut, through the renumber path. Check book reports drift; repair lands later.
- Increments 3–6 follow the spec order. Each one lands working before the next starts.

## Requirements

- Node.js 18 or newer. Check with `node --version`.
- Obsidian 1.10.0 or newer, desktop only.

## Build and install

Run these in this repo folder.

```sh
npm i
npm run build
```

`npm run build` bundles `src/` to `main.js` and copies `main.js`, `manifest.json` and `styles.css` into `Nexus/.obsidian/plugins/tapestry/`.

That build output is the install. There is no separate installer.

To point the build at another vault, set `TAPESTRY_PLUGIN_DIR` to that vault's `tapestry` plugin folder. Example:

```sh
TAPESTRY_PLUGIN_DIR="/path/to/Vault/.obsidian/plugins/tapestry" npm run build
```

## Enable and test (Increment 0)

1. Open Obsidian on the Nexus vault.
2. Turn off Safe mode if it is on. Go to **Settings → Community plugins**.
3. Enable **Tapestry** in the installed plugins list.
4. Go to **Settings → Tapestry**. Change a POV colour. Add a POV. Remove it again.
5. Quit and reopen Obsidian. The colours must persist.
6. Confirm no note changed. Check `git status` in Nexus. Only `.obsidian/plugins/tapestry/` may be new.

Settings persist to `Nexus/.obsidian/plugins/tapestry/data.json`. That file holds presentation only. Commit it in the Nexus vault repo.

## Use the panel

1. Open a chapter file.
2. Run **Tapestry: Toggle panel** from the command palette. The panel opens in the right sidebar, beside the editor.
3. Edit any field. The panel writes on pause and on blur, through `processFrontMatter`, one key at a time.
4. `number`, `story-act` and `updated` show read-only. They change only by a binder drag, or not at all.
5. Use the `‹` and `›` buttons to move between chapters in story order.
6. The properties block hides while the panel shows on a chapter. Close the panel (or open a non-chapter) to restore it.
7. The panel shows an empty state on any non-chapter file.
8. The Synopsis box at the top edits this chapter's section body in `<Book> - Chapter Outline.md`. It never touches the heading or the `[[…]]` title line. A missing section shows a note instead.
9. Bookkeeping keys (`type`, `universe`, `related`, `aliases`, `area`, `created`, `updated`) fold under **Bookkeeping** at the bottom. Expand that section to edit them. `number` and `story-act` show in the nav row.

Lists edit one item per line. Dates use a date picker. `status` and `story-pov` offer suggestions. The panel adds no new key.

## Use the binder

1. Run **Tapestry: Open binder** from the command palette, or the **Binder** button in the panel header.
2. The binder opens in the left sidebar. Pick a book at the top. It defaults to the active chapter's book.
3. Chapters group by act. A group label comes from the Outline's `Part N` heading when the book has one.
4. Click a group header to fold or unfold it. Fold state saves to `data.json`.
5. Row tint shows the POV colour from Tapestry settings. The badge shows `status`.
6. Click a row to open that chapter. The active chapter stays highlighted.
7. Chapter files outside `Chapters/` list under **New** at the bottom. Create one with the chapter template. It appears there.

Drag a row onto another row or a group header to reorder or place it. Drag a row onto the **Cut scenes** zone to cut it. Every drag builds a full plan first. A confirm dialog lists every old name to new name. Nothing moves before you confirm.

One move rewrites the filename, `number` and `story-act`, the Outline heading and section position, the transclusion anchor and the H1 prefix. Renames go through temporary names first. A newly placed chapter gets its number, act and a new Outline section in the same confirm.

A cut moves the file to `Revision/Cut-Scenes/`. Its Outline section is appended to the cut file verbatim, then leaves the Outline. Other chapters keep their numbers.

After a move, Tapestry scans the vault for the old numbers as plain text and reports every hit. It never rewrites them. Numbers repeat across books, so expect hits from other books' same-number chapters. Triage by eye.

Run **Tapestry: Check book** on a chapter to compare filename, `number`, H1 and Outline against each other. It reports drift. It repairs nothing yet.

## Develop

```sh
npm run dev
```

`npm run dev` installs `manifest.json` and `styles.css`, then watches `src/` and rebundles `main.js` into the vault plugin folder on every save.

Reload the code after a rebuild. Toggle Tapestry off and on in **Settings → Community plugins**. Or restart Obsidian. A Hot Reload plugin can automate this later. Do not add one yet.

## Lint

```sh
npm run lint
```

## Troubleshooting

- **Tapestry is not in the plugin list.** Confirm `main.js`, `manifest.json` and `styles.css` sit directly inside `.obsidian/plugins/tapestry/`. Confirm the folder name matches the manifest `id`. Reload Obsidian.
- **The plugin errors on enable.** Open the developer console with `Cmd+Option+I`. Read the first Tapestry error. Fix the source here. Rebuild. Never edit the built `main.js` in the vault.
- **Settings do not persist.** Confirm `data.json` appears in `.obsidian/plugins/tapestry/` after a change. Confirm Community plugins are enabled for the vault.
- **A rebuild does not show.** Toggle the plugin off and on again. A running plugin keeps the old code in memory.

## Layout

| Path | Job |
| --- | --- |
| `src/main.ts` | Plugin lifecycle only. |
| `src/settings.ts` | Settings shape, defaults and settings tab. |
| `src/panel.ts` | The floating metadata panel. |
| `src/book.ts` | Book, hero, POV and chapter-order lookups from `metadataCache`. |
| `src/outline.ts` | Finds and rewrites one Outline section body. Pure text in, pure text out. |
| `src/binder.ts` | The binder sidebar view: books, act groups, chapters, New staging list, drag and drop. |
| `src/renumber.ts` | The renumber path: reorder and cut plans, execution, citation scan, Check book. |
| `src/renumber-ui.ts` | Confirm, cut and report dialogs for the renumber path. |
| `scripts/install-plugin.mjs` | Copies the manifest and styles into the vault plugin folder. |
| `scripts/plugin-dir.mjs` | Resolves the vault plugin folder. Honours `TAPESTRY_PLUGIN_DIR`. |
| `esbuild.config.mjs` | Bundles `src/main.ts` to the vault plugin folder. |

## Rules that matter

- Write frontmatter only through `processFrontMatter`.
- The panel adds no frontmatter key, except `story-date`, which always shows and is created on first entry. It edits existing keys only otherwise.
- The plugin never writes `updated` unasked. Stamp it by hand in Bookkeeping when you mean it.
- `data.json` holds presentation only. It never holds order, status or canon.

The full guardrail table is spec section 7. Trust it over this summary.
