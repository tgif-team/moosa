import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { and, db, eq, inArray, merchantAnswers, sql, transactions, user } =
	await import("@moosa/db");
const { applyNames } = await import("../src/lib/categorise/resolve");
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
const tidy = (raw: string) => ({
	merchantName: tidyMerchant(raw),
	merchantRaw: raw,
});
const ODD_KEY = keyOf(tidy(ODD));
const PERSON_KEY = keyOf(tidy(PERSON));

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
		]);
	await db
		.insert(merchantAnswers)
		.values([
			{ key: ODD_KEY, category: null, confidence: 0, name: "Odd Shop" },
			{ key: PERSON_KEY, category: null, confidence: 0, name: "Some Shop" },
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
		await db
			.delete(merchantAnswers)
			.where(inArray(merchantAnswers.key, [ODD_KEY, PERSON_KEY]));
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
	assert.equal(await applyNames(ME), 3);
	assert.equal(await nameOf("FUSION BEFEKTETESI ZRT"), "Burger King");
	assert.equal(
		await nameOf("ANTHROPIC CLAUDE SUBSCRIPTION"),
		"Claude (Anthropic)",
	);
	assert.equal(await nameOf(ODD), "Odd Shop");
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
