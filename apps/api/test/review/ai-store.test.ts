// AI score decisions (#65) end to end against the local dev database: the
// daily review asks a stubbed Mistral once, stores the decisions, and the
// next load reuses them without asking. Skipped when the database isn't
// running (`pnpm db:up`). Rows are for a throwaway user.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const {
	calendarEventKinds,
	calendarEvents,
	db,
	eq,
	goalMatchDecisions,
	goals,
	sql,
	transactions,
	user,
	userSettings,
} = await import("@moosa/db");
const { getDailyReview } = await import("../../src/lib/review/service");
const { EXCEPTION_TASK } = await import("../../src/lib/review/exception-ai");
const { GOAL_MATCH_TASK } = await import("../../src/lib/review/goal-ai");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-ai-decide-${randomUUID()}`;
const daysAgo = (n: number) =>
	new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const DAY = daysAgo(2);

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "AI decide test", email: `${ME}@example.test` });
	const rows: (typeof transactions.$inferInsert)[] = [];
	for (let i = 2; i <= 40; i++) {
		const at = new Date(`${daysAgo(i)}T12:00:00Z`);
		rows.push({
			userId: ME,
			amount: "2400",
			currency: "HUF",
			merchantRaw: "LIDL",
			merchantName: "Lidl",
			category: "groceries",
			occurredAt: at,
			source: "import",
		});
		if (i % 5 === 0)
			rows.push({
				userId: ME,
				amount: "1200",
				currency: "HUF",
				merchantRaw: "HELL ENERGY SHOP 4411",
				merchantName: null,
				category: null,
				occurredAt: new Date(`${daysAgo(i)}T18:00:00Z`),
				source: "import",
			});
	}
	await db.insert(transactions).values(rows);
	await db.insert(goals).values({
		userId: ME,
		type: "limit",
		originalWords: "less junk food",
		details: {
			subject: "junk food",
			cap: { amount: "8000", currency: "HUF" },
			period: "week",
		},
	});
	await db.insert(calendarEvents).values({
		userId: ME,
		kind: "class",
		title: "Anna's 21st",
		startsAt: new Date(`${DAY}T17:00:00Z`),
		endsAt: new Date(`${DAY}T21:00:00Z`),
		source: "test",
	});
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

test("the review asks once, stores the decisions and reuses them", {
	skip,
}, async () => {
	const realFetch = globalThis.fetch;
	const realKey = process.env.MISTRAL_API_KEY;
	const calls: { task: string; input: Record<string, unknown> }[] = [];
	process.env.MISTRAL_API_KEY = "test-key";
	globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
		const body = JSON.parse(String(init?.body)) as {
			messages: { role: string; content: string }[];
		};
		const system = body.messages[0]?.content ?? "";
		const input = JSON.parse(body.messages[1]?.content ?? "{}") as Record<
			string,
			unknown
		>;
		let content: unknown = { insight: "A calm day. Try tomorrow: the same." };
		if (system.includes(GOAL_MATCH_TASK)) {
			calls.push({ task: "goals", input });
			content = {
				decisions: (
					input.purchases as { ref: string; goals: string[] }[]
				).flatMap((p) =>
					p.goals.map((g) => ({
						purchase: p.ref,
						goal: g,
						counts: true,
						side: "none",
					})),
				),
			};
		} else if (system.includes(EXCEPTION_TASK)) {
			calls.push({ task: "events", input });
			content = {
				events: (input.titles as { ref: string }[]).map((t) => ({
					ref: t.ref,
					kind: "birthday",
				})),
			};
		}
		return new Response(
			JSON.stringify({
				choices: [{ message: { content: JSON.stringify(content) } }],
			}),
			{ status: 200 },
		);
	}) as typeof fetch;
	try {
		const first = await getDailyReview(ME, DAY);
		assert.deepEqual(calls.map((c) => c.task).sort(), ["events", "goals"]);
		const goalCall = JSON.stringify(calls.find((c) => c.task === "goals"));
		assert.ok(goalCall.includes("HELL ENERGY SHOP"));
		assert.ok(!goalCall.includes("4411"), "no statement numbers");
		assert.ok(!goalCall.includes("Lidl"), "groceries are clear for junk food");
		assert.deepEqual(calls.find((c) => c.task === "events")?.input, {
			titles: [{ ref: "e1", title: "Anna's 21st" }],
		});

		const matches = await db
			.select()
			.from(goalMatchDecisions)
			.where(eq(goalMatchDecisions.userId, ME));
		assert.equal(matches.length, 8);
		assert.ok(matches.every((m) => m.counts));
		const kinds = await db
			.select()
			.from(calendarEventKinds)
			.where(eq(calendarEventKinds.userId, ME));
		assert.deepEqual(
			kinds.map((k) => k.kind),
			["birthday"],
		);

		const second = await getDailyReview(ME, DAY);
		assert.equal(calls.length, 2, "nothing asked again");
		assert.equal(second.cache, "hit");
		assert.equal(second.body.score, first.body.score);

		// Both switches off: rules only, nothing asked, a different review.
		await db
			.insert(userSettings)
			.values({
				userId: ME,
				aiUsesPurchaseDetails: false,
				aiUsesCalendar: false,
			})
			.onConflictDoNothing();
		const off = await getDailyReview(ME, DAY);
		assert.equal(calls.length, 2);
		assert.equal(off.cache, "miss");

		// The event is gone: its stored kind goes on the next load with the switch on.
		await db
			.update(userSettings)
			.set({ aiUsesCalendar: true })
			.where(eq(userSettings.userId, ME));
		await db.delete(calendarEvents).where(eq(calendarEvents.userId, ME));
		await getDailyReview(ME, DAY);
		assert.equal(
			(
				await db
					.select()
					.from(calendarEventKinds)
					.where(eq(calendarEventKinds.userId, ME))
			).length,
			0,
		);
	} finally {
		globalThis.fetch = realFetch;
		if (realKey === undefined) delete process.env.MISTRAL_API_KEY;
		else process.env.MISTRAL_API_KEY = realKey;
	}
});
