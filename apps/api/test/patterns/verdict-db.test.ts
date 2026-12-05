// Clearing a verdict against the local dev database: only on your own pattern
// (#190). Skipped when the database isn't running (`pnpm db:up`).
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
process.env.DOTWIRE_PRIVATE_KEY_PEM = generateKeyPairSync("slh-dsa-sha2-256s")
	.privateKey.export({ type: "pkcs8", format: "pem" })
	.toString();
process.env.DOTWIRE_URL ??= "http://localhost:1";
process.env.DOTWIRE_ISSUER ??= "test";
process.env.DOTWIRE_AUDIENCE ??= "test";
process.env.DOTWIRE_KEY_ID ??= "test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-00";
const { db, eq, patterns, sql, user } = await import("@moosa/db");
const { patternsRoute } = await import("../../src/routes/patterns");
const { patternService } = await import("../../src/lib/patterns/default");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const OWNER = `test-verdict-owner-${randomUUID()}`;
const OTHER = `test-verdict-other-${randomUUID()}`;
const ID = randomUUID();

before(async () => {
	if (!online) return;
	await db.insert(user).values(
		[OWNER, OTHER].map((id) => ({
			id,
			name: "Verdict test",
			email: `${id}@example.test`,
		})),
	);
	await db.insert(patterns).values({
		id: ID,
		userId: OWNER,
		key: "deadline:delivery",
		verdict: "fine",
		data: {},
		updatedAt: new Date(),
	});
});

after(async () => {
	if (online)
		for (const id of [OWNER, OTHER])
			await db.delete(user).where(eq(user.id, id));
	await (db.$client as { end: () => Promise<void> }).end();
});

const app = patternsRoute(
	patternService,
	async (h) => h.get("x-user") ?? undefined,
	() => {},
);
const clear = (userId: string) =>
	app.request(`/${ID}/verdict`, {
		method: "DELETE",
		headers: { "x-user": userId },
	});
const verdict = async () =>
	(await db.select().from(patterns).where(eq(patterns.id, ID)))[0]?.verdict;

test("clearing another user's verdict is a 404 and leaves it", {
	skip,
}, async () => {
	assert.equal((await clear(OTHER)).status, 404);
	assert.equal(await verdict(), "fine");
	assert.equal((await clear(OWNER)).status, 204);
	assert.equal(await verdict(), "none");
});
