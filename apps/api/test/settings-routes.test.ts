// "Let the AI read your purchase details" (#46) against the local dev
// database: the settings route, and what the habits and the daily review send
// to the AI with the setting on and off. The AI is faked (a fake `ask` for
// habits, a stubbed `fetch` for the review's Mistral call). Skipped when the
// database isn't running (`pnpm db:up`). Rows are for a throwaway user.
//   pnpm --filter @moosa/api exec tsx --test test/settings-routes.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
	NOTICED_HABIT_LIMITS,
	type NoticedHabitsResponse,
	type PrivacySettings,
} from "@moosa/shared";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, sql, transactions, user } = await import("@moosa/db");
const { settingsRouter } = await import("../src/routes/settings");
const { habitsRouter } = await import("../src/routes/habits");
const { answerHabit } = await import("../src/lib/habits/store");
const { getDailyReview } = await import("../src/lib/review/service");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-settings-${randomUUID()}`;
const signedIn = async () => ME;

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Settings test", email: `${ME}@example.test` });
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

const settings = settingsRouter({ userId: signedIn });
const setAi = async (on: boolean) => {
	const res = await settings.request("/privacy", {
		method: "PUT",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ aiUsesPurchaseDetails: on }),
	});
	assert.equal(res.status, 200);
	return (await res.json()) as PrivacySettings;
};

const daysAgo = (n: number) =>
	new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

async function seedSixWeeks() {
	const rows: (typeof transactions.$inferInsert)[] = [];
	for (let i = 1; i <= 42; i++) {
		const day = daysAgo(i);
		const at = new Date(`${day}T12:00:00Z`);
		if (new Date(`${day}T12:00:00Z`).getUTCDay() === 0)
			rows.push({
				userId: ME,
				amount: "6500",
				currency: "HUF",
				merchantRaw: "WOLT HU12 1177 3016",
				merchantName: "Wolt",
				category: "delivery",
				occurredAt: at,
				source: "import",
			});
		if (i % 2 === 0)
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
	}
	await db.insert(transactions).values(rows);
}

test("settings: signed out, default on, saved, bad body", {
	skip,
}, async () => {
	const out = settingsRouter({ userId: async () => null });
	assert.equal((await out.request("/privacy")).status, 401);

	const both = (purchases: boolean, calendar: boolean) => ({
		aiUsesPurchaseDetails: purchases,
		aiUsesCalendar: calendar,
	});
	const first = await settings.request("/privacy");
	assert.equal(first.status, 200);
	assert.deepEqual(await first.json(), both(true, true));

	assert.deepEqual(await setAi(false), both(false, true));
	assert.deepEqual(await (await settings.request("/privacy")).json(), {
		...both(false, true),
	});
	assert.deepEqual(await setAi(true), both(true, true));

	// The calendar switch on its own leaves the purchases switch alone.
	const put = (body: unknown) =>
		settings.request("/privacy", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
	const cal = await put({ aiUsesCalendar: false });
	assert.equal(cal.status, 200);
	assert.deepEqual(await cal.json(), both(true, false));
	assert.deepEqual(
		await (await put({ aiUsesCalendar: true })).json(),
		both(true, true),
	);

	for (const body of [
		{},
		{ aiUsesPurchaseDetails: "no" },
		{ aiUsesCalendar: 1 },
		{ aiUsesPurchaseDetails: false, extra: 1 },
	]) {
		const res = await put(body);
		assert.equal(res.status, 400, JSON.stringify(body));
	}
	assert.deepEqual(
		await (await settings.request("/privacy")).json(),
		both(true, true),
	);
});

test("habits and the review follow the setting", { skip }, async () => {
	await seedSixWeeks();
	const inputs: Record<string, unknown>[] = [];
	const habits = habitsRouter({
		userId: signedIn,
		ask: async (input) => {
			inputs.push(input);
			const facts = input.facts as {
				key: string;
				text: string;
				evidence: string;
			}[];
			return {
				items: facts.slice(0, 3).map((f) => ({ ...f, claim: null })),
			};
		},
	});
	const post = async (q = "") =>
		(await (
			await habits.request(`/noticed${q}`, { method: "POST" })
		).json()) as NoticedHabitsResponse;

	// Off: rule wording, and the AI is not asked.
	await setAi(false);
	const off = await post();
	assert.equal(inputs.length, 0);
	assert.ok(off.items.length > 0);

	// On: the AI gets the facts and the purchases, without statement text.
	await setAi(true);
	const on = await post("?refresh=true");
	assert.equal(inputs.length, 1);
	assert.equal(on.items.length, NOTICED_HABIT_LIMITS.refreshItems);
	const sent = JSON.stringify(inputs[0]);
	assert.ok(sent.includes('"purchases"'));
	assert.ok(sent.includes('"Wolt"'));
	assert.ok(!sent.includes("HU12"), "raw statement text");
	const confirmed = on.items[0];
	assert.ok(confirmed);
	await answerHabit(ME, confirmed.id, "yes");

	// The review: a stubbed Mistral records what it is sent.
	const realFetch = globalThis.fetch;
	const realKey = process.env.MISTRAL_API_KEY;
	const sentToAi: string[] = [];
	process.env.MISTRAL_API_KEY = "test-key";
	globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
		sentToAi.push(String(init?.body ?? ""));
		const content = JSON.stringify({
			insight:
				"A calm day at Lidl. Try tomorrow: let one purchase like Lidl wait a day.",
		});
		return new Response(
			JSON.stringify({ choices: [{ message: { content } }] }),
			{ status: 200 },
		);
	}) as typeof fetch;
	try {
		const day = daysAgo(2);
		await setAi(false);
		const quiet = await getDailyReview(ME, day);
		assert.notEqual(quiet.body.score, null, "the day needs a score");
		assert.equal(sentToAi.length, 0, "off: the AI is not asked");

		await setAi(true);
		const worded = await getDailyReview(ME, day);
		assert.equal(sentToAi.length, 1, "on: the AI words the insight");
		assert.ok(sentToAi[0]?.includes("knownHabits"));
		assert.ok(
			sentToAi[0]?.includes(JSON.stringify(confirmed.text).slice(1, -1)),
		);
		assert.equal(
			worded.body.insight,
			"A calm day at Lidl. Try tomorrow: let one purchase like Lidl wait a day.",
		);

		// Off again: the stored AI wording is not shown.
		await setAi(false);
		const after = await getDailyReview(ME, day);
		assert.notEqual(after.body.insight, worded.body.insight);
		assert.equal(sentToAi.length, 1);

		// On, with one more confirmed habit: worded again, knowing it.
		await setAi(true);
		const another = on.items[1];
		assert.ok(another);
		await answerHabit(ME, another.id, "yes");
		await getDailyReview(ME, day);
		assert.equal(sentToAi.length, 2);
		assert.ok(sentToAi[1]?.includes(JSON.stringify(another.text).slice(1, -1)));
	} finally {
		globalThis.fetch = realFetch;
		if (realKey === undefined) delete process.env.MISTRAL_API_KEY;
		else process.env.MISTRAL_API_KEY = realKey;
		await db.delete(transactions).where(eq(transactions.userId, ME));
	}
});
