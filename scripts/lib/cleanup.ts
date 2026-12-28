/**
 * Deterministic clean-up of scraped Markdown, driven by the optional `cleanup:` block of course.yml.
 * Used by convert (new scrapes) and by `npm run clean:source` (existing 01-source files).
 *
 *   cleanup:
 *     titleStrip:   [regex]   removed from the chapter title / H1 (case-insensitive)
 *     dropBlocks:   [regex]   multi-line regex (flags "gm"); every match is deleted
 *     dropSections: [regex]   matched against a heading line; the heading and everything under it
 *                             (until the next heading of the same or higher level) is deleted
 *     dropLines:    [regex]   a whole line matching ^(?:regex)$ is deleted
 *
 * Section/line rules never touch fenced code blocks. Block rules run on the whole text first.
 */

export interface CleanupConfig {
	titleStrip: string[];
	dropBlocks: string[];
	dropSections: string[];
	dropLines: string[];
}

export const EMPTY_CLEANUP: CleanupConfig = { titleStrip: [], dropBlocks: [], dropSections: [], dropLines: [] };

export interface CleanupStats {
	blocks: number;
	sections: number;
	lines: number;
}

export function parseCleanupConfig(raw: unknown, file = 'course.yml'): CleanupConfig {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const r: any = raw ?? {};
	const list = (k: string): string[] => {
		const v = r[k];
		if (v === undefined || v === null) return [];
		if (!Array.isArray(v)) throw new Error(`${file}: cleanup.${k} must be a list of regex strings`);
		return v.map(String);
	};
	const cfg: CleanupConfig = {
		titleStrip: list('titleStrip'),
		dropBlocks: list('dropBlocks'),
		dropSections: list('dropSections'),
		dropLines: list('dropLines'),
	};
	for (const [key, patterns] of Object.entries(cfg) as [keyof CleanupConfig, string[]][]) {
		for (const p of patterns) {
			try {
				new RegExp(p, key === 'dropBlocks' ? 'gm' : 'i');
			} catch (e) {
				throw new Error(`${file}: cleanup.${key} has an invalid regex ${JSON.stringify(p)}: ${(e as Error).message}`);
			}
		}
	}
	return cfg;
}

/** Collapse whitespace and strip site boilerplate that got glued to a title. */
export function cleanTitle(title: string, c: CleanupConfig): string {
	let t = title.replace(/\s+/g, ' ').trim();
	for (const p of c.titleStrip) t = t.replace(new RegExp(p, 'i'), '').trim();
	return t;
}

export function applyCleanup(md: string, c: CleanupConfig): { markdown: string; stats: CleanupStats } {
	const stats: CleanupStats = { blocks: 0, sections: 0, lines: 0 };
	let text = md.replace(/\r\n/g, '\n');

	for (const p of c.dropBlocks) {
		text = text.replace(new RegExp(p, 'gm'), () => {
			stats.blocks++;
			return '';
		});
	}

	const sectionRes = c.dropSections.map((p) => new RegExp(p, 'i'));
	const lineRes = c.dropLines.map((p) => new RegExp(`^(?:${p})$`, 'i'));

	const out: string[] = [];
	let fence = '';
	let skipLevel = 0;

	for (const line of text.split('\n')) {
		if (fence) {
			if (!skipLevel) out.push(line);
			const close = line.match(/^\s*(`{3,}|~{3,})\s*$/);
			if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = '';
			continue;
		}
		const open = line.match(/^\s*(`{3,}|~{3,})/);
		if (open) {
			fence = open[1];
			if (!skipLevel) out.push(line);
			continue;
		}
		const h = line.match(/^(#{1,6})\s+\S/);
		if (h) {
			const level = h[1].length;
			if (skipLevel && level <= skipLevel) skipLevel = 0;
			if (!skipLevel && sectionRes.some((re) => re.test(line))) {
				skipLevel = level;
				stats.sections++;
				continue;
			}
		}
		if (skipLevel) continue;
		if (lineRes.some((re) => re.test(line.trim()))) {
			stats.lines++;
			continue;
		}
		out.push(line);
	}

	const markdown = out.join('\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
	return { markdown, stats };
}
