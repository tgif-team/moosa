// pnpm db:seed [email] [v1|v2]  — seeds one user, or every user when no email
// is given. v2 (the default) is v1 plus income, people, groups and check-ins.
import { db, LATEST_SEED, seedVersionOf } from "@moosa/db";
import { seedDemo } from "./lib/demo-seed";

const args = process.argv.slice(2);
const version = args.map(seedVersionOf).find(Boolean) ?? LATEST_SEED;
const email = args.find((a) => !seedVersionOf(a));
const users = await db.query.user.findMany({
	where: email ? (u, { eq }) => eq(u.email, email) : undefined,
});
if (!users.length) {
	console.error("No matching user. Register one first.");
	process.exit(1);
}
for (const u of users)
	console.log(u.email, version, await seedDemo(u.id, version));
process.exit(0);
