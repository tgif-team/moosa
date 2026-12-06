import assert from "node:assert/strict";
import { test } from "node:test";
import { tierForScore } from "@moosa/shared";
import {
	biggestPull,
	categoryLabel,
	checkInCard,
	contextChips,
	contributorLabel,
	describeGoal,
	formatDate,
	formatDateTime,
	formatMoney,
	formatTime,
	injectedLine,
	keepAmountsTogether,
	learningFraction,
	localDate,
	matchPause,
	momentChips,
	momentLine,
	previousDate,
	purchaseWhen,
	resetLine,
	SAMPLE_NOTIFICATIONS,
	scoreFraction,
	scoreTier,
	sourceLabel,
	splitInsight,
	splitMoney,
	subjectWords,
	sumMoney,
	tierLabel,
	tierTone,
	tiltStep,
} from "../lib/display.ts";

test("scoreTier boundaries", () => {
	assert.equal(scoreTier(100), "good");
	assert.equal(scoreTier(67), "good");
	assert.equal(scoreTier(66), "okay");
	assert.equal(scoreTier(40), "okay");
	assert.equal(scoreTier(39), "low");
	assert.equal(scoreTier(0), "low");
	assert.equal(scoreTier(140), "good");
	assert.equal(scoreTier(-5), "low");
	assert.equal(scoreTier(Number.NaN), "low");
});

test("tierLabel gives the API's word for each tier", () => {
	assert.equal(tierLabel("good"), "In rhythm");
	assert.equal(tierLabel("okay"), "Steady");
	assert.equal(tierLabel("low"), "Off rhythm");
	// The same word the review sends for that score, at every boundary.
	for (const s of [100, 67, 66, 40, 39, 0]) {
		assert.equal(tierLabel(scoreTier(s)), tierForScore(s).label);
	}
});

test("scoreFraction maps 0..100 to 0..1, clamped", () => {
	assert.equal(scoreFraction(0), 0);
	assert.equal(scoreFraction(72), 0.72);
	assert.equal(scoreFraction(100), 1);
	assert.equal(scoreFraction(140), 1);
	assert.equal(scoreFraction(-5), 0);
	assert.equal(scoreFraction(Number.NaN), 0);
});

test("learningFraction is day / total, clamped", () => {
	assert.equal(learningFraction(2), 2 / 7);
	assert.equal(learningFraction(0), 0);
	assert.equal(learningFraction(9), 1);
	assert.equal(learningFraction(3, 4), 0.75);
	assert.equal(learningFraction(Number.NaN), 0);
});

test("splitMoney formats HUF with NBSP thousands and no decimals", () => {
	assert.deepEqual(splitMoney({ amount: "4200", currency: "HUF" }), {
		value: "4 200",
		unit: "Ft",
	});
	assert.deepEqual(splitMoney({ amount: "12480.50", currency: "HUF" }), {
		value: "12 481",
		unit: "Ft",
	});
	assert.deepEqual(splitMoney({ amount: "1250000", currency: "HUF" }), {
		value: "1 250 000",
		unit: "Ft",
	});
	assert.deepEqual(splitMoney({ amount: "0", currency: "HUF" }), {
		value: "0",
		unit: "Ft",
	});
	assert.deepEqual(splitMoney({ amount: "1234.5", currency: "EUR" }), {
		value: "1 234.50",
		unit: "EUR",
	});
	assert.equal(formatMoney({ amount: "450", currency: "HUF" }), "450 Ft");
});

test("describeGoal turns each goal type into a label and a sentence", () => {
	assert.deepEqual(
		describeGoal({
			type: "limit",
			originalWords: "spend less on delivery",
			subject: "delivery",
			cap: { amount: "10000", currency: "HUF" },
			period: "week",
		}),
		{
			kind: "Limit",
			title: "Up to 10\u00A0000\u00A0Ft a week on food delivery",
		},
	);
	assert.deepEqual(
		describeGoal({
			type: "swap",
			originalWords: "cook more",
			situation: "after the gym",
			avoid: "delivery",
			prefer: "a home-cooked meal",
		}),
		{
			kind: "Swap",
			title: "A home-cooked meal instead of delivery, after the gym",
		},
	);
	assert.deepEqual(
		describeGoal({
			type: "save_toward",
			originalWords: "save for a trip",
			target: { amount: "150000", currency: "HUF" },
			by: "2027-03-01",
		}),
		{ kind: "Saving", title: "150\u00A0000\u00A0Ft by 1 March 2027" },
	);
	assert.deepEqual(
		describeGoal({
			type: "save_toward",
			originalWords: "car fund",
			target: { amount: "15000", currency: "HUF" },
			by: "2026-12-13",
			every: "week",
		}),
		{ kind: "Saving", title: "15\u00A0000\u00A0Ft every week" },
	);
	assert.deepEqual(
		describeGoal({
			type: "save_toward",
			originalWords: "car fund",
			target: { amount: "15000", currency: "HUF" },
			by: "2026-12-13",
			every: "week",
			until: "2027-06-30",
		}),
		{
			kind: "Saving",
			title: "15\u00A0000\u00A0Ft every week, until 30 June 2027",
		},
	);
});

test("describeGoal leaves out the catch-all 'other' category", () => {
	assert.equal(
		describeGoal({
			type: "limit",
			originalWords: "spend less",
			subject: "other",
			cap: { amount: "50000", currency: "HUF" },
			period: "month",
		}).title,
		"Up to 50\u00A0000\u00A0Ft a month",
	);
});

test("formatDate reads the date as written, with no time zone shift", () => {
	assert.equal(formatDate("2026-12-31"), "31 December 2026");
	assert.equal(formatDate("2027-01-01"), "1 January 2027");
});

test("tierTone maps the API tier keys onto the design tiers", () => {
	assert.equal(tierTone("green"), "good");
	assert.equal(tierTone("yellow"), "okay");
	assert.equal(tierTone("red"), "low");
});

test("splitInsight separates the summary from the try-tomorrow tip", () => {
	assert.deepEqual(
		splitInsight(
			"Delivery went over this week's limit. Try tomorrow: Plan the evening meal in advance.",
		),
		{
			summary: "Delivery went over this week's limit.",
			tip: "Plan the evening meal in advance.",
		},
	);
	assert.deepEqual(splitInsight("A typical day, close to your usual."), {
		summary: "A typical day, close to your usual.",
		tip: null,
	});
	// The server may append today's room; the screen shows that elsewhere.
	assert.deepEqual(
		splitInsight(
			"Spent 4\u00A0200\u00A0Ft, close to your usual. Try tomorrow: Keep the same rhythm. Today's room for delivery: 2\u00A0000\u00A0Ft.",
		),
		{
			summary: "Spent 4\u00A0200\u00A0Ft, close to your usual.",
			tip: "Keep the same rhythm.",
		},
	);
	assert.deepEqual(
		splitInsight(
			"A typical day, close to your usual. Today's room for delivery: 12.50\u00A0EUR.",
		),
		{ summary: "A typical day, close to your usual.", tip: null },
	);
	// Only a tip: the summary is empty, never the whole string twice.
	assert.deepEqual(splitInsight("try tomorrow: Pause first."), {
		summary: "",
		tip: "Pause first.",
	});
});

test("localDate and formatTime read the clock in Budapest, not UTC", () => {
	// 23:30 UTC on 5 Dec is already 00:30 on 6 Dec in Budapest (UTC+1).
	const lateEvening = new Date("2026-12-05T23:30:00Z");
	assert.equal(localDate(lateEvening), "2026-12-06");
	assert.equal(localDate(new Date("2026-12-05T10:00:00Z")), "2026-12-05");
	assert.equal(formatTime("2026-12-05T22:40:00Z"), "23:40");
	assert.equal(formatTime("2026-07-01T06:05:00Z"), "08:05");
});

const calmContext = {
	transactionId: "t1",
	hoursBooked: 2,
	lastEventEnd: null,
	workoutToday: false,
	hoursSinceLastFoodPurchase: 2,
	deadlineWithin48h: false,
	timeOfDay: "afternoon",
	weekday: "sat",
	locationType: "home",
} as const;

test("contextChips only mentions what is in the snapshot", () => {
	assert.deepEqual(contextChips(calmContext), []);
	assert.deepEqual(
		contextChips({
			...calmContext,
			workoutToday: true,
			hoursBooked: 6.4,
			deadlineWithin48h: true,
			timeOfDay: "night",
			hoursSinceLastFoodPurchase: 7.6,
		}),
		[
			"gym day",
			"6h of classes",
			"deadline soon",
			"late night",
			"8h since food",
		],
	);
	assert.deepEqual(
		contextChips({ ...calmContext, hoursSinceLastFoodPurchase: null }),
		[],
	);
});

test("biggestPull: the one furthest below 60, weighted, gets the pull", () => {
	// Goals is 30 below at 40%: -12. Rhythm is 40 below but only at 20%: -8.
	assert.deepEqual(
		biggestPull([
			{ key: "goals", value: 30, weight: 0.4 },
			{ key: "spending_rhythm", value: 20, weight: 0.2 },
			{ key: "conscious_choices", value: 90, weight: 0.2 },
			{ key: "day_fit", value: 55, weight: 0.2 },
		]),
		{ key: "goals", direction: "down" },
	);
	// The weight decides, not the raw distance.
	assert.deepEqual(
		biggestPull([
			{ key: "goals", value: 50, weight: 0.4 },
			{ key: "spending_rhythm", value: 20, weight: 0.2 },
		]),
		{ key: "spending_rhythm", direction: "down" },
	);
});

test("biggestPull: with nothing below 60, the one furthest above carried it", () => {
	assert.deepEqual(
		biggestPull([
			{ key: "goals", value: 80, weight: 0.4 },
			{ key: "spending_rhythm", value: 95, weight: 0.2 },
			{ key: "conscious_choices", value: 60, weight: 0.2 },
			{ key: "day_fit", value: 70, weight: 0.2 },
		]),
		{ key: "goals", direction: "up" },
	);
});

test("biggestPull: one left out never wins, a tie keeps the fixed order", () => {
	assert.deepEqual(
		biggestPull([
			{ key: "goals", value: null, weight: 0 },
			{ key: "spending_rhythm", value: 10, weight: 0 },
			{ key: "conscious_choices", value: 50, weight: 0.5 },
			{ key: "day_fit", value: 50, weight: 0.5 },
		]),
		{ key: "conscious_choices", direction: "down" },
	);
	assert.equal(
		biggestPull([
			{ key: "goals", value: 60, weight: 0.5 },
			{ key: "day_fit", value: null, weight: 0 },
		]),
		null,
	);
	assert.equal(biggestPull([]), null);
});

test("contributorLabel names the four contributors", () => {
	assert.equal(contributorLabel("goals"), "Goals");
	assert.equal(contributorLabel("spending_rhythm"), "Spending rhythm");
	assert.equal(contributorLabel("conscious_choices"), "Conscious choices");
	assert.equal(contributorLabel("day_fit"), "Day fit");
});

test("sumMoney adds one currency and skips the rest", () => {
	assert.equal(sumMoney([]), null);
	assert.deepEqual(
		sumMoney([
			{ amount: "950.00", currency: "HUF" },
			{ amount: "4200", currency: "HUF" },
			{ amount: "12.50", currency: "EUR" },
		]),
		{ amount: "5150", currency: "HUF" },
	);
});

const limitCheckIn = {
	type: "limit",
	goalId: "g1",
	label: "spend less on delivery",
	subject: "delivery",
	period: "week",
	periodStart: "2026-11-30",
	periodEnd: "2026-12-06",
	cap: { amount: "10000", currency: "HUF" },
	spentSoFar: { amount: "13500", currency: "HUF" },
	evenPaceToDate: { amount: "8571", currency: "HUF" },
	yesterday: { amount: "2200", currency: "HUF" },
	yesterdayShareOfCap: 0.22,
	status: "over_cap",
	todayRoom: { amount: "0", currency: "HUF" },
	daysLeft: 1,
	transactionIds: ["t1"],
} as const;

test("checkInCard turns a limit goal into figures, not sentences", () => {
	assert.deepEqual(checkInCard(limitCheckIn, "Yesterday"), {
		kind: "limit",
		title: "Spend less on delivery",
		status: { label: "Over the limit", tone: "low" },
		headline: {
			value: "13\u00A0500",
			unit: "Ft",
			note: "of 10\u00A0000\u00A0Ft this week",
		},
		// Past the limit the bar is full, and the day keeps its share of it.
		bar: { lead: 0.837, value: 1, rest: false },
		figures: [
			{ label: "Room today", value: "0", unit: "Ft" },
			{ label: "Days left", value: "1", unit: "" },
			{ label: "Spent yesterday", value: "2\u00A0200", unit: "Ft" },
		],
	});
	const under = checkInCard(
		{
			...limitCheckIn,
			status: "under_pace",
			spentSoFar: { amount: "2500", currency: "HUF" },
			yesterday: { amount: "500", currency: "HUF" },
			yesterdayShareOfCap: 0.05,
			todayRoom: { amount: "2500", currency: "HUF" },
			daysLeft: 3,
			period: "month",
		},
		"Today",
	);
	assert.deepEqual(under.status, { label: "Room to spare", tone: "good" });
	assert.equal(under.headline?.note, "of 10\u00A0000\u00A0Ft this month");
	assert.deepEqual(under.bar, { lead: 0.2, value: 0.25, rest: false });
	assert.equal(under.figures[2]?.label, "Spent today");
	// An older day: the room and days left belong to the day after it, so the
	// card keeps only what was spent that day.
	assert.deepEqual(
		checkInCard(limitCheckIn, "Wednesday").figures.map((f) => f.label),
		["Spent Wednesday"],
	);
	// Each pace has its own calm word and tone.
	assert.deepEqual(
		checkInCard({ ...limitCheckIn, status: "on_pace" }, "Today").status,
		{ label: "On pace", tone: "good" },
	);
	assert.deepEqual(
		checkInCard({ ...limitCheckIn, status: "over_pace" }, "Today").status,
		{ label: "Going fast", tone: "okay" },
	);
});

const swapCheckIn = {
	type: "swap",
	goalId: "g2",
	label: "cook more",
	avoid: "delivery",
	prefer: "a home-cooked meal",
	periodStart: "2026-11-30",
	periodEnd: "2026-12-06",
	avoidCount: 1,
	preferCount: 3,
	yesterdayAvoid: 0,
	yesterdayPrefer: 1,
	status: "on_track",
	transactionIds: [],
} as const;

test("checkInCard gives swap and saving goals their own shape", () => {
	assert.deepEqual(checkInCard(swapCheckIn, "Yesterday"), {
		kind: "swap",
		title: "Cook more",
		status: { label: "On track", tone: "good" },
		// A swap leads with how often the better choice won.
		headline: {
			value: "3",
			unit: "of 4",
			note: "A home-cooked meal over delivery",
		},
		// Both sides of the bar are drawn: the choice, then the rest in ink.
		bar: { lead: 0, value: 0.75, rest: true },
		figures: [
			{ label: "A home-cooked meal", value: "3", unit: "" },
			{ label: "Delivery", value: "1", unit: "" },
		],
	});
	assert.deepEqual(
		checkInCard(
			{ ...swapCheckIn, status: "slipping", preferCount: 1, avoidCount: 3 },
			"Yesterday",
		).status,
		{ label: "Mixed", tone: "okay" },
	);
	// Nothing bought either way: no bar and no zeroes dressed up as progress.
	const quiet = checkInCard(
		{ ...swapCheckIn, status: "no_data", preferCount: 0, avoidCount: 0 },
		"Yesterday",
	);
	assert.deepEqual(quiet.status, { label: "No data yet", tone: null });
	assert.equal(quiet.headline, null);
	assert.equal(quiet.bar, null);
	assert.deepEqual(quiet.figures, []);

	assert.deepEqual(
		checkInCard(
			{
				type: "save_toward",
				goalId: "g3",
				label: "save for a trip",
				target: { amount: "150000", currency: "HUF" },
				by: "2027-03-01",
				daysLeft: 86,
				perDayNeeded: { amount: "1744", currency: "HUF" },
				status: "untracked",
			},
			"Yesterday",
		),
		{
			kind: "save_toward",
			title: "Save for a trip",
			status: { label: "Saving", tone: null },
			headline: {
				value: "150\u00A0000",
				unit: "Ft",
				note: "by 1 March 2027",
			},
			bar: null,
			figures: [
				{ label: "A day to get there", value: "1\u00A0744", unit: "Ft" },
				{ label: "Days left", value: "86", unit: "" },
			],
		},
	);
	const weekly = checkInCard(
		{
			type: "save_toward",
			goalId: "g4",
			label: "car fund",
			target: { amount: "15000", currency: "HUF" },
			by: "2026-12-13",
			every: "week",
			daysLeft: 3,
			perDayNeeded: { amount: "5000", currency: "HUF" },
			status: "untracked",
		},
		"Yesterday",
	);
	assert.equal(weekly.headline?.note, "this week, by 13 December 2026");
	assert.equal(
		weekly.figures.some((f) => f.label === "Until"),
		false,
	);
	const ending = checkInCard(
		{
			type: "save_toward",
			goalId: "g4",
			label: "car fund",
			target: { amount: "15000", currency: "HUF" },
			by: "2026-12-13",
			every: "week",
			until: "2027-06-30",
			daysLeft: 3,
			perDayNeeded: { amount: "5000", currency: "HUF" },
			status: "untracked",
		},
		"Yesterday",
	);
	assert.equal(ending.headline?.note, "this week, by 13 December 2026");
	assert.deepEqual(ending.figures.at(-1), {
		label: "Until",
		value: "30 June 2027",
		unit: "",
	});

	const tracked = checkInCard(
		{
			type: "save_toward",
			goalId: "g5",
			label: "car fund",
			target: { amount: "200000", currency: "HUF" },
			by: "2027-03-01",
			daysLeft: 86,
			perDayNeeded: { amount: "1000", currency: "HUF" },
			saved: { amount: "120000", currency: "HUF" },
			status: "on_track",
		},
		"Yesterday",
	);
	assert.deepEqual(tracked.status, { label: "On track", tone: "good" });
	assert.equal(tracked.bar?.value, 0.6);
	assert.ok(
		tracked.headline?.note
			.replace(/[^\x20-\x7e]/g, " ")
			.startsWith("of 200 000 Ft, by "),
	);
});

// ---- Transaction detail ----

test("formatDateTime gives the Budapest day and time of a purchase", () => {
	assert.equal(
		formatDateTime("2026-12-05T22:40:00Z"),
		"5 December 2026, 23:40",
	);
	// 23:30 UTC is already the next day in Budapest.
	assert.equal(
		formatDateTime("2026-12-05T23:30:00Z"),
		"6 December 2026, 00:30",
	);
});

test("categoryLabel and sourceLabel read as plain words", () => {
	assert.equal(categoryLabel("fast_food"), "Fast food");
	assert.equal(categoryLabel("delivery"), "Food delivery");
	assert.equal(categoryLabel(null), "No category yet");
	assert.equal(sourceLabel("notification"), "Bank notification");
	// Demo scaffolding is not something to show on screen.
	assert.equal(sourceLabel("injected"), null);
	assert.equal(sourceLabel("seed"), null);
	assert.equal(sourceLabel("import"), "Imported statement");
	assert.equal(sourceLabel("manual"), "Added by hand");
	assert.equal(sourceLabel("bank"), "Your bank");
});

test("momentLine always has something to say, and skips an unknown place", () => {
	assert.equal(momentLine(calmContext), "Saturday afternoon, at home");
	assert.equal(
		momentLine({
			...calmContext,
			weekday: "mon",
			timeOfDay: "night",
			locationType: "other",
		}),
		"Monday night",
	);
	assert.equal(
		momentLine({ ...calmContext, weekday: "wed", locationType: "campus" }),
		"Wednesday afternoon, on campus",
	);
	// Bank and statement rows have a date but no time: never guess one.
	assert.equal(
		momentLine({ ...calmContext, timeOfDay: null }),
		"Saturday, at home",
	);
	assert.equal(
		momentLine({ ...calmContext, timeOfDay: null, locationType: "other" }),
		"Saturday",
	);
});

test("purchaseWhen leaves the time out when the source had none", () => {
	assert.equal(
		purchaseWhen("2026-12-05T11:00:00Z", calmContext),
		"5 December 2026, 12:00",
	);
	assert.equal(
		purchaseWhen("2026-12-05T11:00:00Z", { ...calmContext, timeOfDay: null }),
		"5 December 2026",
	);
});

test("momentChips says whether classes were over, in Budapest time", () => {
	const at = "2026-12-05T19:00:00Z";
	assert.deepEqual(momentChips(calmContext, at), []);
	const busy = {
		...calmContext,
		workoutToday: true,
		hoursBooked: 6,
		lastEventEnd: "2026-12-05T17:30:00Z",
	};
	assert.deepEqual(momentChips(busy, at), [
		"gym day",
		"6h of classes",
		"classes ended 18:30",
	]);
	// The snapshot holds the day's last class, which can still be ahead.
	assert.deepEqual(momentChips(busy, "2026-12-05T09:00:00Z"), [
		"gym day",
		"6h of classes",
		"classes until 18:30",
	]);
	// Without a purchase time there is no telling whether classes were over.
	assert.deepEqual(momentChips({ ...busy, timeOfDay: null }, at), [
		"gym day",
		"6h of classes",
	]);
	// The moment line already says "night".
	assert.deepEqual(momentChips({ ...calmContext, timeOfDay: "night" }, at), []);
});

test("previousDate steps back one calendar day", () => {
	assert.equal(previousDate("2026-12-05"), "2026-12-04");
	assert.equal(previousDate("2026-03-01"), "2026-02-28");
	assert.equal(previousDate("2027-01-01"), "2026-12-31");
});

const purchase = {
	id: "t1",
	money: { amount: "4200", currency: "HUF" },
	merchantRaw: "WOLT*BUDAPEST",
	merchantName: "Wolt",
	category: "delivery",
	occurredAt: "2026-12-05T22:40:00Z",
	source: "notification",
} as const;

const pause = {
	checkId: "c1",
	site: "wolt.com",
	pageTitle: "Checkout",
	items: [{ name: "Burger menu", price: null }],
	total: { amount: "4000", currency: "HUF" },
	category: "delivery",
	alignment: "off_goal",
	question: "Is this the dinner you planned?",
	goalWords: "spend less on delivery",
	createdAt: "2026-12-05T22:30:00Z",
	reflection: {
		reason: "Deadline night, no time to cook",
		decision: "continued",
		createdAt: "2026-12-05T22:31:00Z",
	},
} as const;

test("matchPause pairs a purchase with the pause that led to it", () => {
	assert.equal(matchPause(purchase, [pause])?.checkId, "c1");
	// Same rule as the score engine: same day, same category, total within 15%.
	assert.equal(
		matchPause(purchase, [
			{ ...pause, total: { amount: "3000", currency: "HUF" } },
		]),
		null,
	);
	assert.equal(matchPause(purchase, [{ ...pause, category: "coffee" }]), null);
	assert.equal(
		matchPause(purchase, [
			{
				...pause,
				reflection: { ...pause.reflection, createdAt: "2026-12-04T22:31:00Z" },
			},
		]),
		null,
	);
	// A pause the user walked away from did not lead to a purchase.
	assert.equal(
		matchPause(purchase, [
			{ ...pause, reflection: { ...pause.reflection, decision: "left" } },
		]),
		null,
	);
	assert.equal(matchPause(purchase, [{ ...pause, reflection: null }]), null);
	assert.equal(matchPause(purchase, [{ ...pause, total: null }]), null);
	assert.equal(matchPause({ ...purchase, category: null }, [pause]), null);
	assert.equal(matchPause(purchase, []), null);
	// Category spelling differs between the two APIs ("Fast food" vs "fast_food").
	assert.equal(
		matchPause({ ...purchase, category: "fast_food" }, [
			{ ...pause, category: "Fast Food" },
		])?.checkId,
		"c1",
	);
	assert.equal(
		matchPause({ ...purchase, category: "fast_food" }, [
			{ ...pause, category: "Fast-food" },
		])?.checkId,
		"c1",
	);
	// Two pauses fit: the one answered first wins, as in the score engine.
	assert.equal(
		matchPause(purchase, [
			{
				...pause,
				checkId: "opened-first",
				createdAt: "2026-12-05T22:00:00Z",
				reflection: { ...pause.reflection, createdAt: "2026-12-05T22:35:00Z" },
			},
			pause,
		])?.checkId,
		"c1",
	);
});

// The shape of a real OTP purchase notification, as the API's parser reads it
// (apps/api/src/lib/notification.ts).
const OTP_PURCHASE =
	/^-\d{1,3}( \d{3})* Ft értékben sikeresen vásároltál a(\(z\))? .+ (kereskedőnél|webshopjában)\.$/;

test("the sample notifications are ones the API can read", () => {
	assert.ok(SAMPLE_NOTIFICATIONS.length >= 2);
	const merchants = new Set(SAMPLE_NOTIFICATIONS.map((n) => n.merchant));
	assert.equal(merchants.size, SAMPLE_NOTIFICATIONS.length);
	for (const sample of SAMPLE_NOTIFICATIONS) {
		assert.match(sample.text, OTP_PURCHASE);
		assert.ok(sample.text.length <= 500);
		// The row shows a merchant and an amount: both must be what the
		// notification itself says, or the preview would not match the purchase.
		const amount = /^-([\d ]+) Ft/.exec(sample.text)?.[1]?.replace(/ /g, "");
		assert.equal(amount, sample.money.amount);
		assert.equal(sample.money.currency, "HUF");
		assert.ok(sample.text.includes(sample.merchant.toUpperCase()));
	}
});

test("injectedLine names the purchase that was added", () => {
	assert.equal(
		injectedLine({ ...purchase, source: "injected" }),
		"Wolt, 4\u00A0200\u00A0Ft is on Today now.",
	);
	assert.equal(
		injectedLine({ ...purchase, merchantName: null, source: "injected" }),
		"WOLT*BUDAPEST, 4\u00A0200\u00A0Ft is on Today now.",
	);
	// Sending the same sample again must still look like something happened.
	assert.equal(
		injectedLine({ ...purchase, source: "injected" }, 3),
		"Wolt, 4\u00A0200\u00A0Ft is on Today now. 3 sent so far.",
	);
});

test("resetLine counts what the seed put back", () => {
	assert.equal(
		resetLine({ transactions: 212, calendarEvents: 80, workouts: 31 }),
		"Back to the seeded state: 212 purchases, 80 calendar events and 31 workouts.",
	);
	assert.equal(
		resetLine({ transactions: 1, calendarEvents: 1, workouts: 1 }),
		"Back to the seeded state: 1 purchase, 1 calendar event and 1 workout.",
	);
});

// ---- Tilt ----

const upright = { x: 0, y: -1, z: 0 };

test("tiltStep treats the way the phone is first held as neutral", () => {
	const first = tiltStep(null, { x: 0.2, y: -0.7, z: -0.6 });
	assert.equal(first.x, 0);
	assert.equal(first.y, 0);
});

test("tiltStep follows a tilt smoothly and never past the edge", () => {
	let state = tiltStep(null, upright);
	// One reading moves it only part of the way: no jump on a jolt.
	state = tiltStep(state, { x: 0.35, y: -1, z: 0 });
	assert.ok(state.x > 0 && state.x < 0.3);
	for (let i = 0; i < 30; i++)
		state = tiltStep(state, { x: 0.35, y: -1, z: 0 });
	assert.ok(state.x > 0.8);
	for (let i = 0; i < 30; i++) state = tiltStep(state, { x: 3, y: 3, z: 0 });
	assert.ok(state.x <= 1 && state.y <= 1);
	for (let i = 0; i < 30; i++) state = tiltStep(state, { x: -3, y: -3, z: 0 });
	assert.ok(state.x >= -1 && state.y >= -1);
});

test("tiltStep stays still for the small tremor of a hand", () => {
	let state = tiltStep(null, upright);
	for (let i = 0; i < 60; i++)
		state = tiltStep(state, { x: i % 2 ? 0.015 : -0.015, y: -1, z: 0 });
	assert.equal(state.x, 0);
	assert.equal(state.y, 0);
});

test("tiltStep settles back when the phone is held at a new angle", () => {
	let state = tiltStep(null, upright);
	for (let i = 0; i < 3000; i++)
		state = tiltStep(state, { x: 0.3, y: -0.8, z: 0 });
	assert.ok(Math.abs(state.x) < 0.05);
	assert.ok(Math.abs(state.y) < 0.05);
});

test("tiltStep ignores a reading that is not a number", () => {
	const state = tiltStep(tiltStep(null, upright), { x: 0.2, y: -1, z: 0 });
	assert.deepEqual(tiltStep(state, { x: Number.NaN, y: 0, z: 0 }), state);
	assert.deepEqual(tiltStep(null, { x: Number.NaN, y: 0, z: 0 }), {
		x: 0,
		y: 0,
		restX: 0,
		restY: 0,
	});
});

test("category keys read as words on goal cards and titles (#65)", () => {
	assert.equal(
		checkInCard(
			{ ...limitCheckIn, label: "Up to 8 000 Ft a week on fast_food" },
			"Yesterday",
		).title,
		"Up to 8 000 Ft a week on fast food",
	);
	assert.equal(
		checkInCard({ ...limitCheckIn, label: "fast_food" }, "Yesterday").title,
		"Fast food",
	);
	assert.equal(
		describeGoal({
			type: "limit",
			originalWords: "less junk",
			subject: "fast_food",
			cap: { amount: "8000", currency: "HUF" },
			period: "week",
		}).title,
		"Up to 8 000 Ft a week on fast food",
	);
	assert.equal(subjectWords("fast_food"), "fast food");
	assert.equal(categoryLabel("fast_food"), "Fast food");
});

test("server amounts never break across lines (#65)", () => {
	assert.equal(
		keepAmountsTogether(
			"limit (8 480 Ft of 8 000 Ft), 12 345 678 Ft, 4 of 5 days",
		),
		"limit (8 480 Ft of 8 000 Ft), 12 345 678 Ft, 4 of 5 days",
	);
	assert.equal(
		splitInsight("Spent 9 680 Ft. Try tomorrow: rest.").summary,
		"Spent 9 680 Ft.",
	);
});
