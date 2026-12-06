import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const {
	and,
	counterpartyLabels,
	db,
	eq,
	inArray,
	merchantAnswers,
	sql,
	transactions,
	user,
} = await import("@moosa/db");
const { fillShared } = await import("../src/lib/categorise/shared");
const { counterpartyOf } = await import("../src/lib/money/store");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-shared-${randomUUID()}`;
const tag = randomUUID().slice(0, 8).toUpperCase();
const XYZ = `XYZ BISTRO ${tag}`;
const SNOOZED = `SNOOZED SHOP ${tag}`;
const ANSWERED = `ANSWERED SHOP ${tag}`;
const KEYS = [XYZ, SNOOZED, ANSWERED].map((n) =>
	n.toLowerCase().replace(/[^a-z0-9]/g, ""),
);

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Shared test", email: `${ME}@example.test` });
	const row = (merchantRaw: string, category: string | null) => ({
		userId: ME,
		amount: "1000",
		currency: "HUF",
		merchantRaw,
		merchantName: merchantRaw,
		category,
		occurredAt: new Date(),
		source: "bank" as const,
	});
	await db
		.insert(transactions)
		.values([
			row("BIOTECH USA MAMMUT", null),
			row("Kovács Anna", null),
			row(XYZ, null),
			row("LIDL", "groceries"),
			row("LIDL BUDAPEST", "other"),
		]);
});

after(async () => {
	if (online) {
		await db.delete(user).where(eq(user.id, ME));
		await db.delete(merchantAnswers).where(inArray(merchantAnswers.key, KEYS));
	}
	await (db.$client as { end: () => Promise<void> }).end();
});

const categoryOf = async (raw: string) =>
	(
		await db
			.select({ category: transactions.category })
			.from(transactions)
			.where(
				and(eq(transactions.userId, ME), eq(transactions.merchantRaw, raw)),
			)
	)[0]?.category;

test("one shared AI call per unknown shop; brands and people skipped", {
	skip,
}, async () => {
	const asked: string[] = [];
	const ask = async (raw: string) => {
		asked.push(raw);
		return { category: "restaurant", confidence: 0.9 };
	};
	await fillShared(ME, { aiOn: async () => true, ask });
	assert.deepEqual(asked, [XYZ]);
	assert.equal(await categoryOf(XYZ), "restaurant");
	assert.equal(await categoryOf("BIOTECH USA MAMMUT"), "fitness");
	assert.equal(await categoryOf("Kovács Anna"), null);
	assert.equal(await categoryOf("LIDL"), "groceries");
	assert.equal(await categoryOf("LIDL BUDAPEST"), "other");
	await fillShared(ME, { aiOn: async () => true, ask });
	assert.equal(asked.length, 1);
});

test("nothing is asked while the AI switch is off", { skip }, async () => {
	let called = 0;
	const n = await fillShared(ME, {
		aiOn: async () => false,
		ask: async () => {
			called++;
			return { category: null, confidence: 0 };
		},
	});
	assert.equal(called, 0);
	assert.equal(n, 0);
});

test("an AI switch lookup that throws is swallowed", { skip }, async () => {
	let called = 0;
	const n = await fillShared(ME, {
		aiOn: async () => {
			throw new Error("db down");
		},
		ask: async () => {
			called++;
			return { category: null, confidence: 0 };
		},
	});
	assert.equal(n, 0);
	assert.equal(called, 0);
});

test("overlapping runs for one user ask a shop once", { skip }, async () => {
	await db.delete(merchantAnswers).where(inArray(merchantAnswers.key, KEYS));
	await db
		.update(transactions)
		.set({ category: null })
		.where(eq(transactions.merchantRaw, XYZ));
	let called = 0;
	const ask = async () => {
		called++;
		await new Promise((r) => setTimeout(r, 50));
		return { category: "restaurant", confidence: 0.9 };
	};
	await Promise.all([
		fillShared(ME, { aiOn: async () => true, ask }),
		fillShared(ME, { aiOn: async () => true, ask }),
	]);
	assert.equal(called, 1);
});

test("a payee the user answered or snoozed is never asked", {
	skip,
}, async () => {
	const row = (merchantRaw: string, source: "bank" | "import") => ({
		userId: ME,
		amount: "1000",
		currency: "HUF",
		merchantRaw,
		merchantName: merchantRaw,
		category: null,
		occurredAt: new Date(),
		source,
	});
	await db
		.insert(transactions)
		.values([row(SNOOZED, "bank"), row(ANSWERED, "import")]);
	await db.insert(counterpartyLabels).values([
		{
			userId: ME,
			key: KEYS[1] as string,
			direction: "out",
			category: null,
			snoozedUntil: new Date(Date.now() + 86_400_000),
		},
		{
			userId: ME,
			key: KEYS[2] as string,
			direction: "out",
			category: "restaurant",
		},
	]);
	const asked: string[] = [];
	await fillShared(ME, {
		aiOn: async () => true,
		ask: async (raw: string) => {
			asked.push(raw);
			return { category: "restaurant", confidence: 0.9 };
		},
	});
	assert.ok(!asked.includes(SNOOZED));
	assert.ok(!asked.includes(ANSWERED));
});

test("the detail screen shows a monthly saving guess", { skip }, async () => {
	const name = `OTP Megtakaritas ${tag}`;
	const day = (n: number) => new Date(Date.now() - n * 86_400_000);
	const ids = await db
		.insert(transactions)
		.values(
			[90, 60, 30].map((n) => ({
				userId: ME,
				amount: "20000",
				currency: "HUF",
				merchantRaw: name,
				merchantName: name,
				category: null,
				occurredAt: day(n),
				source: "bank" as const,
			})),
		)
		.returning({ id: transactions.id });
	const newest = ids.at(-1)?.id as string;
	const of = await counterpartyOf(ME, newest);
	assert.deepEqual(of?.guess, {
		category: "saved",
		why: "The same amount every month",
	});
});

test("nothing is asked when the user's answers can't be read", {
	skip,
}, async () => {
	let called = 0;
	const n = await fillShared(ME, {
		aiOn: async () => true,
		hidden: async () => {
			throw new Error("db down");
		},
		ask: async () => {
			called++;
			return { category: "restaurant", confidence: 0.9 };
		},
	});
	assert.equal(n, 0);
	assert.equal(called, 0);
});
