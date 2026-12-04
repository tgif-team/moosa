// Run from the repo root:
//   pnpm --filter @moosa/api exec tsx --test test/review/*.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Transaction } from "@moosa/shared";
import { detectFixedCosts } from "../../src/lib/review/fixed-costs";

let n = 0;
const tx = (
	merchant: string,
	amount: number,
	occurredAt: string,
	category: string | null = null,
	merchantName: string | null = null,
): Transaction => ({
	id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
	money: { amount: String(amount), currency: "HUF" },
	merchantRaw: merchant,
	merchantName,
	category,
	occurredAt,
	source: "seed",
});

test("fixed-cost category is fixed", () => {
	const a = tx(
		"SPOTIFY STOCKHOLM",
		1990,
		"2026-11-05T05:00:00Z",
		"subscription",
	);
	const b = tx("SOMETHING", 100000, "2026-11-01T08:00:00Z", "Rent");
	const c = tx("LIDL 0087", 4500, "2026-11-02T08:00:00Z", "groceries");
	assert.deepEqual(detectFixedCosts([a, b, c]), [a.id, b.id]);
});

test("merchant keywords are fixed, whole words only, accents ignored", () => {
	const netflix = tx("NETFLIX.COM", 3490, "2026-11-12T05:00:00Z");
	const phone = tx("YETTEL HU 1234", 6990, "2026-11-10T05:00:00Z", "other");
	const insurance = tx("Generali Biztosító", 8200, "2026-11-15T05:00:00Z");
	const rentHu = tx("Albérlet november", 150000, "2026-11-01T05:00:00Z");
	const torrent = tx("TORRENTFOOD KFT", 3000, "2026-11-03T12:00:00Z", "other");
	assert.deepEqual(
		detectFixedCosts([netflix, phone, insurance, rentHu, torrent]),
		[netflix.id, phone.id, insurance.id, rentHu.id],
	);
});

test("same merchant monthly within ±10% is fixed", () => {
	const gym = [
		tx(
			"FITNESS ONE 01",
			12000,
			"2026-09-03T08:00:00Z",
			"fitness",
			"Fitness One",
		),
		tx(
			"FITNESS ONE 02",
			12500,
			"2026-10-02T08:00:00Z",
			"fitness",
			"Fitness One",
		),
		tx(
			"FITNESS ONE 03",
			11800,
			"2026-11-03T09:00:00Z",
			"fitness",
			"Fitness One",
		),
	];
	assert.deepEqual(
		detectFixedCosts(gym),
		gym.map((t) => t.id),
	);
});

test("recurring needs steady amounts, monthly gaps and a non-everyday category", () => {
	const unsteady = [
		tx("DECATHLON", 3000, "2026-10-01T10:00:00Z", "shopping"),
		tx("DECATHLON", 9000, "2026-10-31T10:00:00Z", "shopping"),
	];
	const weekly = [
		tx("CINEMA CITY", 3000, "2026-10-01T18:00:00Z", "entertainment"),
		tx("CINEMA CITY", 3000, "2026-10-08T18:00:00Z", "entertainment"),
		tx("CINEMA CITY", 3000, "2026-11-07T18:00:00Z", "entertainment"),
	];
	const groceries = [
		tx("LIDL", 5000, "2026-10-01T18:00:00Z", "groceries", "Lidl"),
		tx("LIDL", 5100, "2026-10-31T18:00:00Z", "groceries", "Lidl"),
	];
	const single = [tx("NEW SHOP", 5000, "2026-10-01T18:00:00Z", "shopping")];
	assert.deepEqual(
		detectFixedCosts([...unsteady, ...weekly, ...groceries, ...single]),
		[],
	);
});

test("monthly gap is counted in Budapest days", () => {
	// 31 Oct 23:30 UTC is 1 Nov 00:30 in Budapest: 25 local days after 7 Oct.
	const a = tx("ADOBE", 5000, "2026-10-07T10:00:00Z", "software", "Adobe");
	const b = tx("ADOBE", 5000, "2026-10-31T23:30:00Z", "software", "Adobe");
	assert.deepEqual(detectFixedCosts([a, b]), [a.id, b.id]);
	const c = tx("CANVA", 5000, "2026-10-07T10:00:00Z", "software", "Canva");
	const d = tx("CANVA", 5000, "2026-10-31T22:30:00Z", "software", "Canva");
	assert.deepEqual(detectFixedCosts([c, d]), []);
});
