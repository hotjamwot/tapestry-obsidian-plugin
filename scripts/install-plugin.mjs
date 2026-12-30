import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { getPluginDir } from './plugin-dir.mjs';

const repoRoot = path.resolve(import.meta.dirname, '..');
const pluginDir = getPluginDir();

mkdirSync(pluginDir, { recursive: true });

for (const file of ['manifest.json', 'styles.css']) {
	copyFileSync(path.join(repoRoot, file), path.join(pluginDir, file));
	console.log(`installed ${file} -> ${pluginDir}`);
}

const mainJs = path.join(pluginDir, 'main.js');
if (!existsSync(mainJs)) {
	console.warn(
		`warning: ${mainJs} not found yet. Run the build to bundle it there.`,
	);
}
