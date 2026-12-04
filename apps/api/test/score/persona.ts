import type { ScoreInput, ScoreReflection } from "../../src/lib/score/index";
import {
	addDays,
	at,
	limitGoal,
	makeBuilder,
	saveGoal,
	swapGoal,
	weekday,
} from "./helpers";

/**
 * Six weeks of a Budapest university student (HUF), 23 Oct – 3 Dec 2026:
 * gym Mon/Wed/Fri, long Tuesdays that end in fast food, deadline nights
 * that end in late delivery, weekend bars, rent and phone as fixed costs,
 * a planned birthday night, and three Pause reflections near the end.
 */
export const PERSONA_FROM = "2026-10-23";
export const PERSONA_TO = "2026-12-03";

const DEADLINES = new Set([
	"2026-10-28",
	"2026-11-05",
	"2026-11-12",
	"2026-11-19",
	"2026-11-26",
	"2026-12-03",
]);
const BIRTHDAY = "2026-11-21";

function rng(seed: number) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function buildPersona() {
	const r = rng(42);
	const between = (lo: number, hi: number) =>
		Math.round((lo + (hi - lo) * r()) / 10) * 10;
	const { b, add } = makeBuilder();
	const fixed: string[] = [];
	const planned: string[] = [];
	const reflections: ScoreReflection[] = [];

	for (let d = PERSONA_FROM; d <= PERSONA_TO; d = addDays(d, 1)) {
		const wd = weekday(d);
		const hours = { mon: 5, tue: 9, wed: 5, thu: 6, fri: 3, sat: 0, sun: 0 }[
			wd
		];
		const workout = wd === "mon" || wd === "wed" || wd === "fri";
		const deadline = DEADLINES.has(d) || DEADLINES.has(addDays(d, 1));
		const deadlineNight = DEADLINES.has(addDays(d, 1));
		const ctx = { hoursBooked: hours, workout, deadline };
		const weekdayish = !["sat", "sun"].includes(wd);

		if (d === "2026-11-01") {
			fixed.push(add(d, "10:00", 160000, "rent", "Landlord", null));
		}
		if (d === "2026-11-05") {
			fixed.push(add(d, "07:00", 4990, "bills", "Yettel", null));
		}

		if (weekdayish && r() < 0.75)
			add(d, "08:40", between(850, 1250), "coffee", "Espresso Embassy", ctx);
		if (weekdayish && r() < 0.7)
			add(d, "12:30", between(1800, 2600), "restaurant", "BCE Menza", ctx);

		if (wd === "tue" && r() < 0.85)
			add(d, "18:45", between(3200, 4400), "fast_food", "Burger King", ctx);

		if (workout) {
			const x = r();
			if (x < 0.4) add(d, "17:30", 1490, "fitness", "Gym Bar", ctx);
			else if (x < 0.55)
				add(d, "18:10", between(2900, 3800), "fast_food", "McDonald's", ctx);
		}

		if (wd === "sat")
			add(d, "11:00", between(4000, 9000), "groceries", "Lidl", ctx);
		if (["mon", "thu", "sun"].includes(wd) || (workout && r() < 0.4))
			add(
				d,
				"19:10",
				between(3500, 8500),
				"groceries",
				r() < 0.5 ? "Spar" : "Lidl",
				ctx,
			);

		if (deadlineNight && d !== "2026-11-24")
			add(
				d,
				`23:${between(10, 50)}`,
				between(4800, 6800),
				"delivery",
				"Wolt",
				ctx,
			);

		if (d === BIRTHDAY) {
			planned.push(add(d, "19:30", 14500, "restaurant", "Mazel Tov", ctx));
			add(d, "22:30", 11000, "bars", "Szimpla Kert", ctx);
		} else if ((wd === "fri" && r() < 0.6) || (wd === "sat" && r() < 0.75)) {
			add(d, "22:20", between(6000, 13000), "bars", "Szimpla Kert", ctx);
			if (r() < 0.5)
				add(d, "23:50", between(1900, 3200), "transport", "Bolt", ctx);
		}
		if (wd === "sun" && r() < 0.5)
			add(d, "11:30", between(3800, 5200), "restaurant", "Cserpes Tejivo", ctx);

		if (r() < 0.08)
			add(d, "16:00", between(7000, 15000), "shopping", "Zara", ctx);
	}

	// Pause reflections near the end.
	// 24 Nov (deadline night): paused on Wolt and left it.
	reflections.push({
		category: "delivery",
		alignment: "off_goal",
		decision: "left",
		total: { amount: "5600", currency: "HUF" },
		reason: "I have pasta at home",
		reflectedAt: at("2026-11-24", "22:50"),
	});
	// 30 Nov: a planned coat, continued with a reason.
	const coat = add("2026-11-30", "15:20", 12990, "shopping", "Zara", {
		hoursBooked: 5,
		workout: true,
	});
	reflections.push({
		category: "shopping",
		alignment: "neutral",
		decision: "continued",
		total: { amount: "12990", currency: "HUF" },
		reason: "Winter coat, the old one broke",
		reflectedAt: at("2026-11-30", "15:18"),
		transactionId: coat,
	});
	// 2 Dec (deadline night): continued to Wolt, with a reason (matched by amount).
	const wolt = b.transactions.find(
		(t) => t.merchantName === "Wolt" && t.occurredAt.startsWith("2026-12-02"),
	);
	if (wolt)
		reflections.push({
			category: "delivery",
			alignment: "off_goal",
			decision: "continued",
			total: wolt.money,
			reason: "Deadline at 9am, no time to cook",
			reflectedAt: at("2026-12-02", "23:00"),
		});

	const make = (date: string): ScoreInput => ({
		date,
		transactions: b.transactions,
		contexts: b.contexts,
		goals: [limitGoal, swapGoal, saveGoal],
		reflections,
		plannedTransactionIds: planned,
		exceptionDays: [{ date: BIRTHDAY, label: "Anna's birthday" }],
		fixedCosts: { transactionIds: fixed, categories: ["rent", "bills"] },
	});
	return { b, make, fixed, planned, reflections };
}
