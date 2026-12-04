// Minimal CSV reader for bank exports. No dependency: banks produce a small,
// predictable subset of CSV (RFC 4180 quoting, `,` `;` or tab, CRLF or LF).

/** Bytes -> text. UTF-8 (with or without BOM) first, else Windows-1250 (Hungarian banks). */
export function decodeBytes(bytes: Uint8Array): string {
	let start = 0;
	if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start = 3;
	if (bytes[0] === 0xff && bytes[1] === 0xfe)
		return new TextDecoder("utf-16le").decode(bytes.subarray(2));
	if (bytes[0] === 0xfe && bytes[1] === 0xff)
		return new TextDecoder("utf-16be").decode(bytes.subarray(2));
	const body = bytes.subarray(start);
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(body);
	} catch {
		return new TextDecoder("windows-1250").decode(body);
	}
}

export const stripBom = (text: string) =>
	text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

const DELIMITERS = [",", ";", "\t", "|"] as const;
export type Delimiter = (typeof DELIMITERS)[number];

/** Splits text into records, honouring quotes (which may contain newlines). */
export function parseCsv(text: string, delimiter: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = "";
	let quoted = false;
	let i = 0;
	const src = stripBom(text);
	while (i < src.length) {
		const ch = src[i] as string;
		if (quoted) {
			if (ch === '"') {
				if (src[i + 1] === '"') {
					field += '"';
					i += 2;
					continue;
				}
				quoted = false;
				i++;
				continue;
			}
			field += ch;
			i++;
			continue;
		}
		if (ch === '"' && field.trim() === "") {
			quoted = true;
			field = "";
			i++;
			continue;
		}
		if (ch === delimiter) {
			row.push(field);
			field = "";
			i++;
			continue;
		}
		if (ch === "\r" || ch === "\n") {
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
			i += ch === "\r" && src[i + 1] === "\n" ? 2 : 1;
			continue;
		}
		field += ch;
		i++;
	}
	if (field !== "" || row.length) {
		row.push(field);
		rows.push(row);
	}
	return rows
		.map((r) => r.map((f) => f.trim()))
		.filter((r) => r.some((f) => f !== ""));
}

/**
 * Picks the delimiter that splits the first lines into the most columns, as
 * consistently as possible. Returns null when nothing splits the text.
 */
export function detectDelimiter(text: string): Delimiter | null {
	const sample = stripBom(text).split(/\r?\n/).filter(Boolean).slice(0, 20);
	let best: { d: Delimiter; score: number } | null = null;
	for (const d of DELIMITERS) {
		const counts = parseCsv(sample.join("\n"), d).map((r) => r.length);
		// The most common width wins, so a preamble line ("Account: ...") does not matter.
		const freq = new Map<number, number>();
		for (const c of counts) if (c >= 2) freq.set(c, (freq.get(c) ?? 0) + 1);
		const [width, seen] = [...freq.entries()].sort(
			(a, b) => b[1] - a[1] || b[0] - a[0],
		)[0] ?? [0, 0];
		if (width < 2) continue;
		const score = width * (seen / counts.length) ** 2;
		if (!best || score > best.score) best = { d, score };
	}
	return best?.d ?? null;
}
