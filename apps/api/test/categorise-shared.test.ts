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

test("one shared AI call per unknown shop; brands not asked, people skipped", {
	skip,
}, async () => {
	const asked: string[] = [];
	const named: string[] = [];
	const ask = async (raw: string) => {
		asked.push(raw);
		return { category: "restaurant", confidence: 0.9 };
	};
	const names = async (items: { key: string; raw: string }[]) => {
		named.push(...items.map((i) => i.raw));
		return new Map();
	};
	await fillShared(ME, { aiOn: async () => true, ask, names });
	assert.deepEqual(asked, [XYZ]);
	assert.ok(named.includes(XYZ));
	assert.ok(!named.includes("Kovács Anna"));
	assert.equal(await categoryOf(XYZ), "restaurant");
	assert.equal(await categoryOf("BIOTECH USA MAMMUT"), "fitness");
	assert.equal(await categoryOf("Kovács Anna"), "transfer");
	assert.equal(await categoryOf("LIDL"), "groceries");
	assert.equal(await categoryOf("LIDL BUDAPEST"), "other");
	await fillShared(ME, { aiOn: async () => true, ask, names });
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

test("shops get a clean name and every AI category is kept", {
	skip,
}, async () => {
	const { sharedDetails } = await import("../src/lib/categorise/shared");
	const OTHER = `test-shared-names-${randomUUID()}`;
	const AI = `NEW AI TOOLS ${tag}`;
	const SAVER = `ODD SAVINGS PLACE ${tag}`;
	const GROCER = `CORNER GROCER ${tag}`;
	const NOTHING = `MYSTERY THING ${tag}`;
	const keyOfRaw = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, "");
	const keys = [AI, SAVER, GROCER, NOTHING].map(keyOfRaw);
	await db
		.insert(user)
		.values({ id: OTHER, name: "Names test", email: `${OTHER}@example.test` });
	const row = (merchantRaw: string, category: string | null) => ({
		userId: OTHER,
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
			row(AI, null),
			row(SAVER, null),
			row(GROCER, "groceries"),
			row(NOTHING, null),
			row("Kovács Anna", null),
			row("Kovács Béla", "restaurant"),
		]);
	try {
		const asked: string[] = [];
		const named: string[] = [];
		const ask = async (raw: string) => {
			asked.push(raw);
			if (raw === AI) return { category: "subscription", confidence: 0.4 };
			if (raw === SAVER) return { category: "saved", confidence: 0.4 };
			return { category: "other", confidence: 0 };
		};
		const names = async (items: { key: string; raw: string }[]) => {
			named.push(...items.map((i) => i.raw));
			return new Map(
				items
					.filter((i) => i.raw === AI || i.raw === GROCER)
					.map((i) => [
						i.key,
						{
							name: i.raw === AI ? "New AI" : "Corner Grocer",
							kind: i.raw === AI ? "AI tools" : "Groceries",
							person: false,
						},
					]),
			);
		};
		await fillShared(OTHER, { aiOn: async () => true, ask, names });
		const got = await sharedDetails(keys);
		assert.equal(got.get(keyOfRaw(AI))?.name, "New AI");
		assert.equal(got.get(keyOfRaw(AI))?.kind, "AI tools");
		assert.equal(got.get(keyOfRaw(AI))?.category, "subscription");
		assert.equal(got.get(keyOfRaw(AI))?.confidence, 0.4);
		assert.equal(got.get(keyOfRaw(SAVER))?.category, null);
		assert.equal(got.get(keyOfRaw(GROCER))?.name, "Corner Grocer");
		assert.ok(named.includes(GROCER));
		assert.ok(!asked.includes(GROCER));
		assert.equal(got.has(keyOfRaw(NOTHING)), false);
		for (const person of ["Kovács Anna", "Kovács Béla"]) {
			assert.ok(!asked.includes(person));
			assert.ok(!named.includes(person));
		}
		asked.length = 0;
		await fillShared(OTHER, { aiOn: async () => true, ask, names });
		assert.deepEqual(asked, [NOTHING]);
	} finally {
		await db.delete(user).where(eq(user.id, OTHER));
		await db.delete(merchantAnswers).where(inArray(merchantAnswers.key, keys));
	}
});

test("a payee the model calls a person keeps no category", {
	skip,
}, async () => {
	const { sharedDetails } = await import("../src/lib/categorise/shared");
	const OTHER = `test-shared-person-${randomUUID()}`;
	const PAYEE = `MARCI KISS SAJAT ${tag}`;
	const key = PAYEE.toLowerCase().replace(/[^a-z0-9]/g, "");
	await db
		.insert(user)
		.values({ id: OTHER, name: "Person test", email: `${OTHER}@example.test` });
	await db.insert(transactions).values({
		userId: OTHER,
		amount: "1000",
		currency: "HUF",
		merchantRaw: PAYEE,
		merchantName: PAYEE,
		category: null,
		occurredAt: new Date(),
		source: "bank",
	});
	try {
		await fillShared(OTHER, {
			aiOn: async () => true,
			ask: async () => ({ category: "restaurant", confidence: 0.9 }),
			names: async (items) =>
				new Map(
					items.map((i) => [i.key, { name: null, kind: null, person: true }]),
				),
		});
		const got = (await sharedDetails([key])).get(key);
		assert.equal(got?.person, true);
		assert.equal(got?.category, null);
		assert.equal(got?.name, null);
	} finally {
		await db.delete(user).where(eq(user.id, OTHER));
		await db.delete(merchantAnswers).where(eq(merchantAnswers.key, key));
	}
});

test("a brand shop still gets its meaning group from the names call", {
	skip,
}, async () => {
	const { sharedDetails } = await import("../src/lib/categorise/shared");
	const OTHER = `test-shared-brand-${randomUUID()}`;
	const BRAND = `CLAUDE.AI SUBSCRIPTION ${tag}`;
	const key = BRAND.toLowerCase().replace(/[^a-z0-9]/g, "");
	await db
		.insert(user)
		.values({ id: OTHER, name: "Brand test", email: `${OTHER}@example.test` });
	await db.insert(transactions).values({
		userId: OTHER,
		amount: "7000",
		currency: "HUF",
		merchantRaw: BRAND,
		merchantName: BRAND,
		category: null,
		occurredAt: new Date(),
		source: "bank",
	});
	try {
		const named: string[] = [];
		await fillShared(OTHER, {
			aiOn: async () => true,
			ask: async () => ({ category: null, confidence: 0 }),
			names: async (items) => {
				named.push(...items.map((i) => i.raw));
				return new Map(
					items.map((i) => [
						i.key,
						{ name: "Claude", kind: "AI tools", person: false },
					]),
				);
			},
		});
		assert.deepEqual(named, [BRAND]);
		assert.equal((await sharedDetails([key])).get(key)?.kind, "AI tools");
	} finally {
		await db.delete(user).where(eq(user.id, OTHER));
		await db.delete(merchantAnswers).where(eq(merchantAnswers.key, key));
	}
});
