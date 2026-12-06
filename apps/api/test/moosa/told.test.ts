import assert from "node:assert/strict";
import { test } from "node:test";
import { formatMoney } from "../../src/lib/money";
import { TOLD_MAX, toldLines, toldRefsFor } from "../../src/lib/moosa/told";

const at = new Date("2026-12-01T10:00:00Z");
const out = ["a", "b", "c"].map((id) => ({
	id,
	key: "kovacsanna",
	amount: "24000.00",
	currency: "HUF",
}));

test("a label's words cover its payments, without the payee's name", () => {
	const { lines, links } = toldLines({
		notes: [],
		labels: [
			{
				key: "kovacsanna",
				direction: "out",
				note: "my half of the skiing trip",
				updatedAt: at,
			},
		],
		out,
		incoming: [],
		today: "2026-12-06",
	});
	assert.deepEqual(lines, [
		{
			ref: "w1",
			words: "my half of the skiing trip",
			about: `payments to a friend (3, ${formatMoney(72000, "HUF")})`,
		},
	]);
	assert.deepEqual(links.get("w1")?.purchases, ["a", "b", "c"]);
	assert.ok(!/Kovács|Anna/i.test(JSON.stringify(lines)));
});

test("a note whose purchase is gone is still listed, and old lines are capped newest first", () => {
	const notes = Array.from({ length: TOLD_MAX + 5 }, (_, i) => ({
		transactionId: `t${i}`,
		note: `note ${i}`,
		updatedAt: new Date(at.getTime() + i * 1000),
		purchase: null,
	}));
	const { lines, links } = toldLines({
		notes,
		labels: [],
		out: [],
		incoming: [],
		today: "2026-12-06",
	});
	assert.equal(lines.length, TOLD_MAX);
	assert.equal(lines[0]?.words, `note ${TOLD_MAX + 4}`);
	assert.equal(lines[0]?.about, "a purchase");
	assert.deepEqual(links.get("w1")?.purchases, []);
});

test("an incoming label links its money in", () => {
	const { lines, links } = toldLines({
		notes: [],
		labels: [{ key: "k", direction: "in", note: "gym refund", updatedAt: at }],
		out: [],
		incoming: [
			{ id: "m1", key: "k", amount: "5000.00", currency: "HUF" },
			{ id: "m2", key: "other", amount: "1.00", currency: "HUF" },
		],
		today: "2026-12-06",
	});
	assert.equal(lines[0]?.about, "money from a friend (1)");
	assert.deepEqual(links.get("w1")?.moneyIn, ["m1"]);
});

test("told refs follow the words a question shares with them", () => {
	const lines = [
		{ ref: "w1", words: "my half of the skiing trip", about: "x" },
		{ ref: "w2", words: "birthday dinner for mum", about: "y" },
	];
	assert.deepEqual(
		toldRefsFor(
			"How much were my skiing expenses in the past couple of months?",
			lines,
		),
		["w1"],
	);
	assert.deepEqual(toldRefsFor("How was my ski week?", lines), ["w1"]);
	assert.deepEqual(
		toldRefsFor("How much did I spend on transport last month?", lines),
		[],
	);
});
