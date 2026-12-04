// pnpm db:seed [email]  — seeds one user, or every user when no email is given.
import { db, seedUser } from "@moosa/db";

const email = process.argv[2];
const users = await db.query.user.findMany({
	where: email ? (u, { eq }) => eq(u.email, email) : undefined,
});
if (!users.length) {
	console.error("No matching user. Register one first.");
	process.exit(1);
}
for (const u of users) console.log(u.email, await seedUser(u.id));
process.exit(0);
