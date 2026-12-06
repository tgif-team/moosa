import { db } from "@moosa/db";
import { guessFor, savingGuess } from "./lib/categorise/guess";
import { keyOf } from "./lib/categorise/names";
import { resolveStored } from "./lib/categorise/resolve";
import { sharedAnswers } from "./lib/categorise/shared";
import { history } from "./lib/import/history";

const email = process.argv[2];
const account = email
	? await db.query.user.findFirst({ where: (u, { eq }) => eq(u.email, email) })
	: undefined;
if (!account) {
	console.error("unknown user");
	process.exit(1);
}

const since = new Date(Date.now() - 90 * 86_400_000);
const [all, events] = await Promise.all([
	history(account.id),
	db.query.calendarEvents.findMany({
		columns: { kind: true, startsAt: true, endsAt: true },
		where: (e, { and, eq, gte }) =>
			and(
				eq(e.userId, account.id),
				gte(e.startsAt, new Date(+since - 43 * 86_400_000)),
			),
	}),
]);
const bank = all.filter((r) => r.source === "bank" && r.occurredAt >= since);
const open = bank.filter((r) => r.category === null);
const shared = await sharedAnswers([...new Set(open.map(keyOf))]);
const still = open.filter((r) => {
	if (resolveStored(r, shared)) return false;
	const same = all.filter(
		(x) => x.source === "bank" && x.category === null && keyOf(x) === keyOf(r),
	);
	const name = r.merchantName ?? r.merchantRaw;
	return !(savingGuess(name, same) ?? guessFor(r, all, events));
});
const pct = (n: number) =>
	`${bank.length ? Math.round((n / bank.length) * 100) : 0}%`;
console.log(`purchases (bank, last 90 days): ${bank.length}`);
console.log(`need a question now: ${open.length} (${pct(open.length)})`);
console.log(`would still need one: ${still.length} (${pct(still.length)})`);
process.exit(0);
