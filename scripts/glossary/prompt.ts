/**
 * Glossary step 1/2 — build the prompt that asks Google AI Studio for the COURSE-WIDE glossary,
 * before any chapter is translated.
 *
 *   npm run glossary:prompt -- --course my-course [--max-chars 450000] [--keep-code]
 *
 * Output: courses/<slug>/reports/glossary-prompt.md  (or glossary-prompt.part-N.md when split)
 * Then: paste config/glossary-builder-instruction.md into AI Studio System Instructions, paste the prompt,
 * save the YAML answer to courses/<slug>/glossary.draft.yml, review it, and run `npm run glossary:finalize`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { courseDirs, ensureDirs, loadConfig } from '../lib/config.js';
import { loadGlossary } from '../lib/glossary.js';
import { loadManifest } from '../lib/manifest.js';
import { splitFrontmatter } from '../lib/markdown.js';

const { values: args } = parseArgs({
	options: {
		course: { type: 'string' },
		'max-chars': { type: 'string', default: '0' }, // 0 = one prompt for the whole course
		'keep-code': { type: 'boolean', default: false },
	},
});

/** Replace fenced code blocks and images so the prompt is smaller (terms live in prose). */
function slimBody(body: string, keepCode: boolean): string {
	const out: string[] = [];
	let fence = '';
	for (const line of body.split('\n')) {
		const m = line.match(/^\s*(`{3,}|~{3,})/);
		if (fence) {
			if (keepCode) out.push(line);
			if (m && m[1][0] === fence[0] && m[1].length >= fence.length && /^\s*(`{3,}|~{3,})\s*$/.test(line)) fence = '';
			continue;
		}
		if (m) {
			fence = m[1];
			if (keepCode) out.push(line);
			else out.push('[code block omitted]');
			continue;
		}
		out.push(line);
	}
	return out
		.join('\n')
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, (_m, alt: string) => (alt.trim() ? `[image: ${alt.trim()}]` : '[image]'))
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

function main(): void {
	if (!args.course) throw new Error('--course <slug> is required');
	const cfg = loadConfig(args.course);
	const dirs = courseDirs(cfg.slug);
	ensureDirs(cfg.slug);
	const manifest = loadManifest(cfg);
	const maxChars = Number(args['max-chars']) || 0;

	const chapters: { id: string; title: string; text: string }[] = [];
	for (const entry of manifest.chapters) {
		const file = path.join(dirs.source, `${entry.id}.md`);
		if (!fs.existsSync(file)) {
			console.log(`! ${entry.id}: no 01-source file - the glossary will not see this chapter`);
			continue;
		}
		const { fm, body } = splitFrontmatter(fs.readFileSync(file, 'utf8'));
		chapters.push({
			id: entry.id,
			title: String(fm?.title ?? entry.title ?? entry.id),
			text: slimBody(body, args['keep-code']),
		});
	}
	if (chapters.length === 0) throw new Error('no chapters in 01-source yet (run scrape/convert first)');

	const glossaryLines = loadGlossary(cfg.slug)
		.map((t) => `${t.en} | ${t.handling} | ${t.my ?? ''}`)
		.join('\n');

	// split by whole chapters
	const blocks = chapters.map((c) => `=== CHAPTER ${c.id} | ${c.title} ===\n\n${c.text}`);
	const batches: string[][] = [];
	let cur: string[] = [];
	let size = 0;
	for (const b of blocks) {
		if (maxChars && cur.length && size + b.length > maxChars) {
			batches.push(cur);
			cur = [];
			size = 0;
		}
		cur.push(b);
		size += b.length;
	}
	if (cur.length) batches.push(cur);

	for (const f of fs.readdirSync(dirs.reports)) {
		if (/^glossary-prompt(\.part-\d+)?\.md$/.test(f)) fs.rmSync(path.join(dirs.reports, f));
	}

	batches.forEach((batch, idx) => {
		const multi = batches.length > 1;
		const partLabel = multi ? ` (Part ${idx + 1}/${batches.length})` : '';
		const text = [
			`# Course Glossary Prompt${partLabel}: ${cfg.slug}`,
			'',
			'> **AI Studio Setup**: paste `config/glossary-builder-instruction.md` into System Instructions (turn OFF Search/URL tools,',
			'> Thinking effort high), then paste everything below `--- USER PROMPT ---` into the chat.',
			multi && idx > 0
				? `> Part ${idx + 1}: first paste the COMPLETE YAML answer of Part ${idx} into the "Previous draft" section below.`
				: '',
			multi
				? idx === batches.length - 1
					? '> This is the last part: save the YAML answer to `glossary.draft.yml`.'
					: '> Keep the YAML answer for the next part (do not finalize yet).'
				: '> Save the YAML answer to `glossary.draft.yml` in the course folder, review it, then run `npm run glossary:finalize`.',
			'',
			'--- USER PROMPT ---',
			'',
			`Build the course glossary for **${cfg.title}** (\`${cfg.slug}\`) following the system instruction.${partLabel}`,
			`${chapters.length} chapters in total; this prompt contains ${batch.length}.`,
			'Output ONLY the YAML (`terms:` and `fixed_phrases:`), nothing else.',
			'',
			'## Existing glossary (English | HANDLING | Burmese)',
			'',
			glossaryLines || '(none)',
			'',
			multi && idx > 0 ? '## Previous draft\n\n(paste the complete YAML from the previous part here)\n' : '',
			'## Course text',
			'',
			batch.join('\n\n'),
			'',
		]
			.filter((x) => x !== undefined)
			.join('\n')
			.replace(/\n{3,}/g, '\n\n');

		const name = multi ? `glossary-prompt.part-${idx + 1}.md` : 'glossary-prompt.md';
		const out = path.join(dirs.reports, name);
		fs.writeFileSync(out, text);
		console.log(`ok ${path.relative(process.cwd(), out)}  (${batch.length} chapter(s), ${text.length} chars, ~${Math.round(text.length / 4)} tokens)`);
	});
}

try {
	main();
} catch (e) {
	console.error(e instanceof Error ? e.message : e);
	process.exit(1);
}
