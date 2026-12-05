import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPersona } from "../../../../packages/db/src/seed/persona";
import { type OptionPurchase, optionFrom } from "../../src/lib/moosa/option";

const at = new Date("2026-12-01T17:15:00+01:00"); // the demo's long Tuesday
const purchases: OptionPurchase[] = buildPersona(
	new Date("2026-12-06T09:00:00+01:00"),
).transactions.map((t) => ({
	category: t.category,
	occurredAt: new Date(t.occurredAt),
	amount: t.money.amount,
	currency: t.money.currency,
	merchantName: t.merchantName,
	merchantRaw: t.merchantRaw,
	locationType: t.locationType,
}));

test("the demo nudge names a cheaper place", () => {
	const got = optionFrom({ at, category: "fast_food", goals: [], purchases });
	assert.ok(got);
	assert.ok(Number(got.price.amount) < 2700);
	assert.match(got.line, /from campus/);
});

test("no history, no category or a night hour gives no place", () => {
	assert.equal(
		optionFrom({ at, category: "fast_food", goals: [], purchases: [] }),
		null,
	);
	assert.equal(optionFrom({ at, category: null, goals: [], purchases }), null);
	assert.equal(
		optionFrom({ at, category: "bars", goals: [], purchases }),
		null,
	);
});

test("real purchases with no sign of the campus get no place", () => {
	const elsewhere = purchases
		.filter((p) => !/corvinus/i.test(p.merchantRaw))
		.map((p) => ({ ...p, locationType: null }));
	assert.equal(
		optionFrom({ at, category: "fast_food", goals: [], purchases: elsewhere }),
		null,
	);
	// A bank statement has no places, but the campus canteen on it is enough.
	const bank = purchases.map((p) => ({ ...p, locationType: null }));
	assert.ok(
		optionFrom({ at, category: "fast_food", goals: [], purchases: bank }),
	);
});
