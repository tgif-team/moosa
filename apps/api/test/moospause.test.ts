// MoosPause's state in Settings (#142): which sign-ins are the extension, and
// GET /api/moospause against the local dev database (skipped when it isn't
// running, `pnpm db:up`). Rows are for a throwaway user.
//   pnpm --filter @moosa/api exec tsx --test test/moospause.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { MoosPauseStatus } from "@moosa/shared";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, purchaseChecks, session, sql, user } = await import(
	"@moosa/db"
);
const { extensionSignedIn, isExtensionAgent } = await import(
	"../src/lib/pause/extension"
);
const { moosPauseRouter } = await import("../src/routes/moospause");

const MAC_CHROME =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const WIN_EDGE =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";
const ANDROID_CHROME =
	"Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const IOS_APP = "Moosa/1 CFNetwork/3896.100.1.2.1 Darwin/27.0.0";

test("desktop Chromium is the extension; the phone app and curl are not", () => {
	assert.equal(isExtensionAgent(MAC_CHROME), true);
	assert.equal(isExtensionAgent(WIN_EDGE), true);
	assert.equal(isExtensionAgent(ANDROID_CHROME), false);
	assert.equal(isExtensionAgent(IOS_APP), false);
	assert.equal(isExtensionAgent("okhttp/4.9.2"), false);
	assert.equal(isExtensionAgent("curl/8.7.1"), false);
	assert.equal(isExtensionAgent(null), false);
	assert.equal(isExtensionAgent(""), false);
});

test("an expired extension session doesn't count", () => {
	const now = new Date("2026-12-05T12:00:00Z");
	const later = new Date("2026-12-12T12:00:00Z");
	const earlier = new Date("2026-12-01T12:00:00Z");
	assert.equal(
		extensionSignedIn([{ userAgent: MAC_CHROME, expiresAt: later }], now),
		true,
	);
	assert.equal(
		extensionSignedIn([{ userAgent: MAC_CHROME, expiresAt: earlier }], now),
		false,
	);
	assert.equal(
		extensionSignedIn([{ userAgent: IOS_APP, expiresAt: later }], now),
		false,
	);
	assert.equal(extensionSignedIn([], now), false);
});

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-moospause-${randomUUID()}`;
const router = moosPauseRouter({ userId: async () => ME });
const status = async () => {
	const res = await router.request("/");
	assert.equal(res.status, 200);
	return (await res.json()) as MoosPauseStatus;
};
const addSession = (userAgent: string, expiresAt: Date) =>
	db.insert(session).values({
		id: randomUUID(),
		token: randomUUID(),
		userId: ME,
		userAgent,
		expiresAt,
		updatedAt: new Date(),
	});

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "MoosPause test", email: `${ME}@example.test` });
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

test("GET /api/moospause follows the extension's sign-in and pauses", {
	skip,
}, async () => {
	await addSession(IOS_APP, new Date(Date.now() + 86_400_000));
	assert.deepEqual(await status(), { signedIn: false, lastPauseAt: null });

	await addSession(MAC_CHROME, new Date(Date.now() - 60_000));
	assert.equal((await status()).signedIn, false, "expired");

	await addSession(MAC_CHROME, new Date(Date.now() + 86_400_000));
	assert.equal((await status()).signedIn, true);

	const at = new Date("2026-12-04T18:30:00Z");
	await db.insert(purchaseChecks).values({
		userId: ME,
		site: "example.test",
		pageTitle: "Checkout",
		items: [],
		total: null,
		category: "other",
		alignment: "neutral",
		question: "What is this for?",
		questionSource: "rules",
		createdAt: at,
	});
	assert.equal((await status()).lastPauseAt, at.toISOString());
});

test("GET /api/moospause needs a signed-in user", async () => {
	const res = await moosPauseRouter({ userId: async () => null }).request("/");
	assert.equal(res.status, 401);
});
