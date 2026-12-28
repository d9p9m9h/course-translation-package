/**
 * Glossary step 2/2 — validate, normalize and FREEZE the course glossary.
 *
 *   npm run glossary:finalize -- --course my-course [--input courses/my-course/glossary.draft.yml]
 *                                [--prune-unused] [--allow-review] [--dry-run]
 *
 * Input : the YAML answer from Google AI Studio (plain YAML or inside a ```yaml fence), reviewed by you.
 * Output: courses/<slug>/glossary.yml        machine glossary used by prompt/validate (replaces the old one,
 *                                            previous copy kept as glossary.prev.yml)
 *         courses/<slug>/glossary.md         readable final glossary (generated - do not edit by hand)
 *         courses/<slug>/glossary.lock.json  freeze record; `npm run prompt` warns when the glossary changed
 *
 * Nothing is written when there are errors, or when `REVIEW:` notes are still open (unless --allow-review).
 * Terms identical to config/glossary.yml are dropped (the course file only keeps what is different).
 * When the input is a draft (not glossary.yml itself), terms and phrases that exist in the current
 * courses/<slug>/glossary.yml but are missing from the draft are CARRIED OVER (the draft wins on the same "en").
 * To delete a term, edit glossary.yml and re-run with --input courses/<slug>/glossary.yml.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parse, stringify } from 'yaml';
import { courseDirs, loadConfig } from '../lib/config.js';
import {
	computeGlossaryHashes,
	courseGlossaryPaths,
	readGlossaryFile,
	termRegex,
	type FixedPhrase,
	type GlossaryTerm,
} from '../lib/glossary.js';
import { loadManifest } from '../lib/manifest.js';
import { splitFrontmatter } from '../lib/markdown.js';

const { values: args } = parseArgs({
	options: {
		course: { type: 'string' },
		input: { type: 'string' },
		'prune-unused': { type: 'boolean', default: false },
		'allow-review': { type: 'boolean', default: false },
		'dry-run': { type: 'boolean', default: false },
	},
});

const ZAWGYI_RE = /(?:^|[^\u1000-\u109F\u200B-\u200D])[\u1031\u103B\u103C]/u;
const PARTICLE_END_RE = /(?:နဲ့|ကို|မှာ|ရဲ့|ပါတယ်|ပါမယ်|တယ်|မယ်)$/u;
const HANDLING_ORDER = { MY: 0, VERB: 1, EN: 2 } as const;

function extractYaml(raw: string): string {
	const t = raw.replace(/\r\n/g, '\n').replace(/^\uFEFF/, '');
	const fences = [...t.matchAll(/^```[A-Za-z]*\n([\s\S]*?)^```[ \t]*$/gm)].map((m) => m[1]).filter((x) => /^terms:/m.test(x));
	if (fences.length) return fences.sort((a, b) => b.length - a.length)[0];
	const i = t.search(/^terms:/m);
	if (i < 0) throw new Error('no top-level "terms:" key found in the input');
	return t.slice(i);
}

interface Row extends GlossaryTerm {
	uses: number;
	chapters: number;
}

const esc = (s: string): string => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

function main(): void {
	if (!args.course) throw new Error('--course <slug> is required');
	const cfg = loadConfig(args.course);
	const dirs = courseDirs(cfg.slug);
	const paths = courseGlossaryPaths(cfg.slug);
	const inputFile = path.resolve(args.input ?? paths.draft);
	if (!fs.existsSync(inputFile)) {
		throw new Error(`input not found: ${inputFile}\n  -> save the AI Studio answer there first (see: npm run glossary:prompt)`);
	}

	const errors: string[] = [];
	const warnings: string[] = [];

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	let data: any;
	try {
		data = parse(extractYaml(fs.readFileSync(inputFile, 'utf8'))) ?? {};
	} catch (e) {
		throw new Error(`cannot parse YAML in ${inputFile}: ${(e as Error).message}`);
	}
	if (!Array.isArray(data.terms)) throw new Error('"terms:" must be a list');

	const global = readGlossaryFile(paths.globalYml);
	const globalByEn = new Map(global.terms.map((t) => [t.en.toLowerCase(), t]));

	// carry over what the current course glossary has and the draft does not mention
	const draftKeys = new Set<string>(data.terms.map((t: { en?: unknown }) => String(t?.en ?? '').replace(/\s+/g, ' ').trim().toLowerCase()));
	const draftPhraseKeys = new Set<string>(
		(Array.isArray(data.fixed_phrases) ? data.fixed_phrases : []).map((p: { en?: unknown }) => String(p?.en ?? '').trim().toLowerCase()),
	);
	const existing = path.resolve(paths.yml) === inputFile ? { terms: [], phrases: [] } : readGlossaryFile(paths.yml);
	const sameAsGlobal = (t: GlossaryTerm): boolean => {
		const g = globalByEn.get(t.en.toLowerCase());
		return !!g && g.handling === t.handling && (g.my ?? '') === (t.my ?? '');
	};
	const globalPhraseByEn = new Map(global.phrases.map((p) => [p.en.toLowerCase(), p.my]));
	const carriedTerms = existing.terms.filter((t) => !draftKeys.has(t.en.toLowerCase()) && !sameAsGlobal(t));
	const carriedPhrases = existing.phrases.filter(
		(p) => !draftPhraseKeys.has(p.en.toLowerCase()) && globalPhraseByEn.get(p.en.toLowerCase()) !== p.my,
	);
	const rawTerms: unknown[] = [...data.terms, ...carriedTerms];

	// ---- 1. normalize + per-term checks -------------------------------------------------------
	const byEn = new Map<string, GlossaryTerm>();
	let droppedRedundant = 0;
	let mergedDuplicates = 0;
	for (const raw of rawTerms as Record<string, any>[]) {
		const en = String(raw?.en ?? '').replace(/\s+/g, ' ').trim();
		const handling = String(raw?.handling ?? '').trim().toUpperCase();
		const my = raw?.my ? String(raw.my).replace(/\s+/g, ' ').trim() : undefined;
		if (!en) {
			errors.push(`a term has no "en": ${JSON.stringify(raw)}`);
			continue;
		}
		if (handling !== 'MY' && handling !== 'EN' && handling !== 'VERB') {
			errors.push(`"${en}": handling must be MY | EN | VERB (got "${raw?.handling}")`);
			continue;
		}
		if ((handling === 'MY' || handling === 'VERB') && !my) {
			errors.push(`"${en}": ${handling} needs a "my" value`);
			continue;
		}
		if (my) {
			if (/[()（）]/.test(my)) errors.push(`"${en}": "my" must not contain brackets (the translation writes en (my) itself): ${my}`);
			if (/[\u1040-\u1049]/.test(my)) errors.push(`"${en}": "my" uses Myanmar digits - use ASCII digits: ${my}`);
			if (ZAWGYI_RE.test(my)) errors.push(`"${en}": "my" looks like Zawgyi, not Unicode: ${my}`);
			if (handling === 'MY') {
				if (PARTICLE_END_RE.test(my)) warnings.push(`"${en}": "my" ends with a particle/verb ending, MY terms should be clean nouns: ${my}`);
				if (/[A-Za-z]/.test(my)) warnings.push(`"${en}": "my" contains Latin letters: ${my}`);
			}
		}
		const aliases = Array.isArray(raw.aliases) ? raw.aliases.map(String).map((a: string) => a.trim()).filter(Boolean) : undefined;
		const note = raw.note ? String(raw.note).trim() : undefined;
		const term: GlossaryTerm = { en, handling, my, aliases: aliases?.length ? aliases : undefined, note };

		const key = en.toLowerCase();
		const prev = byEn.get(key);
		if (prev) {
			if (prev.handling === term.handling && (prev.my ?? '') === (term.my ?? '')) {
				prev.aliases = [...new Set([...(prev.aliases ?? []), ...(term.aliases ?? [])])];
				if (!prev.aliases.length) prev.aliases = undefined;
				prev.note = prev.note ?? term.note;
				mergedDuplicates++;
			} else {
				errors.push(
					`"${en}" is defined twice with different decisions: ${prev.handling}/${prev.my ?? '-'} vs ${term.handling}/${term.my ?? '-'}`,
				);
			}
			continue;
		}
		byEn.set(key, term);
	}

	// ---- 2. drop what the global glossary already says -------------------------------------------
	for (const [key, t] of [...byEn]) {
		const g = globalByEn.get(key);
		if (!g) continue;
		if (g.handling === t.handling && (g.my ?? '') === (t.my ?? '')) {
			byEn.delete(key);
			droppedRedundant++;
		} else {
			warnings.push(`"${t.en}" overrides config/glossary.yml (${g.handling}/${g.my ?? '-'} -> ${t.handling}/${t.my ?? '-'})`);
		}
	}
	let terms = [...byEn.values()];

	// ---- 3. cross-term consistency ---------------------------------------------------------------
	const names = new Map<string, string>(); // lowercased en/alias -> owner en
	for (const t of terms) {
		for (const n of [t.en, ...(t.aliases ?? [])]) {
			const k = n.toLowerCase();
			const owner = names.get(k);
			if (owner && owner !== t.en) warnings.push(`"${n}" is used by both "${owner}" and "${t.en}" (en/alias)`);
			else names.set(k, t.en);
		}
	}
	const withMy = [
		...terms.filter((t) => t.my),
		...global.terms.filter((g) => g.my && !byEn.has(g.en.toLowerCase())),
	];
	const owners = new Map<string, string>();
	for (const t of withMy) {
		const owner = owners.get(t.my!);
		if (owner && owner.toLowerCase() !== t.en.toLowerCase()) errors.push(`same Burmese "${t.my}" for two different terms: "${owner}" and "${t.en}"`);
		else owners.set(t.my!, t.en);
	}
	const myTerms = withMy.filter((t) => t.handling === 'MY');
	let subPairs = 0;
	for (const a of myTerms) {
		for (const b of myTerms) {
			if (a !== b && a.my !== b.my && a.my!.includes(b.my!)) {
				if (subPairs++ < 8) warnings.push(`MY "${b.my}" (${b.en}) is a substring of "${a.my}" (${a.en}) - the validator may false-positive`);
			}
		}
	}
	if (subPairs > 8) warnings.push(`... and ${subPairs - 8} more substring pair(s)`);

	// ---- 4. usage in the course text ---------------------------------------------------------------
	const manifest = loadManifest(cfg);
	const bodies: string[] = [];
	for (const entry of manifest.chapters) {
		const file = path.join(dirs.source, `${entry.id}.md`);
		if (!fs.existsSync(file)) continue;
		const body = splitFrontmatter(fs.readFileSync(file, 'utf8')).body
			.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, ' ')
			.replace(/`[^`\n]*`/g, ' ')
			.replace(/\]\([^)]*\)/g, ']');
		bodies.push(body);
	}
	if (bodies.length === 0) warnings.push('no 01-source chapters found - usage counts are 0');

	let rows: Row[] = terms.map((t) => {
		let uses = 0;
		let chapters = 0;
		for (const b of bodies) {
			const n = b.match(termRegex(t.en, t.aliases))?.length ?? 0;
			uses += n;
			if (n) chapters++;
		}
		return { ...t, uses, chapters };
	});
	const unused = rows.filter((r) => r.uses === 0 && bodies.length > 0);
	if (unused.length) {
		if (args['prune-unused']) {
			rows = rows.filter((r) => !unused.includes(r));
			console.log(`pruned ${unused.length} term(s) not found in any chapter`);
		} else {
			for (const r of unused) warnings.push(`"${r.en}" not found in any chapter prose (use --prune-unused to drop)`);
		}
	}
	terms = rows;

	// ---- 5. fixed phrases --------------------------------------------------------------------------------
	const phrases = new Map<string, FixedPhrase>();
	const globalPhrases = new Map(global.phrases.map((p) => [p.en.toLowerCase(), p]));
	for (const p of [...(Array.isArray(data.fixed_phrases) ? data.fixed_phrases : []), ...carriedPhrases]) {
		const en = String(p?.en ?? '').trim();
		const my = String(p?.my ?? '').trim();
		if (!en || !my) {
			errors.push(`fixed_phrases entry needs "en" and "my": ${JSON.stringify(p)}`);
			continue;
		}
		const key = en.toLowerCase();
		const prev = phrases.get(key);
		if (prev && prev.my !== my) errors.push(`fixed phrase "${en}" is defined twice with different Burmese`);
		else if (globalPhrases.get(key)?.my === my) continue;
		else phrases.set(key, { en, my });
	}

	// ---- 6. REVIEW gate ----------------------------------------------------------------------------------
	const review = rows.filter((r) => /^review\b/i.test(r.note ?? ''));
	if (review.length && !args['allow-review']) {
		for (const r of review) errors.push(`REVIEW open: "${r.en}" - ${r.note}  (decide, remove the "REVIEW:" note, or use --allow-review)`);
	}

	// ---- report ---------------------------------------------------------------------------------------------
	const count = (h: string) => rows.filter((r) => r.handling === h).length;
	console.log(
		`${path.relative(process.cwd(), inputFile)}: ${rows.length} term(s) kept ` +
			`(MY ${count('MY')}, VERB ${count('VERB')}, EN ${count('EN')}), ${phrases.size} fixed phrase(s); ` +
			`${droppedRedundant} identical to config/glossary.yml dropped, ${mergedDuplicates} duplicate(s) merged` +
			(carriedTerms.length || carriedPhrases.length ? `, carried over ${carriedTerms.length} term(s) + ${carriedPhrases.length} phrase(s) from the current glossary.yml` : ''),
	);
	for (const w of warnings) console.log(`  warn  ${w}`);
	for (const e of errors) console.log(`  ERROR ${e}`);
	if (errors.length) {
		console.log(`\n${errors.length} error(s) - nothing written. Fix the draft and run again.`);
		process.exitCode = 1;
		return;
	}
	if (args['dry-run']) {
		console.log('\n(dry run - nothing written)');
		return;
	}

	// ---- write -----------------------------------------------------------------------------------------------
	rows.sort(
		(a, b) => HANDLING_ORDER[a.handling] - HANDLING_ORDER[b.handling] || a.en.toLowerCase().localeCompare(b.en.toLowerCase()),
	);
	const outTerms = rows.map((r) => {
		const o: Record<string, unknown> = { en: r.en, handling: r.handling };
		if (r.my) o.my = r.my;
		if (r.aliases?.length) o.aliases = r.aliases;
		if (r.note) o.note = r.note;
		return o;
	});
	const outPhrases = [...phrases.values()].sort((a, b) => a.en.localeCompare(b.en)).map((p) => ({ en: p.en, my: p.my }));
	const today = new Date().toISOString().slice(0, 10);
	const header =
		`# Course glossary: ${cfg.slug} (FROZEN ${today})\n` +
		`# Built from the whole course by: npm run glossary:prompt -> AI Studio -> npm run glossary:finalize\n` +
		`# Only differences from config/glossary.yml live here. Do not add terms while translating;\n` +
		`# to change something, edit this file and re-run: npm run glossary:finalize -- --course ${cfg.slug} --input courses/${cfg.slug}/glossary.yml\n`;
	const yml = header + stringify({ terms: outTerms, fixed_phrases: outPhrases }, { lineWidth: 0 });

	if (fs.existsSync(paths.yml)) {
		const old = fs.readFileSync(paths.yml, 'utf8');
		if (old !== yml) fs.writeFileSync(path.join(dirs.root, 'glossary.prev.yml'), old);
	}
	fs.writeFileSync(paths.yml, yml);

	// glossary.md
	const section = (h: 'MY' | 'VERB' | 'EN', title: string, hint: string): string[] => {
		const list = rows.filter((r) => r.handling === h);
		if (!list.length) return [];
		return [
			`## ${title} (${list.length})`,
			'',
			hint,
			'',
			'| English | Burmese | Aliases | Uses | Chapters | Note |',
			'|---|---|---|---:|---:|---|',
			...list.map(
				(r) =>
					`| ${esc(r.en)} | ${r.my ? esc(h === 'MY' ? `${r.en} (${r.my})` : r.my) : '—'} | ${esc((r.aliases ?? []).join(', '))} | ${r.uses} | ${r.chapters}/${bodies.length} | ${esc(r.note ?? '')} |`,
			),
			'',
		];
	};
	const md = [
		`# ${cfg.title} — Glossary`,
		'',
		`> **FROZEN ${today}** · ${rows.length} course terms + ${phrases.size} fixed phrase(s). Generated from \`glossary.yml\` by \`npm run glossary:finalize\` — do not edit this file by hand.`,
		`> Terms from \`config/glossary.yml\` (${global.terms.length}) also apply and are not repeated here.`,
		'',
		...section('MY', 'MY — always `en (my)`', 'Write as `en (my)` on every occurrence.'),
		...section('VERB', 'VERB — English root + Burmese helper', 'Keep the English verb and add the Burmese helper.'),
		...section('EN', 'EN — keep English', 'Never translate, no brackets.'),
		...(phrases.size
			? [
					`## Fixed phrases (${phrases.size})`,
					'',
					'| English | Burmese |',
					'|---|---|',
					...[...phrases.values()].map((p) => `| ${esc(p.en)} | ${esc(p.my)} |`),
					'',
				]
			: []),
	].join('\n');
	fs.writeFileSync(paths.md, md);

	const hashes = computeGlossaryHashes(cfg.slug);
	fs.writeFileSync(
		paths.lock,
		JSON.stringify({ frozenAt: new Date().toISOString(), terms: rows.length, phrases: phrases.size, course: hashes.course, global: hashes.global }, null, 2) + '\n',
	);

	console.log(
		`\nok  ${path.relative(process.cwd(), paths.yml)}\nok  ${path.relative(process.cwd(), paths.md)}\nok  ${path.relative(process.cwd(), paths.lock)}  (glossary frozen)`,
	);
}

try {
	main();
} catch (e) {
	console.error(e instanceof Error ? e.message : e);
	process.exit(1);
}
