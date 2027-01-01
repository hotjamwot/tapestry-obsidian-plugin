# AGENTS.md — Tapestry plugin

Personal plugin. One user. One vault. Desktop only (`isDesktopOnly: true`, id `tapestry`).

## Authority

| Question | Authority |
| --- | --- |
| What to build, in what order | `Nexus/copilot/projects/Tapestry/Tapestry - Plugin Spec.md` |
| What is ruled already | `Nexus/copilot/projects/Tapestry/Tapestry - Decisions.md` |
| Build, install and test steps | `README.md` in this repo |

Read the spec section you touch before you edit. Do not restate the spec here.

## Build facts

- Source lives in this repo. `src/main.ts` stays lifecycle only. Feature logic goes in its own module.
- `npm run build` bundles to `Nexus/.obsidian/plugins/tapestry/` and copies `manifest.json` plus `styles.css` there.
- Never edit the built files in the vault plugin folder. Edit source here. Rebuild.
- `npm run dev` watches source and rebundles into the vault folder.
- Override the install folder with `TAPESTRY_PLUGIN_DIR` (see `scripts/plugin-dir.mjs`).
- Never commit `node_modules/` or a built `main.js` in this repo.
- The vault copy (`main.js`, `manifest.json`, `styles.css`, `data.json`) is tracked in the Nexus git repo.

## Guardrails

- Write YAML only through `fileManager.processFrontMatter`. Protect `number: "1.01"`.
- Add no frontmatter key from the panel, except `story-date`. Edit existing keys only.
- Never write `updated` unasked. The author stamps it by hand.
- Write a synopsis only to the Outline section body. Never touch its heading or `[[…]]` title line.
- A missing Outline heading reports. It never creates a heading.
- Renumber through one path only. Rename through two phases. Report stale citations. Never rewrite them.
- The binder never deletes a file.
- Keep `data.json` to presentation: POV colours, the chapter line width and the binder fold state.
- Read binder state from `metadataCache`. Do not scan files on every keystroke.

## Work rules

- Build one spec increment at a time. Each increment lands working before the next starts.
- Run `npm run build` and `npm run lint` after every source change.
- Test on Portugal Fires first. Silver and Gold second.
- Note a scope change in the spec and in Decisions in the same session. One home per fact.
- Write vault notes to the Nexus writing standard. One instruction per sentence.
