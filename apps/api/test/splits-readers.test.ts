import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, moneyIn, sql, transactions, user } = await import("@moosa/db");
const { addSplit } = await import("../src/lib/money/splits");
const { getPeriod } = await import("../src/lib/period/load");
const { loadReportData } = await import("../src/lib/moosa/report-load");
const { buildReport } = await import("../src/lib/moosa/report");
const { findPurchase } = await import("../src/lib/moosa/ask");
const { formatMoney } = await import("../src/lib/money");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-splits-readers-${randomUUID()}`;
const [U1, I1] = [randomUUID(), randomUUID()];
const DAY = "2026-11-13";
const TODAY = "2026-12-06";

before(async () => {
	if (!online) return;
	await db.insert(user).values({
		id: ME,
		name: "Splits readers test",
		email: `${ME}@example.test`,
	});
	await db.insert(transactions).values({
		id: U1,
		userId: ME,
		amount: "4671.00",
		currency: "HUF",
		merchantRaw: "UBER TRIP",
		merchantName: "Uber",
		category: "transport",
		occurredAt: new Date(`${DAY}T12:00:00Z`),
		source: "bank",
	});
	await db.insert(moneyIn).values({
		id: I1,
		userId: ME,
		refHash: `ref-${I1}`,
		amount: "2335.00",
		currency: "HUF",
		payerName: "Kovacs Anna",
		payerKey: "kovacsanna",
		category: null,
		occurredAt: new Date("2026-11-14T12:00:00Z"),
	});
	assert.equal(
		(await addSplit(ME, { transactionId: U1, moneyInId: I1 })).ok,
		true,
	);
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

test("the period total counts a split bill at the user's part", {
	skip,
}, async () => {
	const period = await getPeriod(ME, {
		from: DAY,
		to: DAY,
		unit: "day",
		today: TODAY,
	});
	assert.deepEqual(period.spent, { amount: "2336.00", currency: "HUF" });
});

test("the Ask Moosa report counts a split bill at the user's part", {
	skip,
}, async () => {
	const data = await loadReportData(ME, DAY, DAY, DAY, false);
	const report = buildReport(
		{ kind: "day", from: DAY, to: DAY, partial: false },
		data,
		{ today: TODAY, lang: "en", refFor: () => "p1" },
	);
	assert.equal(report.spent, formatMoney(2336, "HUF"));
});

test("the viewed purchase is the user's part with what was paid", {
	skip,
}, async () => {
	const row = await findPurchase(ME, U1);
	assert.equal(row?.amount, "2336.00");
	assert.equal(row?.paid, "4671.00");
});
