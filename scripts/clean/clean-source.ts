/**
 * Re-clean existing 01-source/*.md in place (no raw HTML or browser needed):
 *   - collapses/strips the title in frontmatter and the H1 (cleanup.titleStrip)
 *   - applies cleanup.dropBlocks / dropSections / dropLines from course.yml
 *   - syncs source_url with the (query-free) URL in course.yml, recomputes source_hash, updates manifest
 *
 *   npm run clean:source -- --course my-course [--chapter 01-intro] [--dry-run]
 *
 * Chapters that were already translated get sourceChanged=true when their body changes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { stringify } from 'yaml';
import { courseDirs, loadConfig } from '../lib/config.js';
import { applyCleanup, cleanTitle } from '../lib/cleanup.js';
import { hashBody } from '../lib/hash.js';
import { loadManifest, saveManifest, selectChapters } from '../lib/manifest.js';
import { splitFrontmatter } from '../lib/markdown.js';

const { values: args } = parseArgs({
	options: {
		course: { type: 'string' },
		chapter: { type: 'string', multiple: true },
		'dry-run': { type: 'boolean', default: false },
	},
});

const ADVANCED = new Set(['translated', 'validated', 'failed', 'reviewed', 'approved']);

function main(): void {
	if (!args.course) throw new Error('--course <slug> is required');
	const cfg = loadConfig(args.course);
	const dirs = courseDirs(cfg.slug);
	const manifest = loadManifest(cfg);

	let changedCount = 0;
	for (const entry of selectChapters(manifest, args.chapter)) {
		const file = path.join(dirs.source, `${entry.id}.md`);
		if (!fs.existsSync(file)) {
			console.log(`- ${entry.id}: no source file, skipped`);
			continue;
		}
		const { fm, body } = splitFrontmatter(fs.readFileSync(file, 'utf8'));

		// 1) title: frontmatter + first H1
		const title = cleanTitle(String(fm?.title ?? entry.title ?? entry.id), cfg.cleanup);
		let text = body.replace(/^#[ \t]+(.+)$/m, (_m, h1: string) => `# ${cleanTitle(h1, cfg.cleanup)}`);

		// 2) body clean-up
		const { markdown, stats } = applyCleanup(text, cfg.cleanup);
		text = markdown.trim() + '\n';

		const oldHash = hashBody(body);
		const newHash = hashBody(text);
		const bodyChanged = oldHash !== newHash;
		const titleChanged = title !== String(fm?.title ?? '');
		const urlChanged = fm?.source_url !== entry.url;

		console.log(
			`${bodyChanged || titleChanged || urlChanged ? 'ok' : '- '} ${entry.id}: ` +
				`${stats.blocks} block(s), ${stats.sections} section(s), ${stats.lines} line(s) removed` +
				`${titleChanged ? ', title cleaned' : ''}${urlChanged ? ', source_url synced' : ''}`,
		);
		if (!bodyChanged && !titleChanged && !urlChanged) continue;
		changedCount++;
		if (args['dry-run']) continue;

		const newFm = stringify({
			...(fm ?? {}),
			id: entry.id,
			title,
			source_url: entry.url,
			source_hash: newHash,
		}).trimEnd();
		fs.writeFileSync(file, `---\n${newFm}\n---\n\n${text}`);

		entry.title = title;
		entry.sourceHash = newHash;
		if (bodyChanged && ADVANCED.has(entry.status)) {
			entry.sourceChanged = true;
			console.log('  ! this chapter was already translated: sourceChanged=true');
		}
		entry.updatedAt = new Date().toISOString();
	}

	if (!args['dry-run']) saveManifest(cfg, manifest);
	console.log(`\n${changedCount} chapter(s) ${args['dry-run'] ? 'would change (dry run)' : 'updated'}.`);
}

try {
	main();
} catch (e) {
	console.error(e instanceof Error ? e.message : e);
	process.exit(1);
}
