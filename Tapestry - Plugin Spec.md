# Tapestry — Plugin Spec

*Draft 0.5, 2026-12-30. Working document for a bespoke Obsidian plugin. Not canon. Built by opencode, one view at a time.*

**Status (2026-12-31, end of session):** increments 0–5 built and live in the Nexus vault; increment 6 ruled out. Handover state: panel and binder restyled (right-sidebar panel, icon header buttons, POV/date top row above the synopsis, plot/emo pinned beneath it); chapter editor themed (Palatino, wide column, darker surface, POV side line, double Return, no line numbers); transclusions stripped from 202 chapters (H1s kept); story map rebuilt to the wrapped, act-grouped flow layout with act pills, POV tint+strip, opacity status, conditional title repeats, and no navigation flicker; Open story map buttons in panel, binder, and palette; Check book repair built; citation scan two-tier. **Uncommitted at handover:** the wide-column circular-variable fix (see §9 Q10), map act-grouping/conditional titles/ghost-box removal, and binder `em`-based sizes. Commit and push `c0b596a` onwards when back. Parked: story calendar (§11), milestone markers (§8.3), filename-prefix removal (rejected, §9 Q11), finesse pass (§9 Q8).

## 1. What it is

The Tapestry plugin removes Scrivener from the novel workflow. The vault holds the book; the plugin supplies the binder, the writing panel and the book map.

- **Scope:** novels only. Screen projects stay in Scrivener.
- **Audience:** Hayden. One vault, one user. Not community-shaped.
- **Platform:** desktop only. `isDesktopOnly: true`.
- **Name:** Tapestry. Plugin id `tapestry`.

## 2. Hard scope

| Does | Does not |
| --- | --- |
| Floating metadata panel | Corkboard |
| Synopsis editor (the Outline section) | Compile or export |
| Binder sidebar | Snapshots |
| Binder ordering: drag to place, renumber | Word targets |
| Book map (last) | Collections |
| POV colour coding | DOCX for Vellum (separate job, later) |

Full screen, sidebars and focus are native Obsidian. The plugin adds no chrome of its own outside the panel and the two views.

## 3. Build facts

| Item | Value |
| --- | --- |
| Source | `Documents/42 Code/42.60 Tapestry Obsidian Plugin/` (own git repo, outside the vault) |
| Load path | `.obsidian/plugins/tapestry/` — `main.js`, `manifest.json`, `styles.css` |
| Language | TypeScript, esbuild, `obsidian` API |
| Settings file | `.obsidian/plugins/tapestry/data.json` |
| Test book | Portugal Fires, 57 chapters, two POVs |
| Second book | Silver and Gold, 89 chapters, single POV |

The 42.60 repo is the source. `npm run build` writes the bundle into `.obsidian/plugins/tapestry/` and copies `manifest.json` and `styles.css` there. The vault plugin folder is tracked in the Nexus git repo, as `bases-wrap-text` is. `data.json` holds no secrets, so it is committed too. Ruled 2026-12-30: the source left the vault. See [[Tapestry - Decisions]].

## 4. What the plugin reads

| Key | Use |
| --- | --- |
| `type` | Find chapter files. Accept a string or a list. |
| `number` | Sort order. Key to the Outline section. Empty until placed. |
| `story-act` | Binder part grouping. Empty until placed. |
| `story-pov` | Row colour, from the hex map in settings. |
| `status` | Row badge. Free text. |
| `story-date`, `story-plot`, `story-emo` | Panel fields. |
| `logline` | Hero only, the book's pitch. Not a chapter field. |
| `related` | Points at the hero. Finds the book. |
| `plot-a`, `plot-b`, `plot-c` | On the hero: the thread's name. On a chapter: that chapter's entry. |

- **Book:** the hero is the file with `type: project` and `category: book` in the chapter's book folder. The book folder is the parent of the folder named `Chapters`.
- **Outline:** identified by the hero, not the folder. Primary: `<Hero> - Chapter Outline.md` in the book folder whose `related` names the hero. Its `type` is `story-draft` (the §R1 umbrella for outlines, beats and working copies), so the type alone never identifies it — name plus `related` do. Fallbacks: any `story-draft` in the book folder whose `related` names the hero, then the filename alone, then `<book folder name> - Chapter Outline.md`. The same hero-anchored rule extends to every satellite (` - Story Bible`, ` - Revision Notes`, ` - Read-Through Notes`): the hero basename is the key, folder prefixes such as `4 - ` are not. The transclusion block retires, so the plugin never parses the chapter body for it.
- **Outline heading level varies:** Portugal Fires uses `##` per chapter; Silver and Gold uses `###` under `## Part` headings. Match the heading whose text equals the number, at any level.
- **Part labels:** the group is `story-act`, ascending. The label is the Outline's `Part N` heading where the book has one, else `Part N`. No key is added for part names.
- **POV list:** collect the distinct `story-pov` values in the book. Use them as the datalist for the panel.
- **Plot labels:** read `plot-a` from the hero. When the chapter's panel shows a `plot-a` field, its label is the hero's value — "Romance between Dom and Carys", not `plot-a`. A missing hero value falls back to the key.

## 5. Settings — `data.json`

Presentation only. Nothing in it is canon.

```json
{
  "povColours": { "Carys": "#4f83cc", "Dom": "#c26b6b" },
  "defaultPovColour": "#8a8a8a",
  "chapterLineWidth": 45,
  "binderCollapsed": { "Portugal Fires": [3, 4] }
}
```

`chapterLineWidth` is the chapter writing column in rem (30–70, default 45), set from a slider in the Tapestry settings tab and applied live via `--tapestry-chapter-width` on the workspace container (§9 Q10).

The plugin never stores order, status, metadata or milestones in `data.json`.

## 6. Views

Build in the order given. Each one lands working before the next starts.

### V1 — Metadata panel (right sidebar)

The Scrivener inspector, as a right-sidebar view. No screen mode: the writer uses full screen and sidebar shortcuts natively. The panel lives beside the editor, never over it.

- A command (`Toggle panel`) opens it in the right sidebar or detaches it. Obsidian's sidebar controls also open and close it; its width is resizable natively.
- It shows the active chapter's fields, or an empty state on any other file.
- While it shows on a chapter, the properties block hides by a workspace class. Properties are edited only in the panel. Closing the view (or opening a non-chapter) restores the block.
- The editor stays in Live Preview as the author's own setting. The panel does not change the mode.
- **Metadata:** every frontmatter key of the open chapter, editable. Dates use a date input. `status` is a free-text input with the frozen list as suggestions. `story-pov` offers the book's POV values. Lists edit one item per line. `plot-a/b/c` show the hero's thread name as their label.
- **`number` and `story-act` are shown, not editable, in the panel.** They change only by a drag in the binder. A typed number would leave three homes out of step.
- **Synopsis:** a markdown textarea. It reads the Outline section for this chapter. It writes the section body back to the Outline file. It never reads or writes the section's `[[…]]` title line.
- **Navigation:** previous chapter, next chapter, the current `number` and title, icon buttons for the binder (`layers`) and the story map (`route`).
- **Panel layout (ruled 2026-12-31):** POV and date side by side in one top row above the synopsis; synopsis is the main event; `story-plot` and `story-emo` directly beneath it with taller fields. These four frontmatter fields are pinned in that order regardless of YAML key order; everything else follows in file order, bookkeeping folded.

**Rules.**

- Edit existing keys only. The panel adds no key, with one exception: `story-date` always shows on a chapter and entering a date creates it (§R1 makes it part of every chapter's contract).
- Write frontmatter only through `fileManager.processFrontMatter`.
- The panel never writes `updated` unasked. `updated` is the ingest's sync marker (§R11): auto-stamping it on edit could make a re-ingest skip a real Scrivener change. The author may stamp it by hand in Bookkeeping; the plugin never bumps it on its own.
- An unchanged synopsis writes nothing.

### V1b — Synopsis editor

Part of the panel. Listed apart because it is the only cross-file write.

- Find the heading in the Outline whose text equals the chapter's `number`, at any heading level.
- The body runs from the line after the `[[…]]` link line to the next heading of the same or a higher level.
- Reads and writes only that body.
- If the heading is missing, show a note in the panel. Never create the heading.
- Another open leaf on the Outline refreshes through the running app.

**Why the Outline file stays the home of the long synopsis.** The argument for a `story-synopsis` property is a Base view. The plugin supplies that view instead: it reads the sections and renders a table. Meanwhile the Outline file reads as a book in sequence, the prose stays out of YAML, and the frontmatter parse stays short. A property would add a second home for the same prose.

**The transclusion block has retired — done 2026-12-31.** `scripts/strip_chapter_headers.py` (dry-run by default, `--apply` to write, `--remove-h1` optional) removed the `![[…Outline#N.NN]]` line from 202 chapters (Portugal Fires + Seen in Silverbridge). Chapter bodies now open on the H1 and prose. **H1s are kept** (ruled 2026-12-31): the H1 is the export cut line (§R1/§R4), and Check book + repair maintain it. Hiding it visually was considered and deferred; the plugin ignores a missing transclusion and never requires one.

### V2 — Binder sidebar

The replacement for the file explorer while writing.

- One view, in the left sidebar. The header holds a book selector. The book defaults to the active chapter's book.
- **Placed chapters** are the files in `<book>/Chapters/`. Rows group by `story-act`, ascending. Each group folds; fold state saves to `data.json`.
- A group's label is the Outline's `Part N` heading, else `Part N`.
- Row: a colour tint from `story-pov`, the `number`, the title from the filename, and a small `status` badge.
- The active chapter is highlighted and scrolled into view. A click opens the chapter in the current leaf.
- **Unplaced chapters:** any file with `type: chapter` in the book folder, outside `Chapters/`, appears under a **New** group at the bottom. This is the staging list.
- The view reads `metadataCache`. It refreshes on modify, rename, delete and create.

**Editing.**

- **Drag to place or reorder.** A chapter dropped inside a group takes that act and a position. Its `number` and `story-act` are written by the renumber path (V2b). A chapter dragged from **New** into a group is placed the same way.
- **Drag out to remove.** A chapter dragged out of `Chapters/` to `Revision/Cut-Scenes/` leaves the binder. The binder moves the chapter file **and** its Outline section together. A hand move from the file explorer moves the file only; the section stays, and the plugin reports it.
- **Adding** needs no control. Create a file with the chapter template anywhere in the book folder. It appears under **New**.
- The binder never deletes a file.

**Rules.**

- Every write goes through the renumber path below. Nothing else renames or renumbers a chapter.
- With the binder live, `file-folder-highlighter` is retired from the vault.

### V2a — One owner per fact

Order lives in three places. The title lives in two.

| Fact | Copies | Owner |
| --- | --- | --- |
| Order | filename prefix, `number`, Outline heading | the plugin |
| Act | `story-act`, the group in the binder | the plugin (drag only) |
| Title | filename rest, H1 | the author, by renaming in Obsidian |
| Synopsis | the Outline section | the author, in the panel or the Outline |
| Other metadata | frontmatter | the author, in the panel |

- The plugin is the **only** writer of `number`, `story-act`, the filename prefix and the Outline heading.
- **`number` and `story-act` are the truth.** A command, **Check book**, compares the copies against them, reports every drift, and renumbers filenames and the Outline heading to match. It runs the renumber path.
- The Check book command runs on demand and after any renumber. It is read-only until the user clicks Repair book. Repair follows `number` and never changes it: filenames, H1 prefixes, `story-act`, Outline headings and section order are brought back in line through the renumber path (two-phase renames, Outline rebuild). Drifts needing a human decision — no number, `story-act` disagreeing with the number's act, missing H1 — stay reported as unrepairable. Built 2026-12-31.
- The H1 keeps its title; the plugin rewrites only the number prefix.

### V2b — Ordering: the renumber path

A chapter's order lives in four places. One move rewrites all four. This is the one operation in the plugin that can corrupt the book, so it is built as one plan, one confirm, one transaction.

**What a change touches, per moved chapter:**

1. **The filename.** `fileManager.renameFile` repairs every wikilink to it vault-wide.
2. **`number` and `story-act`.** Written through `processFrontMatter`.
3. **The Outline.** The heading text and the section's position. The `[[…]]` title line and the body travel untouched.
4. **The transclusion anchor**, while any remain: `![[Outline#N.NN]]` in the chapter body.
5. **The H1 number prefix.** `# 1.05 Justice on Fire` follows the filename.

**The operation:**

1. Build the full plan from current state. Refuse on a missing heading or a taken filename.
2. Show a confirm dialog: every file, old name → new name.
3. Rename all changed files through temporary names first, so a chain of moves cannot collide.
4. Write frontmatter, the Outline, the anchors and the H1s.
5. Scan the rest of the vault for the old numbers as plain text — the register, the bible, Decisions, read-through notes. **Report them, never rewrite them.**

**Placement.** A chapter dropped into a group with no `number` or `story-act` gets both, plus an Outline section, in the same confirm. A chapter dropped between two chapters takes the number of the one it precedes; the tail moves down by one.

**The failure it prevents:** `number` is a citation key. A reorder changes the chapter at 1.05 and every sentence in the vault that says "1.05" now names a different chapter. Nothing errors. The scan is the only warning.

### V3 — Book map

A custom Bases view. `registerBasesView()` is public API since Obsidian 1.10. Reads the chapter files, not the Outline.

**Design — locked 2026-12-31 (Increment 5 brief, agreed with Hayden):**

- **Wrapped strip (KOReader style, revised 2026-12-31).** Chapters flow in book order and wrap at the pane width, filling the current pane width and height (sidebars open or closed, re-measured on resize). Chapters are cut at row boundaries and continue on the next row — no row starts a fresh chapter by rule, and no chapter is clamped to fit; every row but the last runs full to the margin. Each chapter bar is labelled inside its first piece only (`<number> <title>` when it fits, number alone when narrow, nothing when tiny; full detail on hover). Revised 2026-12-31: act rows are replaced by an in-flow act pill before each act's first chapter (label centred, dark ground, Outline `Part N` heading else `Part N`); no boundary line; every chapter bar is one fixed height (36px); no extra spacing above pill rows; corners rounded (6px chapters, 8px bars, pill fully rounded). Revised again: chapters are grouped by act — each act is one faint rounded container holding its pill and rows; split chapters repeat their title on continuation pieces; the previous paint stays until new word counts load (no flicker on navigation). No Book curve, no percentage axis, no Gantt offsets, no separate act rows. Scale is chosen from the pane: words-per-row so the whole book fills the available height in a handful of rows.
- **Order.** Story order (`number` ascending). Acts use `story-act`, else the act part of `number` (`actOfChapter`).
- **Segment sizing.** Width is proportional to word count, scaled to the pane: words-per-row is chosen so the whole book fills the available height in a handful of rows; chapters flow and are cut at row boundaries (no justification pass needed — full rows are full by construction). Word count is computed by the view from the file text and cached in memory by mtime. No `words:` property. A chapter with no readable word count renders at a minimum visible width and is flagged on hover, never silently dropped. Strip width follows the pane and re-measures on resize.
- **POV colour use.** A ~25% tint of the POV hex as segment fill, with a solid 5px strip across the top inside each segment (`story-pov` hex, `defaultPovColour` fallback). Revised 2026-12-31: full-strength fills proved too intense at book scale; neutral bodies lost the chapters entirely. Tint plus strip is the middle. **Status is opacity only**: `outlined` 50%, `draft *` and `edit pass` 80%, `final` 100%. No borders. Unplaced chapters (no `number`) are excluded from the map; they belong to the binder's **New** list. Part segments are labelled only where the part begins.
- **Hover detail.** Hover shows number, title, POV, `status`, word count, and the chapter's share of the book. No click or hover writes anything.
- **Click opens the chapter** in the current leaf.
- **No milestones in v1.** `%%MILE <name>%%` markers (section 8.3) are still pending and are not read or drawn. The brief leaves no marker plumbing in v1; markers land with the §8.3 ruling.
- **Enable it** by adding a view of type `tapestry-map` to the book's `.base`. **Open it** from the panel's `Map` button, the binder header's `Story map` button, or the `Open story map` command: each opens the book's `.base` in a new tab and selects the `Story map` view. Bases exposes no public select-view API, so the internal controller is reached defensively (guarded; failure degrades to opening the `.base` plainly). The view reads placed chapters only, through `metadataCache` frontmatter plus cached file text for word counts.
- **Build order (ruled 2026-12-31):** 5a view-only first (shared scale, word-count widths, POV fills, status edge cue, hover detail) for visual approval on Portugal Fires, then Silver and Gold. 5b adds click-to-open and active-chapter highlight once the look is approved. **Home ruled:** a Bases view in the main pane, not a floating panel and not a sidebar — the map needs full editor width, and the `.base` query already scopes it to one book.

### V4 — Outline table — ruled out 2026-12-31

Not built. The binder navigates, the story map shows shape, and the panel edits one synopsis at a time; the `.base` tables already carry `story-plot`/`story-emo`/`status`. Outline body text in a table adds no job the plugin does not already do. Revisit only if a whole-book synopsis read-through becomes a regular need.

This replaces the call for a `story-synopsis` property.

## 7. Guardrails

| Rule | Failure it prevents |
| --- | --- |
| Only `processFrontMatter` writes YAML | `number: "1.01"` loses its quotes and parses as a float |
| No new key from the panel (except `story-date`, always shown) | the plugin grows a second vocabulary beside the templates |
| `updated` is never written by the plugin unasked | the date stops meaning "the author's last change", and an auto-stamp could make the ingest skip a real Scrivener change |
| Synopsis writes only the section body | the `[[…]]` title line and the heading anchor break silently |
| Missing heading reports, never creates | a second section for one chapter |
| One renumber path; two-phase renames | a collision mid-chain, or a half-moved chapter |
| Renumber reports stale citations, never edits them | the register names the wrong chapter, silently |
| The binder never deletes a file | a misdrag loses prose |
| `data.json` holds presentation only | a setting becomes a second home for canon |
| Binder reads `metadataCache` | 89 file reads on every keystroke |

## 8. Data changes — ruled and pending

Each item changes [[The Tapestry - Reference]] §R1 and [[6 - chapter frontmatter]].

### 8.1 Ruled 2026-12-30 — `story-turn` retires

One chapter does two jobs. It moves the plot, and it moves the feeling.

- **`story-plot`** — what happens and why it matters to the plot.
- **`story-emo`** — the emotional beat. Not always a change: sit in the feeling, react to the plot.
- **Migration (ruled 2026-12-30, hand edit later):** every chapter's `logline` value moves to `story-plot`; every `story-turn` value moves to `story-emo`; then `logline` and `story-turn` are removed from the chapter. All 307 chapters have both values filled. The result is working data, not finished data: `story-plot` will hold what happens and `story-emo` will hold the old turn labels until each is edited by hand.
- **Hero `logline` stays.** The book's pitch.
- **The sweep also touches:** template 6, §R1 (drop the `logline` and `story-turn` rows; add `story-plot` and `story-emo`), 7 book `.base` files (columns), the Guide's mentions, and `tools/scrivener_ingest.py` (emit the two new keys empty). One commit, backed up first.
- **Done 2026-12-30.** 348 chapters, 7 base files, template 6, §R1, the Guide, the ingest tool, three project `AGENTS.md` files. Hero `logline` kept.
- **Seed set:** the seven types were `story-turn`'s vocabulary. They ride into `story-emo` as legacy text and are retired from §R1 unless a use for them is found on the edit pass.

### 8.1b Ruled 2026-12-30 — `logline` retires at chapter level, `title` stays out

- **`logline` leaves the chapter** after its values are rerouted to `story-plot` (see 8.1). `story-plot` and `story-emo` carry the chapter. The synopsis is the Outline section. `logline` stays on the hero as the book's pitch.
- **`title` is rejected on chapters.** It would be a third home beside the filename and the H1 — the same ruling as 2026-10-22. `title` is also the newsletter domain's key (template 4, the EBW Newsletters view in `Projects.base`). A chapter title is a readout: the filename minus the number prefix.
- **Act titles** stay in the Outline's `## Part N — …` heading. No key.

### 8.2 Pending — plot threads with a hero-side key

Keys `plot-a`, `plot-b`, `plot-c` on every chapter. Empty means dormant. The **hero** names the thread: `plot-a: Romance between Dom and Carys` in Portugal Fires. The panel shows the hero's label, the Bases column shows the key.

Wait for the plugin. Add when a book needs it.

### 8.3 Pending — milestones inside the prose

Chapter-level facts go in a property. A position inside the prose needs an inline marker.

- Candidate syntax: `%%MILE <name>%%` on its own line. It sits beside the existing `%%RULED%%`, `%%NOTE%%`, `%%TODO%%` marks in §R1.
- It renders as nothing in reading view and stays in the file.
- It reads as a marker to any agent that loads the chapter raw. That is the same leak the comment block has.
- Which view reads it: the book map shows markers on the bar.

## 9. Open questions

1. **The 307 filled chapter `logline` values:** every chapter in the vault has one. Delete them in the sweep, or leave them until each chapter is touched? Recommendation: leave the key out of the template and §R1 now; decide the values when the sweep runs.
2. **The seed set:** keep the seven types as optional vocabulary for `story-plot`, or retire them? Recommendation: keep.
3. **Keybindings:** commands only, left to Hayden to bind. Ruled 2026-12-30.
4. **Scrivener as master:** [[Tapestry - Decisions]] rules Scrivener the master and the vault a snapshot, 2026-12-01. Writing novels in Obsidian ends that for novels. A ruling is needed when the first novel is written in the plugin, not before.
5. **Binder home — ruled 2026-12-30:** the binder lives in the left sidebar (spec V2). The panel-column alternative is rejected. Reason: the sidebar is native, persistent and resizable. A panel column covers prose and vanishes with the panel. See [[Tapestry - Decisions]].
6. **Citation scan scope — built 2026-12-31:** two-tier scope. The scan covers the book folder subtree, plus any file anywhere whose `related` links the book's hero. Numbers repeat across books, so the old vault-wide scan flooded the report with other books' same-number chapters. Bare-number citations in distant files fall out of scope. Accepted loss.
7. **Books with no Chapter Outline — built 2026-12-31:** a **Create chapter outline** command (`src/outline-create.ts`). It writes `<Hero> - Chapter Outline.md` in the book folder with `type: story-draft` and `related: [[Hero]]`, one empty section per placed chapter: heading the number, title line `[[basename]]`, empty body — the renumber path's new-section format. Explicit command only. Refuses when an Outline already exists, when no hero exists, or when no chapter is placed. Never created silently inside a reorder.
8. **Finesse pass, parked 2026-12-30:** the Confirm reorder dialog reads as a wall of paths. It wants two columns (old → new), grouping by act, and a plain summary line on top. Panel polish rides along: POV colour chips for `story-pov`, spacing, label wording. Do not start until Hayden asks.
9. **Fixed 2026-12-31, revised same day (A Supermodel Slain test; right-sidebar ruling reversed same day):** the Outline is found by the hero, not the folder name. A Supermodel Slain lives in `4 - A Supermodel Slain/`, so the old `<folder> - Chapter Outline.md` rule looked for a file that never existed. The Outline carries `type: story-draft` (the §R1 umbrella type) and `related: [[A Supermodel Slain]]`, so identification is name plus `related`, with `story-draft` + `related` as fallback. No new `chapter-outline` type was invented: §R1's "No row, no type" forbids it, and `story-draft` already covers outlines. `story-date` is always shown on a chapter as a date input by key, even when the key is missing; entering a date creates it (the one key the panel may add). `updated` sits in Bookkeeping as a manually editable date: the author stamps it, the plugin never writes it unasked (§R11 ingest marker). **Right sidebar ruled 2026-12-31:** the panel is a right-sidebar view (`registerView`, `tapestry-panel`), not a floating overlay. The earlier rejection is reversed: the overlay covered prose, needed saved drag positions, and fought Obsidian's layout. The sidebar is native, resizable and persistent, with the same fold-and-fields layout; closing it (or opening a non-chapter) restores the properties block.

## 10. Build increments

| Increment | Contains | Accept when | Status |
| --- | --- | --- | --- |
| 0 | Plugin loads. Settings tab holds the POV hex map. | It appears in the plugin list, settings persist, no vault file is written. | Done 2026-12-30 |
| 1 | Floating panel: existing keys only, previous and next, properties block hidden while on. | On a Portugal Fires chapter: edit `status` and `story-plot` from the panel. `git diff` shows only those keys. `number` keeps its quotes. | Done 2026-12-30 |
| 2 | Synopsis editor in the panel. | Edit the synopsis. Only the section body changes in the Outline. An unchanged close writes nothing. | Done 2026-12-30, with the panel hierarchy pass (Bookkeeping fold, act in nav) |
| 3 | Binder, read only: placed chapters by act, plus the New group. | All 57 chapters appear under their acts and fold; a new chapter file shows under New; a click opens the chapter. | Done 2026-12-30, in the left sidebar (section 9, question 5) |
| 4 | Binder ordering: drag to place, reorder and move out. | Move chapter 1.05 to 1.01. Every file, heading and H1 follows. The stale-citation scan lists what it found. Drag a chapter to Cut-Scenes: the file and its Outline section both leave. | Done 2026-12-30, verified on a throwaway test book. Check book repair built 2026-12-31 |
| 5 | Book map view. | The map renders in the book `.base`, sized by word count, and opens a chapter on click. | Done 2026-12-31: 5a view-only, 5b click-to-open (modifier-aware) + active highlight; then the wrapped flow redesign (pane-scaled, act pills, act-group containers, POV tint+strip, opacity status, conditional title repeats, no flicker). Open-story-map buttons in panel, binder, and palette. |
| 6 | Outline table view. | The whole book's synopses read in one table. | Ruled out 2026-12-31 (V4) |

Increments 1 and 2 are one view. Build the panel shell once and add the synopsis editor to it.

10. **Chapter editor styling + wide column — built 2026-12-31.** While a chapter file is active, a workspace class (`tapestry-chapter-font`, toggled in `syncChapterFont`) applies: Palatino in Live Preview at 1.125em, no line numbers, a darker editor surface (72% of `--background-primary` mixed to black), a POV side line down the editor's left edge (`--tapestry-pov-line` from settings hex), and a wide writing column. Double Return (`src/chapter-editor.ts`, `Prec.highest` CodeMirror keymap, chapter files only, lists/selections deferred to Obsidian) inserts a paragraph break. **Wide-column bug found 2026-12-31:** referencing Minimal's `--line-width-wide` (`calc(var(--line-width) + 12.5%)`, defined on `body`) while redefining `--line-width` on the editor made the variable circular and the editor stretched to full pane width. Fix: fixed rem values scoped to the editor views, never touching Minimal's variable chain. **Readable Line Length must be ON** (core setting, synced by Minimal Settings): Minimal only constrains width under `.is-readable-line-width`, and its `wide`/`max` helper classes only take effect then. With it on, Minimal sizes from `--line-width`/`--content-line-width`, so the chapter rule redefines those (plus `--content-margin-start`) from `--tapestry-chapter-width`. **Slider added 2026-12-31:** `chapterLineWidth` in Tapestry settings (30–70rem, default 45), applied live. **Binder/panel flicker fix:** both views guard rebuilds on displayed-value signatures (panel also defers while the editor holds focus), so prose autosaves no longer rebuild either sidebar.

11. **Filename-prefix removal — considered and rejected 2026-12-31.** Dropping the `A.NN` filename prefix so order lives only in frontmatter was proposed. Rejected: titles are not unique (e.g. four `Seen Chat` chapters in A Supermodel Slain coexist only via their prefixes), and wikilinks, the file explorer, and quick switcher all key on the filename. Ordering already comes from `number`/`story-act` for display; the prefix carries uniqueness and legibility. May be revisited; it would reverse §R2 and V2a and needs a Decisions ruling first.

12. **Thin progress bar — considered and dropped 2026-12-31.** A navigable book-progress strip was proposed and dropped: the binder does that job better. Do not build.

## 11. Parked ideas

- **Story calendar.** A month view plotting chapters by `story-date`, current chapter highlighted, click navigates. `story-date` is the canon clock (§R1), so this is a chronology navigation tool. Not heavy, but a view of its own — brief it when the panel layout settles. Candidate homes: a panel section, or a second Bases view type.
- **Milestone markers** (§8.3). `%%MILE <name>%%` ticks on the story map at their word offset within a chapter; storyline lanes possible later. Blocked on the §8.3 ruling.
- **Publish/export (DOCX for Vellum).** Out of scope (§2) but noted: the retained H1 is the export cut line, and frontmatter+filename carry number/title, so no H1 dependency remains on the Tapestry side.
