import { and, db, eq, inArray, transactions, user } from "@moosa/db";
import { brandAtWordStart } from "../src/lib/categorise/brands";
import { keyOf } from "../src/lib/categorise/names";
import { SHARED_CONFIDENCE, sharedDetails } from "../src/lib/categorise/shared";

const [email, count] = process.argv.slice(2);
const n = Number(count ?? 50);
if (!email || !(n > 0)) {
	console.error(
		"Usage: tsx --env-file=../../.env scripts/spot-check.ts <email> [n=50]",
	);
	process.exit(1);
}

const [me] = await db
	.select({ id: user.id })
	.from(user)
	.where(eq(user.email, email));
if (!me) {
	console.error(`No user with email ${email}`);
	process.exit(1);
}

const rows = await db
	.select()
	.from(transactions)
	.where(
		and(
			eq(transactions.userId, me.id),
			inArray(transactions.source, ["bank", "import"]),
		),
	);
const outgoing = rows.filter((r) => Number(r.amount) > 0);
const since = Date.now() - 90 * 86_400_000;
const recent = outgoing.filter((r) => r.occurredAt.getTime() >= since);
const sample = recent.sort(() => Math.random() - 0.5).slice(0, n);

const shared = await sharedDetails([...new Set(outgoing.map(keyOf))]);
const mask = (s: string) => s.replace(/\d{5,}/g, (d) => "#".repeat(d.length));
const cell = (s: string | null) => (s ?? "").replace(/\|/g, "/");
const day = (r: (typeof rows)[number]) =>
	r.occurredAt.toISOString().slice(0, 10);

console.log(
	`## Random purchases (${sample.length} of ${recent.length}, last 90 days)\n`,
);
console.log("| date | raw | shown name | category | guess? |");
console.log("|---|---|---|---|---|");
for (const r of sample) {
	const answer = shared.get(keyOf(r));
	const guess =
		!!r.category &&
		answer !== undefined &&
		answer.confidence < SHARED_CONFIDENCE &&
		answer.category === r.category;
	console.log(
		`| ${day(r)} | ${cell(mask(r.merchantRaw))} | ${cell(r.merchantName ?? r.merchantRaw)} | ${r.category ?? ""} | ${guess ? "yes" : ""} |`,
	);
}

const missed = outgoing.filter(
	(r) =>
		!brandAtWordStart(r.merchantRaw) &&
		(r.category === null || r.category === "transfer"),
);
console.log(
	`\n## Outgoing with no brand and no category or "transfer" (${missed.length})\n`,
);
console.log("| date | raw | shown name | category | guess? |");
console.log("|---|---|---|---|---|");
for (const r of missed.slice(0, n)) {
	console.log(
		`| ${day(r)} | ${cell(mask(r.merchantRaw))} | ${cell(r.merchantName ?? r.merchantRaw)} | ${r.category ?? ""} | |`,
	);
}

console.log(
	`\nRenamed: ${outgoing.filter((r) => r.merchantName && r.merchantName !== r.merchantRaw).length} of ${outgoing.length} outgoing. Transfer: ${outgoing.filter((r) => r.category === "transfer").length}.`,
);
process.exit(0);
