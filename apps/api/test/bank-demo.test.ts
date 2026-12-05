// The built-in test bank through the real bank routes, against the local dev
// database. No Enable Banking: any fetch fails the test. Skipped when the
// database isn't running (`pnpm db:up`). Rows are for a throwaway user.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type {
	BankCompleteResponse,
	BankConnectionsResponse,
	BankListResponse,
} from "@moosa/shared";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, sql, transactions, user } = await import("@moosa/db");
const { bankRouter } = await import("../src/routes/bank");
const { demoEntries, readDemoConfig, DEMO_BANK } = await import(
	"../src/lib/bank/demo"
);

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-demo-bank-${randomUUID()}`;
const app = bankRouter({
	// What the deployed server has for an account off the allow-list: only a
	// sandbox application, which must not be offered or called.
	config: () => ({
		appId: "sandbox-app",
		privateKey: "unused",
		redirectUrl: "https://example.test/api/bank/callback",
		sandbox: true,
		allowedUserIds: [],
	}),
	demoConfig: () => readDemoConfig({ BETTER_AUTH_URL: "https://moosa.test/" }),
	fetcher: (async () => {
		throw new Error("Enable Banking must not be called");
	}) as typeof fetch,
	userId: async () => ME,
});
const json = (body: object) => ({
	method: "POST",
	headers: { "content-type": "application/json" },
	body: JSON.stringify(body),
});
const mine = () =>
	db.select().from(transactions).where(eq(transactions.userId, ME));

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Test bank", email: `${ME}@example.test` });
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
});

test("the same day gives the same entries", () => {
	const at = new Date("2026-12-06T12:00:00Z");
	const entries = demoEntries(at);
	assert.deepEqual(demoEntries(at), entries);
	assert.ok(entries.length > 80);
	assert.equal(
		new Set(entries.map((e) => e.entry_reference)).size,
		entries.length,
	);
});

test("no week of the fetched period is empty", () => {
	const at = new Date("2026-12-06T12:00:00Z");
	const days = new Set(demoEntries(at).map((e) => e.transaction_date));
	for (let week = 0; week < 12; week++) {
		const inWeek = Array.from({ length: 7 }, (_, i) =>
			new Date(at.getTime() - (week * 7 + i + 1) * 86_400_000)
				.toISOString()
				.slice(0, 10),
		).filter((d) => days.has(d));
		assert.ok(inWeek.length >= 5, `week ${week}: ${inWeek.length} days`);
	}
});

test("connect with no sign-in, import, sync again, remove", {
	skip,
}, async () => {
	const list = (await (
		await app.request("/banks?country=HU")
	).json()) as BankListResponse;
	assert.deepEqual(list.banks, [
		{ name: DEMO_BANK, country: "HU", logo: null, sandbox: true },
	]);

	const returnUrl = "exp://10.0.0.2:8081/--/bank";
	const started = await app.request(
		"/connect",
		json({ bank: DEMO_BANK, returnUrl }),
	);
	assert.equal(started.status, 200, await started.clone().text());
	const login = new URL(((await started.json()) as { url: string }).url);
	assert.equal(
		login.origin + login.pathname,
		"https://moosa.test/api/bank/callback",
	);

	// The browser opens it and is sent straight back to the app.
	const back = await app.request(`/callback${login.search}`);
	assert.equal(back.status, 302);
	const target = new URL(back.headers.get("location") as string);
	const code = target.searchParams.get("code") as string;
	const state = target.searchParams.get("state") as string;

	const done = (await (
		await app.request("/complete", json({ code, state }))
	).json()) as BankCompleteResponse;
	assert.equal(done.warning, null);
	assert.ok(done.imported > 80, String(done.imported));
	const rows = await mine();
	assert.equal(rows.length, done.imported);
	assert.ok(rows.every((r) => r.source === "bank" && r.currency === "HUF"));
	assert.ok(rows.every((r) => r.category));
	assert.ok(rows.some((r) => r.category === "canteen"));

	const id = done.connection?.id as string;
	const again = await app.request(`/connections/${id}/sync`, {
		method: "POST",
	});
	assert.equal(((await again.json()) as { imported: number }).imported, 0);
	assert.equal((await mine()).length, done.imported);

	assert.equal(
		(await app.request(`/connections/${id}`, { method: "DELETE" })).status,
		200,
	);
	assert.equal((await mine()).length, 0);
	const left = (await (
		await app.request("/connections")
	).json()) as BankConnectionsResponse;
	assert.deepEqual(left, { available: true, connections: [] });
});
