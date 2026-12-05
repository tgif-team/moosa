// Demo bank CSV for simulator A's head start (#143).
//
//   node tools/demo-csv/make.mjs [last-day]
//
// Takes the six-week Revolut sample from the API tests, moves it forward by
// whole weeks (so every purchase keeps its weekday) and drops the rows after
// `last-day`, so the file runs up to that day. `last-day` defaults to
// yesterday in Budapest: run it on the demo morning, or with the date the
// day before the demo. Writes tools/demo-csv/revolut-demo.csv.
// Invented data only: no real person, bank or account.
import { readFileSync, writeFileSync } from "node:fs";

const here = new URL(".", import.meta.url);
const source = new URL(
	"../../apps/api/test/fixtures/revolut-6-weeks.csv",
	here,
);
const target = new URL("revolut-demo.csv", here);

const DAY_MS = 86_400_000;
const budapestDate = (instant) =>
	new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(
		instant,
	);
const lastDay = process.argv[2] ?? budapestDate(Date.now() - DAY_MS);
if (!/^\d{4}-\d{2}-\d{2}$/.test(lastDay)) {
	console.error(`Expected a date like 2026-12-05, got "${lastDay}".`);
	process.exit(1);
}

const dayNumber = (date) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const fromDayNumber = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);

const [header, ...rows] = readFileSync(source, "utf8").trimEnd().split("\n");
const cols = header.split(",");
const started = cols.indexOf("Started Date");
const completed = cols.indexOf("Completed Date");

const cells = rows.map((r) => r.split(","));
const sourceLast = Math.max(...cells.map((c) => dayNumber(c[started].slice(0, 10))));
const weeks = Math.ceil((dayNumber(lastDay) - sourceLast) / 7);
const shift = weeks * 7;

/** "2026-11-28 15:23:00" moved by `shift` days; empty stays empty. */
const moved = (value) =>
	value
		? `${fromDayNumber(dayNumber(value.slice(0, 10)) + shift)}${value.slice(10)}`
		: value;

const out = cells
	.map((c) => {
		c[started] = moved(c[started]);
		c[completed] = moved(c[completed]);
		return c;
	})
	.filter((c) => c[started].slice(0, 10) <= lastDay);

writeFileSync(target, `${[header, ...out.map((c) => c.join(","))].join("\n")}\n`);
const dates = out.map((c) => c[started].slice(0, 10)).sort();
console.log(
	`${out.length} rows, ${dates[0]} to ${dates.at(-1)} (moved ${weeks} week${Math.abs(weeks) === 1 ? "" : "s"}) -> ${target.pathname}`,
);
