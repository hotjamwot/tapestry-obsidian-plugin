import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The folder Obsidian loads the plugin from.
 *
 * Default: `Nexus/.obsidian/plugins/tapestry/`, resolved from this repo.
 * Override with TAPESTRY_PLUGIN_DIR (absolute or relative to the repo root).
 */
export function getPluginDir() {
	const repoRoot = path.resolve(
		path.dirname(fileURLToPath(import.meta.url)),
		'..',
	);
	const override = process.env.TAPESTRY_PLUGIN_DIR;
	if (override) {
		return path.resolve(repoRoot, override);
	}
	return path.resolve(repoRoot, '../../../Nexus/.obsidian/plugins/tapestry');
}
