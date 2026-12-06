// pnpm --filter @moosa/api days-report <email>
//
// What "Your days" (#239) would show one user, from their real data, without
// changing anything: it only reads, calls no AI, and prints no event titles,
// shop names or amounts of single purchases. Made so the person whose data it
// is can run it on the server and share the output.
//
// On the server: docker compose -f compose.prod.yaml exec api \
//   pnpm exec tsx src/days-report.ts <email>
import { db } from "@moosa/db";
import { patternTitle } from "@moosa/shared";
import { buildDay, mainCurrency } from "./lib/days/build";
import { compareDays } from "./lib/days/compare";
import { careSentence } from "./lib/patterns/care";
import { detectPatterns } from "./lib/patterns/detect";
import { ruleSentence, usesOf } from "./lib/patterns/explain";
import { historyOf } from "./lib/patterns/rows";
import { localDay, shiftDay } from "./lib/patterns/similar";
import { todayIn } from "./lib/review/dates";
import { loadRawWindow } from "./lib/review/load";

const email = process.argv[2];
if (!email) {
	console.error("Usage: days-report <email>");
	process.exit(1);
}
const user = await db.query.user.findFirst({
	where: (u, { eq }) => eq(u.email, email),
});
if (!user) {
	console.error("No user with that email.");
	process.exit(1);
}

const now = new Date();
const today = todayIn(now);
const raw = await loadRawWindow(user.id, shiftDay(today, -13), today);
const spending = raw.transactions.filter((t) => Number(t.amount) > 0);
const currency = mainCurrency(spending);
const history = historyOf(raw, now);
const timed = spending.filter((t) => !t.dateOnly).length;

console.log(`# Your days report, ${today}`);
console.log(
	`Calendar events in window: ${raw.events.length} (${raw.events.filter((e) => e.kind === "class").length} timed, ${raw.events.filter((e) => e.kind === "deadline").length} deadlines, ${raw.events.filter((e) => e.kind === "all_day").length} all-day)`,
);
console.log(`Workouts in window: ${raw.workouts.length}`);
console.log(
	`Purchases in window: ${spending.length} (${timed} with a time, ${spending.length - timed} date only); sources: ${[
		...new Set(spending.map((t) => t.source)),
	].join(", ")}`,
);
console.log(`Days of history the detector reads: ${history.days.length}`);

const detection = detectPatterns(raw, now);
console.log(
	`\n## Patterns (${detection.learning ? "still learning" : `${detection.patterns.length} found`})`,
);
for (const p of detection.patterns)
	console.log(
		`- ${patternTitle(p)} [${p.situation.kind}; uses: ${usesOf(p.situation).join(", ") || "purchases only"}]\n  ${careSentence(p) ?? ruleSentence(p)}\n  days: ${p.evidence.map((e) => e.date).join(", ")}`,
	);

const comparisons = compareDays(raw, now);
console.log(`\n## Busy and free days (${comparisons.length})`);
for (const c of comparisons)
	console.log(`- ${c.sentence} (${c.busy.days} busy, ${c.free.days} free)`);

console.log("\n## The last 14 days (no titles)");
const input = {
	events: raw.events,
	workouts: raw.workouts,
	transactions: raw.transactions,
	patternDays: new Map<string, string[]>(),
	comparisonDays: new Map<string, string[]>(),
};
for (let d = today, i = 0; i < 14; i++, d = shiftDay(d, -1)) {
	const day = buildDay(d, input, currency);
	console.log(
		`${d} booked ${day.bookedHours} h${day.lastEnd ? ` until ${day.lastEnd}` : ""}, ${day.events.filter((e) => e.due).length} due, ${day.workouts.length} workouts, ${day.purchases.length} purchases (${day.purchases.filter((p) => p.minutes !== null).length} timed), heaviness ${day.heaviness ?? "n/a"}`,
	);
}
console.log(
	`\nFirst event: ${raw.events.length ? localDay(raw.events.map((e) => e.startsAt).sort((a, b) => a.getTime() - b.getTime())[0] as Date) : "none"}`,
);
process.exit(0);
