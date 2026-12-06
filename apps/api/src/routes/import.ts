import { createHash } from "node:crypto";
import { zValidator } from "@hono/zod-validator";
import {
	db,
	importRuns,
	moneyIn,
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
import { applyNames, categoriseStored } from "../lib/categorise/resolve";
import { fillSharedLater } from "../lib/categorise/shared";
import { analyseCsv, decodeUpload, MESSAGES } from "../lib/import";
import { dedupe } from "../lib/import/dedupe";
import { history, userSummary } from "../lib/import/history";
import { llmHeaderMapper } from "../lib/import/llm";
import { buildSummary } from "../lib/import/summary";
import { applyLabels } from "../lib/money/store";
import { refreshLater } from "../lib/moosa/refresh";

const userId = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

const bad = (code: ImportError["code"], error: string): ImportError => ({
	code,
	error,
});

// Unknown layouts ask the shared LLM client (#7); in mock mode it returns null.
const headerMapper = llmHeaderMapper;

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

			let incomesStored = 0;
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
				// Money in (#199): same file again adds nothing (refHash is unique).
				const seen = new Map<string, number>();
				const incomeRows = analysed.incomes.map((i) => {
					const base = `csv|${i.day}|${i.amount}|${i.currency}|${i.payerKey}`;
					const nth = seen.get(base) ?? 0;
					seen.set(base, nth + 1);
					return {
						userId: me,
						accountId: null,
						importRunId: run?.id ?? null,
						refHash: createHash("sha256")
							.update(`${base}|${nth}`)
							.digest("hex"),
						amount: i.amount,
						currency: i.currency,
						payerName: i.payerName,
						payerKey: i.payerKey,
						category: i.category,
						occurredAt: i.occurredAt,
					};
				});
				for (let i = 0; i < incomeRows.length; i += CHUNK) {
					const stored = await tx
						.insert(moneyIn)
						.values(incomeRows.slice(i, i + CHUNK))
						.onConflictDoNothing()
						.returning({ id: moneyIn.id });
					incomesStored += stored.length;
				}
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
			if (incomesStored > 0)
				await applyLabels(me).catch((e) =>
					console.warn("applying labels after import failed", e),
				);
			await categoriseStored(me).catch((e) =>
				console.warn("categorising after import failed", e),
			);
			await applyNames(me).catch((e) =>
				console.warn("naming after import failed", e),
			);
			if (fresh.length > 0) {
				refreshLater(me);
				fillSharedLater(me);
			}
			return c.json(result, 201);
		},
	)
	.get("/summary", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		return c.json(await userSummary(me));
	});
