// The morning check-in (#66) against the local dev database: the route, the
// score staying the same with and without one, the day's cached insight
// being rewritten after a save, and the sentence never reaching the AI
// (a stubbed `fetch` stands in for Mistral). Skipped when the database
// isn't running (`pnpm db:up`). Rows are for a throwaway user.
//   pnpm --filter @moosa/api exec tsx --test test/checkin-routes.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { CheckinResponse } from "@moosa/shared";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, sql, transactions, user } = await import("@moosa/db");
const { checkinRouter } = await import("../src/routes/checkin");
const { getDailyReview } = await import("../src/lib/review/service");
const { savePrivacySettings } = await import("../src/lib/settings");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-checkin-${randomUUID()}`;
const NOW = new Date("2026-12-05T09:00:00Z");
const routes = checkinRouter({ userId: async () => ME, now: () => NOW });
const SENTENCE = "Deadline at the agency, cried in the tram";

const put = (date: string, body: unknown) =>
	routes.request(`/?date=${date}`, {
		method: "PUT",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
const get = async (date: string) =>
	(await (await routes.request(`/?date=${date}`)).json()) as CheckinResponse;

const daysAgo = (n: number) =>
	new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Check-in test", email: `${ME}@example.test` });
	// Six weeks of purchases, so a past day has a score.
	const rows: (typeof transactions.$inferInsert)[] = [];
	for (let i = 1; i <= 42; i++) {
		const at = new Date(`${daysAgo(i)}T12:00:00Z`);
		rows.push({
			userId: ME,
			amount: i % 3 === 0 ? "6500" : "2400",
			currency: "HUF",
			merchantRaw: i % 3 === 0 ? "WOLT" : "LIDL",
			merchantName: i % 3 === 0 ? "Wolt" : "Lidl",
			category: i % 3 === 0 ? "delivery" : "groceries",
			occurredAt: at,
			source: "import",
		});
	}
	await db.insert(transactions).values(rows);
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

test("check-in route: signed out, empty, saved, edited, bad input", {
	skip,
}, async () => {
	const out = checkinRouter({ userId: async () => null });
	assert.equal((await out.request("/?date=2026-12-04")).status, 401);

	assert.deepEqual(await get("2026-12-04"), { checkin: null });

	const saved = await put("2026-12-04", {
		feel: "rough",
		tags: ["tired", "stressed"],
		note: `  ${SENTENCE}  `,
	});
	assert.equal(saved.status, 200);
	const first = ((await saved.json()) as CheckinResponse).checkin;
	assert.equal(first?.feel, "rough");
	assert.deepEqual(first?.tags, ["tired", "stressed"]);
	assert.equal(first?.note, SENTENCE);

	// Read back (a restart reads the same row).
	assert.deepEqual((await get("2026-12-04")).checkin, first);

	// Editing without a note keeps the sentence; null clears it.
	await put("2026-12-04", { feel: "okay", tags: ["busy"] });
	let now = (await get("2026-12-04")).checkin;
	assert.equal(now?.feel, "okay");
	assert.deepEqual(now?.tags, ["busy"]);
	assert.equal(now?.note, SENTENCE);
	await put("2026-12-04", { feel: "okay", tags: [], note: null });
	now = (await get("2026-12-04")).checkin;
	assert.equal(now?.note, null);
	assert.deepEqual(now?.tags, []);

	for (const [date, body] of [
		["2026-12-04", {}],
		["2026-12-04", { feel: "meh" }],
		["2026-12-04", { feel: "good", tags: ["tired", "busy", "calm", "social"] }],
		["2026-12-04", { feel: "good", tags: ["tired", "tired"] }],
		["2026-12-04", { feel: "good", tags: ["hungry"] }],
		["2026-12-04", { feel: "good", note: "x".repeat(281) }],
		["2026-12-04", { feel: "good", extra: 1 }],
		["2026-12-06", { feel: "good" }],
		["yesterday", { feel: "good" }],
	] as const) {
		const res = await put(date, body);
		assert.equal(res.status, 400, `${date} ${JSON.stringify(body)}`);
	}
	assert.equal((await routes.request("/")).status, 400);
	assert.equal((await routes.request("/?date=2026-12-06")).status, 400);
});

test("a check-in never moves the score, rewrites the day's insight, and its sentence never reaches the AI", {
	skip,
}, async () => {
	const day = daysAgo(3);
	const realFetch = globalThis.fetch;
	const realKey = process.env.MISTRAL_API_KEY;
	const sentToAi: string[] = [];
	let answer =
		"Your day at Wolt. Try tomorrow: let one purchase like Wolt wait a day.";
	process.env.MISTRAL_API_KEY = "test-key";
	globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
		sentToAi.push(String(init?.body ?? ""));
		const content = JSON.stringify({ insight: answer });
		return new Response(
			JSON.stringify({ choices: [{ message: { content } }] }),
			{ status: 200 },
		);
	}) as typeof fetch;
	try {
		await savePrivacySettings(ME, { aiUsesPurchaseDetails: true });
		const before = await getDailyReview(ME, day);
		assert.notEqual(before.body.score, null, "the day needs a score");
		assert.equal((await getDailyReview(ME, day)).cache, "hit");

		const live = checkinRouter({ userId: async () => ME });
		const save = (body: unknown) =>
			live.request(`/?date=${day}`, {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
			});
		const res = await save({
			feel: "rough",
			tags: ["tired", "rushed"],
			note: SENTENCE,
		});
		assert.equal(res.status, 200);

		// The AI's answer ignores the check-in: the guard refuses it, and the
		// engine's insight opens with the user's own words instead.
		sentToAi.length = 0;
		const after = await getDailyReview(ME, day);
		assert.equal(after.cache, "miss", "the saved check-in refreshes the day");
		assert.equal(after.body.score, before.body.score);
		assert.deepEqual(after.body.contributors, before.body.contributors);
		assert.deepEqual(after.body.tier, before.body.tier);
		assert.ok(
			after.body.insight.startsWith(
				"You called it a rough day: tired and rushed.",
			),
			after.body.insight,
		);

		const sent = sentToAi.join("\n");
		assert.ok(sent.includes("dayFeel"), "the feel goes to the AI");
		assert.ok(sent.includes("rushed"));
		assert.ok(!sent.includes("cried"), "the sentence never goes to the AI");
		assert.ok(!sent.includes("Deadline at the agency"));

		// An answer that reflects the day in the user's terms is kept.
		answer =
			"A tiring, rushed day with Wolt. Try tomorrow: let one purchase like Wolt wait a day.";
		assert.equal((await save({ feel: "rough", tags: ["tired"] })).status, 200);
		const kept = await getDailyReview(ME, day);
		assert.equal(kept.cache, "miss");
		assert.equal(kept.body.insight, answer);
		assert.equal(kept.body.score, before.body.score);
	} finally {
		globalThis.fetch = realFetch;
		if (realKey === undefined) delete process.env.MISTRAL_API_KEY;
		else process.env.MISTRAL_API_KEY = realKey;
	}
});
