// LLM seam for layouts no rule recognises. The LLM only names columns; the
// parsing itself stays plain code. Privacy (PRD §9.2): only the header names
// and at most 3 anonymised sample rows ever leave the server.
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
): Promise<Mapping | null> {
	try {
		const result = await mapper.mapHeaders(
			headers.map((h) => h.slice(0, 60)),
			anonymiseSample(rows),
		);
		if (!result) return null;
		const mapping = { ...result, layout: "llm", headerRow };
		return isValidMapping(mapping, headers.length) ? mapping : null;
	} catch {
		return null;
	}
}
