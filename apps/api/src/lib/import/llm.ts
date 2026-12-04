// LLM seam for layouts no rule recognises. The LLM only names columns; the
// parsing itself stays plain code. Privacy (PRD §9.2): only the header names
// and at most 3 anonymised sample rows ever leave the server.
import { z } from "zod";
import { askOrNull, type SeamDeps } from "../llm-seam";
import { isValidMapping, type Mapping } from "./layout";
import { parseAmount, parseDate } from "./values";

export interface HeaderMapper {
	mapHeaders(
		headers: string[],
		sampleRows: string[][],
	): Promise<Mapping | null>;
}

/**
 * Used until the team's LLM client (issue #7) is merged: unknown layouts get
 * the friendly "we could not read this file" error instead.
 */
export const noopHeaderMapper: HeaderMapper = {
	mapHeaders: async () => null,
};

export const MAX_LLM_SAMPLE_ROWS = 3;
/** Overall wait for the mapper; the upload then gets the friendly error. */
export const HEADER_MAPPER_TIMEOUT_MS = 5000;

const column = z.string().nullable();
export const headerMappingSchema = z.object({
	date: z.string(),
	time: column,
	amount: column,
	debit: column,
	credit: column,
	currency: column,
	description: z.array(z.string()),
	type: column,
	status: column,
});
export type HeaderNames = z.infer<typeof headerMappingSchema>;

export const HEADER_TASK = [
	"Map the columns of a bank statement CSV to Moosa's transaction fields.",
	"Input: headers (the exact column names) and up to 3 sample rows. In the samples every letter is replaced by x or X and most digits by 0 or 9, so they show each column's format only.",
	"For every field return the exact header name, copied character for character from headers, or null when no column fits. Never invent or translate a header name.",
	"date: the transaction or booking date column (required). time: a separate time column, if any.",
	"amount: one signed amount column. If the file has separate money-out and money-in columns, set debit (money out) and credit (money in) instead and amount null.",
	"currency: the currency code column. description: 1 to 3 columns naming the merchant, partner or description, most useful first. type: the transaction type column. status: the row status column (completed, pending).",
	'If the file is not a list of transactions, return date "" and description [].',
].join("\n");

/**
 * Turns the model's header names into column indexes. Strict: every name
 * must equal exactly one header, no column may serve two fields, and the
 * date/amount columns must hold dates/amounts in the (anonymised) samples.
 */
export function namesToMapping(
	names: HeaderNames,
	headers: string[],
	sampleRows: string[][],
): Mapping | null {
	const index = (name: string | null): number | undefined | false => {
		if (name === null) return undefined;
		const hits = headers.flatMap((h, i) => (h === name ? [i] : []));
		return hits.length === 1 ? hits[0] : false;
	};
	const fields = {
		date: index(names.date),
		time: index(names.time),
		amount: index(names.amount),
		debit: index(names.debit),
		credit: index(names.credit),
		currency: index(names.currency),
		type: index(names.type),
		status: index(names.status),
	};
	const description = names.description.slice(0, 3).map(index);
	const all = [...Object.values(fields), ...description];
	if (all.includes(false)) return null;
	const used = all.filter((c): c is number => typeof c === "number");
	if (new Set(used).size !== used.length) return null;
	const { date, ...rest } = fields as Record<string, number | undefined>;
	if (date === undefined) return null;
	const mapping: Mapping = {
		layout: "llm",
		headerRow: 0,
		date,
		...rest,
		description: description as number[],
	};
	if (!isValidMapping(mapping, headers.length)) return null;
	if (sampleRows.length) {
		const some = (col: number | undefined, ok: (v: string) => unknown) =>
			col === undefined || sampleRows.some((r) => ok((r[col] ?? "").trim()));
		const money = (v: string) => v === "" || parseAmount(v);
		if (!some(date, parseDate)) return null;
		if (mapping.amount !== undefined && !some(mapping.amount, parseAmount))
			return null;
		if (!some(mapping.debit, money) || !some(mapping.credit, money))
			return null;
	}
	return mapping;
}

/** The real mapper, on the shared client. Null means "unknown layout". */
export function makeLlmHeaderMapper(deps: SeamDeps = {}): HeaderMapper {
	return {
		mapHeaders: async (headers, sampleRows) => {
			const names = await askOrNull(
				{
					task: HEADER_TASK,
					input: { headers, sampleRows },
					schema: headerMappingSchema,
				},
				deps,
			);
			return names ? namesToMapping(names, headers, sampleRows) : null;
		},
	};
}

export const llmHeaderMapper: HeaderMapper = makeLlmHeaderMapper();

/**
 * Keeps the *shape* of each cell and drops its content: dates and amounts
 * keep their format (the LLM needs it), every letter becomes x/X and every
 * other digit becomes 0, so names, merchants, IBANs and card numbers are gone.
 */
export function anonymiseCell(cell: string): string {
	if (parseDate(cell)) return cell.replace(/\d/g, (d, i) => (i < 4 ? d : "1"));
	if (parseAmount(cell) && cell.replace(/\D/g, "").length <= 9)
		return cell.replace(/\d/g, "9");
	return cell
		.replace(/\p{Lu}/gu, "X")
		.replace(/\p{Ll}/gu, "x")
		.replace(/\d/g, "0");
}

export function anonymiseSample(rows: string[][]): string[][] {
	return rows.slice(0, MAX_LLM_SAMPLE_ROWS).map((r) => r.map(anonymiseCell));
}

/** Calls the mapper with safe inputs only and validates what comes back. */
export async function mapWithLlm(
	mapper: HeaderMapper,
	headers: string[],
	rows: string[][],
	headerRow: number,
	timeoutMs = HEADER_MAPPER_TIMEOUT_MS,
): Promise<Mapping | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const result = await Promise.race([
			mapper.mapHeaders(
				headers.map((h) => h.slice(0, 60)),
				anonymiseSample(rows),
			),
			new Promise<null>((resolve) => {
				timer = setTimeout(() => resolve(null), timeoutMs);
			}),
		]);
		if (!result) return null;
		const mapping = { ...result, layout: "llm", headerRow };
		return isValidMapping(mapping, headers.length) ? mapping : null;
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}
