import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

export const db = drizzle(process.env.DATABASE_URL as string, { schema });

// `$client` is undefined without DATABASE_URL (tests in CI), hence the `?.`.
// A dropped connection emits `error`; with no listener Node exits (#187). The
// pool replaces the connection on the next query. Message only: the error
// object carries the client, password included.
db.$client?.on("error", (error) => {
	console.warn(`[db] connection lost: ${error.message}`);
});
// The pool only listens while a connection is idle, so one that drops inside a
// transaction needs its own listener. The query in flight still rejects.
db.$client?.on("connect", (client) => {
	client.on("error", () => {});
});
