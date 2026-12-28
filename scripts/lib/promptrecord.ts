import fs from 'node:fs';
import path from 'node:path';

/**
 * `npm run prompt` records which source hash each prompt was built from, so `finalize` can tell
 * when the source changed between prompting and finalizing (instead of stamping the current hash).
 */
export function writePromptRecord(reportsDir: string, id: string, sourceHash: string): void {
	fs.mkdirSync(reportsDir, { recursive: true });
	const rec = { id, sourceHash, createdAt: new Date().toISOString() };
	fs.writeFileSync(path.join(reportsDir, `${id}.prompt-meta.json`), JSON.stringify(rec, null, 2) + '\n');
}

export function readPromptRecord(reportsDir: string, id: string): string | null {
	for (const name of [`${id}.prompt-meta.json`, `${id}.placeholders.json`]) {
		const file = path.join(reportsDir, name);
		if (!fs.existsSync(file)) continue;
		try {
			const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { sourceHash?: string };
			if (data.sourceHash && data.sourceHash !== 'unknown') return data.sourceHash;
		} catch {
			/* try the next file */
		}
	}
	return null;
}
