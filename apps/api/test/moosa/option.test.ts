import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPersona } from "../../../../packages/db/src/seed/persona";
import {
	type OptionPurchase,
	optionFrom,
	pauseOptionFrom,
} from "../../src/lib/moosa/option";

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

test("with a position, a place near the phone counts without campus purchases", () => {
	const elsewhere = purchases
		.filter((p) => !/corvinus/i.test(p.merchantRaw))
		.map((p) => ({ ...p, locationType: null }));
	const kalvin = { lat: 47.488936, lng: 19.06059 };
	const got = optionFrom({
		at,
		category: "fast_food",
		goals: [],
		purchases: elsewhere,
		position: kalvin,
	});
	assert.ok(got);
	assert.match(got.line, /walk away\.$/);
	const far = { lat: 47.54, lng: 19.04 };
	assert.equal(
		optionFrom({
			at,
			category: "fast_food",
			goals: [],
			purchases: elsewhere,
			position: far,
		}),
		null,
	);
});

test("with a position and nothing fitting near it, the campus pick is used", () => {
	const far = { lat: 47.54, lng: 19.04 };
	const campus = optionFrom({
		at,
		category: "fast_food",
		goals: [],
		purchases,
	});
	assert.ok(campus);
	assert.deepEqual(
		optionFrom({
			at,
			category: "fast_food",
			goals: [],
			purchases,
			position: far,
		}),
		campus,
	);
	// Something fitting near the phone still comes first.
	const kalvin = { lat: 47.488936, lng: 19.06059 };
	const near = optionFrom({
		at,
		category: "fast_food",
		goals: [],
		purchases,
		position: kalvin,
	});
	assert.ok(near);
	assert.match(near.line, /walk away\.$/);
});

test("a left clothes basket gets a cheaper clothes shop, not one bought from this week (#147)", () => {
	const sunday = new Date("2026-12-06T15:00:00+01:00");
	const total = { amount: "15990", currency: "HUF" };
	const got = pauseOptionFrom({ at: sunday, total, goals: [], purchases: [] });
	assert.ok(got);
	assert.ok(Number(got.price.amount) < 15990);
	assert.match(got.line, /^If you still need something, /);

	const boughtThere = pauseOptionFrom({
		at: sunday,
		total,
		goals: [],
		purchases: [
			{
				category: "shopping",
				occurredAt: new Date("2026-12-04T12:00:00+01:00"),
				amount: "1800",
				currency: "HUF",
				merchantName: got.name,
				merchantRaw: got.name.toUpperCase(),
				locationType: null,
			},
		],
	});
	assert.notEqual(boughtThere?.placeId, got.placeId);
	assert.equal(
		pauseOptionFrom({
			at: sunday,
			total: { amount: "900", currency: "HUF" },
			goals: [],
			purchases: [],
		}),
		null,
	);
});
