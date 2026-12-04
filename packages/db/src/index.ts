import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

export const db = drizzle(process.env.DATABASE_URL as string, { schema });
export { and, desc, eq, or, type SQL, sql } from "drizzle-orm";
export * from "./schema";
