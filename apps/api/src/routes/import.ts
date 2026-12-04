import { zValidator } from "@hono/zod-validator";
import {
	db,
	importRuns,
	transactionFlags,
	transactions as transactionsTable,
} from "@moosa/db";
import {
	type ImportError,
	type ImportResult,
	importQuerySchema,
	importUploadSchema,
} from "@moosa/shared";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { auth } from "../auth";
import { analyseCsv, decodeUpload, MESSAGES } from "../lib/import";
import { dedupe } from "../lib/import/dedupe";
import { llmHeaderMapper } from "../lib/import/llm";
import { FIXED_CATEGORIES } from "../lib/import/normalise";
import { buildSummary } from "../lib/import/summary";

const userId = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

const bad = (code: ImportError["code"], error: string): ImportError => ({
	code,
	error,
});

// Unknown layouts ask the shared LLM client (#7); in mock mode it returns null.
const headerMapper = llmHeaderMapper;

/** The user's stored purchases with their flags, oldest first. */
async function history(me: string) {
	const rows = await db.query.transactions.findMany({
		where: (t, { eq }) => eq(t.userId, me),
		orderBy: (t, { asc }) => asc(t.occurredAt),
	});
	const flags = rows.length
		? await db.query.transactionFlags.findMany({
				where: (f, { inArray }) =>
					inArray(
						f.transactionId,
						rows.map((r) => r.id),
					),
			})
		: [];
	const byId = new Map(flags.map((f) => [f.transactionId, f]));
	return rows.map((t) => {
		const f = byId.get(t.id);
		return {
			...t,
			dateOnly: f?.dateOnly ?? false,
			fixedCost:
				(f?.fixedCost ?? false) || FIXED_CATEGORIES.has(t.category ?? ""),
		};
	});
}

async function coveredPeriods(me: string) {
	const runs = await db.query.importRuns.findMany({
		where: (r, { eq }) => eq(r.userId, me),
	});
	return runs.flatMap((r) =>
		r.periodFrom && r.periodTo ? [{ from: r.periodFrom, to: r.periodTo }] : [],
	);
}

const CHUNK = 1000;

export const importer = new Hono()
	.onError((err, c) => {
		// A broken request body (e.g. invalid JSON) is the client's: friendly 400.
		if (err instanceof HTTPException && err.status < 500)
			return c.json(
				bad(
					"bad_request",
					"Please choose a CSV file exported from your bank and try again.",
				),
				400,
			);
		// Anything else is ours: log it, never send a stack trace.
		console.error("import failed", err);
		return c.json(
			{
				error:
					"Something went wrong on our side. Please try again in a minute.",
			},
			500,
		);
	})
	.post(
		"/transactions",
		bodyLimit({
			maxSize: 3 * 1024 * 1024,
			onError: (c) => c.json(bad("too_large", MESSAGES.too_large), 400),
		}),
		zValidator("query", importQuerySchema),
		zValidator("json", importUploadSchema, (result, c) => {
			if (!result.success)
				return c.json(
					bad(
						"bad_request",
						"Please choose a CSV file exported from your bank and try again.",
					),
					400,
				);
		}),
		async (c) => {
			const me = await userId(c.req.raw.headers);
			if (!me) return c.json({ error: "Unauthorized" }, 401);
			const { dryRun } = c.req.valid("query");
			const { text, bytes } = decodeUpload(c.req.valid("json"));
			const analysed = await analyseCsv(text, { bytes, mapper: headerMapper });
			if (!analysed.ok) return c.json(bad(analysed.code, analysed.error), 400);

			const existing = await history(me);
			const { fresh, duplicates } = dedupe(analysed.candidates, existing);
			const result: ImportResult = {
				dryRun,
				layout: analysed.layout,
				imported: fresh.length,
				duplicates,
				skipped: analysed.skipped,
				period: analysed.period,
				// What the file shows: the "here is what we found" screen.
				summary: buildSummary(
					analysed.candidates,
					analysed.period ? [analysed.period] : [],
				),
			};
			if (dryRun) return c.json(result, 200);

			await db.transaction(async (tx) => {
				const [run] = await tx
					.insert(importRuns)
					.values({
						userId: me,
						layout: analysed.layout,
						periodFrom: analysed.period?.from ?? null,
						periodTo: analysed.period?.to ?? null,
						imported: fresh.length,
						duplicates,
						skipped: analysed.skipped,
					})
					.returning({ id: importRuns.id });
				for (let i = 0; i < fresh.length; i += CHUNK) {
					const batch = fresh.slice(i, i + CHUNK);
					const inserted = await tx
						.insert(transactionsTable)
						.values(
							batch.map((t) => ({
								userId: me,
								amount: t.amount,
								currency: t.currency,
								merchantRaw: t.merchantRaw,
								merchantName: t.merchantName,
								category: t.category,
								occurredAt: t.occurredAt,
								source: "import" as const,
							})),
						)
						.returning({ id: transactionsTable.id });
					await tx.insert(transactionFlags).values(
						inserted.map((row, j) => ({
							transactionId: row.id,
							fixedCost: batch[j]?.fixedCost ?? false,
							dateOnly: batch[j]?.dateOnly ?? false,
							importRunId: run?.id ?? null,
						})),
					);
				}
			});
			return c.json(result, 201);
		},
	)
	.get("/summary", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const [rows, periods] = await Promise.all([
			history(me),
			coveredPeriods(me),
		]);
		return c.json(buildSummary(rows, periods));
	});
