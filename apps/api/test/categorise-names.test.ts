import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { and, db, eq, inArray, merchantAnswers, sql, transactions, user } =
	await import("@moosa/db");
const { applyNames } = await import("../src/lib/categorise/resolve");
const { sharedDetails } = await import("../src/lib/categorise/shared");
const { tidyMerchant } = await import("../src/lib/import/normalise");
const { keyOf, setLabel } = await import("../src/lib/money/store");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-names-${randomUUID()}`;
const letters = randomUUID()
	.replace(/[^a-f]/g, "")
	.slice(0, 6)
	.padEnd(6, "q");
const ODD = `ODDSHOP ${letters.toUpperCase()} BT`;
const PERSON = `Kovács Ann${letters}`;
const OTHER = `OTHERSHOP ${letters.toUpperCase()} BT`;
const ODD_NAME = `Odd Shop ${letters}`;
const OTHER_NAME = `Other Shop ${letters}`;
const tidy = (raw: string) => ({
	merchantName: tidyMerchant(raw),
	merchantRaw: raw,
});
const ODD_KEY = keyOf(tidy(ODD));
const PERSON_KEY = keyOf(tidy(PERSON));
const OTHER_KEY = keyOf(tidy(OTHER));
const ODD_NEW = keyOf({ merchantName: ODD_NAME, merchantRaw: ODD });
const OTHER_NEW = keyOf({ merchantName: OTHER_NAME, merchantRaw: OTHER });
const KEYS = [ODD_KEY, PERSON_KEY, OTHER_KEY, ODD_NEW, OTHER_NEW];

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Names test", email: `${ME}@example.test` });
	const row = (
		raw: string,
		category: string | null = "other",
		merchantName = tidyMerchant(raw),
	) => ({
		userId: ME,
		amount: "3000",
		currency: "HUF",
		merchantName,
		merchantRaw: raw,
		category,
		occurredAt: new Date(),
		source: "bank" as const,
	});
	await db
		.insert(transactions)
		.values([
			row("FUSION BEFEKTETESI ZRT"),
			row("ANTHROPIC CLAUDE SUBSCRIPTION"),
			row("ANTHROPIC CLAUDE LABELLED"),
			row("CLAUDE.AI HIDDEN SUBSCRIPTION"),
			row("OPENAI CHATGPT SAVINGS", "saved"),
			row("LIDL 0087 BUDAPEST", "other", "My gym"),
			row(ODD, null),
			row(PERSON, null),
			row(OTHER, null),
		]);
	await db
		.insert(merchantAnswers)
		.values([
			{
				key: ODD_KEY,
				category: "restaurant",
				confidence: 0.8,
				name: ODD_NAME,
				kind: "lunch out",
			},
			{ key: PERSON_KEY, category: null, confidence: 0, name: "Some Shop" },
			{
				key: OTHER_KEY,
				category: "restaurant",
				confidence: 0.7,
				name: OTHER_NAME,
				kind: "old kind",
			},
			{
				key: OTHER_NEW,
				category: "groceries",
				confidence: 0.9,
				name: OTHER_NAME,
				kind: "kept kind",
			},
		])
		.onConflictDoNothing();
	await setLabel(ME, keyOf(tidy("ANTHROPIC CLAUDE LABELLED")), {
		direction: "in",
		category: "rent",
		note: null,
		goalId: null,
	});
	await setLabel(ME, keyOf(tidy("CLAUDE.AI HIDDEN SUBSCRIPTION")), {
		direction: "out",
		category: "",
		note: "my sub",
		goalId: null,
	});
});

after(async () => {
	if (online) {
		await db.delete(user).where(eq(user.id, ME));
		await db.delete(merchantAnswers).where(inArray(merchantAnswers.key, KEYS));
	}
	await (db.$client as { end: () => Promise<void> }).end();
});

const nameOf = async (raw: string) =>
	(
		await db
			.select({ name: transactions.merchantName })
			.from(transactions)
			.where(
				and(eq(transactions.userId, ME), eq(transactions.merchantRaw, raw)),
			)
	)[0]?.name;

test("tidied names become clean shop names, chosen ones stay", {
	skip,
}, async () => {
	assert.equal(await applyNames(ME), 4);
	assert.equal(await nameOf("FUSION BEFEKTETESI ZRT"), "Burger King");
	assert.equal(
		await nameOf("ANTHROPIC CLAUDE SUBSCRIPTION"),
		"Claude (Anthropic)",
	);
	assert.equal(await nameOf(ODD), ODD_NAME);
	assert.equal(await nameOf(OTHER), OTHER_NAME);
	assert.equal(
		await nameOf("ANTHROPIC CLAUDE LABELLED"),
		tidyMerchant("ANTHROPIC CLAUDE LABELLED"),
	);
	assert.equal(
		await nameOf("CLAUDE.AI HIDDEN SUBSCRIPTION"),
		tidyMerchant("CLAUDE.AI HIDDEN SUBSCRIPTION"),
	);
	assert.equal(
		await nameOf("OPENAI CHATGPT SAVINGS"),
		tidyMerchant("OPENAI CHATGPT SAVINGS"),
	);
	assert.equal(await nameOf("LIDL 0087 BUDAPEST"), "My gym");
	assert.equal(await nameOf(PERSON), tidyMerchant(PERSON));
	assert.equal(await applyNames(ME), 0);
});

test("a renamed shop keeps its shared answer under the new key", {
	skip,
}, async () => {
	const after = await sharedDetails([ODD_NEW, OTHER_NEW]);
	assert.equal(after.get(ODD_NEW)?.kind, "lunch out");
	assert.equal(after.get(ODD_NEW)?.category, "restaurant");
	assert.equal(after.get(ODD_NEW)?.confidence, 0.8);
	assert.equal(after.get(ODD_NEW)?.name, ODD_NAME);
	assert.equal(after.get(OTHER_NEW)?.kind, "kept kind");
	assert.equal(after.get(OTHER_NEW)?.category, "groceries");
	assert.equal(await applyNames(ME), 0);
	assert.deepEqual(await sharedDetails([ODD_NEW, OTHER_NEW]), after);
});
