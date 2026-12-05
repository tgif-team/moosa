import { expo } from "@better-auth/expo";
import { db } from "@moosa/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins";

export const auth = betterAuth({
	database: drizzleAdapter(db, { provider: "pg" }),
	emailAndPassword: { enabled: true },
	plugins: [expo(), bearer()],
	trustedOrigins: [
		"moosa://",
		"exp://",
		"chrome-extension://hlgmmndcjegkkmlldpcoajglcikjoekn",
	],
});
