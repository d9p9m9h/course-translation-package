import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { CONFIG_DIR, courseDirs } from './config.js';
import { sha256 } from './hash.js';

export type TermHandling = 'MY' | 'EN' | 'VERB';

export interface GlossaryTerm {
	en: string;
	aliases?: string[];
	my?: string; // required for MY; recommended pattern (e.g. "deploy လုပ်") for VERB
	handling: TermHandling; // MY = always en (my); EN = English only; VERB = English root + Burmese helper
	note?: string;
}

export interface FixedPhrase {
	en: string;
	my: string;
}

export const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function readGlossaryFile(file: string): { terms: GlossaryTerm[]; phrases: FixedPhrase[] } {
	if (!fs.existsSync(file)) return { terms: [], phrases: [] };
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const data: any = parse(fs.readFileSync(file, 'utf8')) ?? {};
	const terms: GlossaryTerm[] = [];
	for (const t of data.terms ?? []) {
		const handling = String(t.handling ?? '').toUpperCase();
		if (!t.en || (handling !== 'MY' && handling !== 'EN' && handling !== 'VERB')) {
			throw new Error(`${file}: every term needs "en" and handling MY|EN|VERB (got ${JSON.stringify(t)})`);
		}
		if (handling === 'MY' && !t.my) {
			throw new Error(`${file}: term "${t.en}" is MY but has no "my" value`);
		}
		const aliases = Array.isArray(t.aliases) ? t.aliases.map(String).filter(Boolean) : undefined;
		terms.push({
			en: String(t.en),
			aliases,
			my: t.my ? String(t.my) : undefined,
			handling: handling as TermHandling,
			note: t.note ? String(t.note) : undefined,
		});
	}
	const phrases: FixedPhrase[] = [];
	for (const p of data.fixed_phrases ?? []) {
		if (p?.en && p?.my) phrases.push({ en: String(p.en), my: String(p.my) });
	}
	return { terms, phrases };
}

/** config/glossary.yml (global) + courses/<slug>/glossary.yml (course-specific, wins on the same "en"). */
export function loadGlossary(slug: string): GlossaryTerm[] {
	const merged = new Map<string, GlossaryTerm>();
	for (const t of readGlossaryFile(path.join(CONFIG_DIR, 'glossary.yml')).terms) {
		merged.set(t.en.toLowerCase(), t);
	}
	for (const t of readGlossaryFile(path.join(courseDirs(slug).root, 'glossary.yml')).terms) {
		merged.set(t.en.toLowerCase(), t);
	}
	return [...merged.values()];
}

export function loadFixedPhrases(slug: string): FixedPhrase[] {
	const merged = new Map<string, FixedPhrase>();
	for (const p of readGlossaryFile(path.join(CONFIG_DIR, 'glossary.yml')).phrases) {
		merged.set(p.en.toLowerCase(), p);
	}
	for (const p of readGlossaryFile(path.join(courseDirs(slug).root, 'glossary.yml')).phrases) {
		merged.set(p.en.toLowerCase(), p);
	}
	return [...merged.values()];
}

/** Matches English term or aliases (plus simple plurals) without false-matching inside hyphenated compounds. */
export function termRegex(en: string, aliases?: string[]): RegExp {
	const all = [en, ...(aliases ?? [])].sort((a, b) => b.length - a.length);
	const group = all.map((f) => `${escapeRe(f)}(?:s|es)?`).join('|');
	return new RegExp(`(?<![A-Za-z-])(?:${group})(?![A-Za-z-])`, 'gi');
}

/** Course glossary files: glossary.yml (machine) is the source of truth, glossary.md is generated for reading. */
export function courseGlossaryPaths(slug: string) {
	const root = courseDirs(slug).root;
	return {
		draft: path.join(root, 'glossary.draft.yml'),
		yml: path.join(root, 'glossary.yml'),
		md: path.join(root, 'glossary.md'),
		lock: path.join(root, 'glossary.lock.json'),
		globalYml: path.join(CONFIG_DIR, 'glossary.yml'),
	};
}

const fileHash = (file: string): string => (fs.existsSync(file) ? sha256(fs.readFileSync(file, 'utf8')) : '');

export function computeGlossaryHashes(slug: string): { course: string; global: string } {
	const p = courseGlossaryPaths(slug);
	return { course: fileHash(p.yml), global: fileHash(p.globalYml) };
}

/** Is the course glossary frozen (built with `npm run glossary:finalize`) and unchanged since? */
export function checkGlossaryFrozen(slug: string): { ok: boolean; message: string } {
	const p = courseGlossaryPaths(slug);
	if (!fs.existsSync(p.lock)) {
		return {
			ok: false,
			message: `no frozen course glossary yet - build it first: npm run glossary:prompt -- --course ${slug}  (then glossary:finalize)`,
		};
	}
	const lock = JSON.parse(fs.readFileSync(p.lock, 'utf8')) as { course?: string; global?: string };
	const now = computeGlossaryHashes(slug);
	if (lock.course !== now.course) return { ok: false, message: 'glossary.yml changed after it was frozen - re-run: npm run glossary:finalize' };
	if (lock.global !== now.global) return { ok: false, message: 'config/glossary.yml changed after the course glossary was frozen - review, then re-run glossary:finalize' };
	return { ok: true, message: 'course glossary is frozen' };
}
