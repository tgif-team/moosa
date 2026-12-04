// File -> purchases. Pure apart from the optional LLM header mapper.
import { IMPORT_LIMITS, type ImportError } from "@moosa/shared";
import { decodeBytes, detectDelimiter, parseCsv } from "./csv";
import { detectLayout, guessHeaderRow, type Mapping } from "./layout";
import { type HeaderMapper, mapWithLlm, noopHeaderMapper } from "./llm";
import { type Normalised, normalise } from "./normalise";

export type AnalyseResult =
	| ({ ok: true; layout: string } & Normalised)
	| { ok: false; code: ImportError["code"]; error: string };

const fail = (code: ImportError["code"], error: string): AnalyseResult => ({
	ok: false,
	code,
	error,
});

export const MESSAGES = {
	empty:
		"This file looks empty. Export your transactions again and pick the CSV option.",
	too_large:
		"This file is too big for us (the limit is 2 MB). Try exporting a shorter period, for example the last 3 months.",
	too_many_rows:
		"This file has too many rows for us (the limit is 20,000). Try exporting a shorter period, for example the last 3 months.",
	not_csv:
		"We could not read this as a spreadsheet file. Please upload the CSV export from your bank's app or website (not a PDF or Excel file).",
	unknown_layout:
		"We could not find the date, amount and description columns in this file. Exports from Revolut and OTP work best; other banks' CSV exports with a header row usually work too.",
	no_purchases:
		"We read the file but found no purchases in it. Check that it covers the account you pay with and a period with card payments.",
} as const;

/** Rough check for binary formats people may pick by mistake (PDF, XLSX, images). */
function looksBinary(text: string) {
	if (text.startsWith("%PDF") || text.startsWith("PK\u0003\u0004")) return true;
	const sample = text.slice(0, 2000);
	let control = 0;
	for (let i = 0; i < sample.length; i++) {
		const code = sample.charCodeAt(i);
		if (code < 9 || (code > 13 && code < 32)) control++;
	}
	return control > sample.length * 0.01;
}

export function decodeUpload(upload: {
	content?: string;
	contentBase64?: string;
}) {
	if (upload.content !== undefined)
		return {
			text: upload.content,
			bytes: new TextEncoder().encode(upload.content).length,
		};
	const bytes = Buffer.from(upload.contentBase64 ?? "", "base64");
	return { text: decodeBytes(bytes), bytes: bytes.length };
}

export async function analyseCsv(
	text: string,
	options: { bytes?: number; mapper?: HeaderMapper } = {},
): Promise<AnalyseResult> {
	const bytes = options.bytes ?? text.length;
	if (bytes > IMPORT_LIMITS.maxBytes)
		return fail("too_large", MESSAGES.too_large);
	if (!text.trim()) return fail("empty", MESSAGES.empty);
	if (looksBinary(text)) return fail("not_csv", MESSAGES.not_csv);
	const delimiter = detectDelimiter(text);
	if (!delimiter) return fail("not_csv", MESSAGES.not_csv);
	const records = parseCsv(text, delimiter);
	if (records.length < 2)
		// A lone header row is an empty export; a lone line of prose is not a CSV.
		return records[0] && detectLayout(records)
			? fail("empty", MESSAGES.empty)
			: fail("not_csv", MESSAGES.not_csv);
	if (records.length > IMPORT_LIMITS.maxRows + 10)
		return fail("too_many_rows", MESSAGES.too_many_rows);

	let mapping: Mapping | null = detectLayout(records);
	if (!mapping) {
		const headerRow = guessHeaderRow(records);
		if (headerRow >= 0)
			mapping = await mapWithLlm(
				options.mapper ?? noopHeaderMapper,
				records[headerRow] as string[],
				records.slice(headerRow + 1),
				headerRow,
			);
	}
	if (!mapping) return fail("unknown_layout", MESSAGES.unknown_layout);

	const result = normalise(records, mapping);
	if (!result.candidates.length)
		return fail("no_purchases", MESSAGES.no_purchases);
	return { ok: true, layout: mapping.layout, ...result };
}
