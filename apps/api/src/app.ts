import { Hono } from "hono";
import { auth } from "./auth";
import { dotwire } from "./dotwire";
import { refreshBankOnOpen } from "./lib/bank/refresh";
import { bank } from "./routes/bank";
import { calendar } from "./routes/calendar";
import { chat } from "./routes/chat";
import { demo } from "./routes/demo";
import { goals } from "./routes/goals";
import { habits } from "./routes/habits";
import { importer } from "./routes/import";
import { onboarding } from "./routes/onboarding";
import { posts } from "./routes/posts";
import { profile } from "./routes/profile";
import { purchaseCheck, reflections } from "./routes/purchase-check";
import { review } from "./routes/review";
import { settings } from "./routes/settings";
import { transactions } from "./routes/transactions";
import { users } from "./routes/users";

export const app = new Hono()
	.basePath("/api")
	.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw))
	.post("/dotwire/presend", (c) => dotwire.handlePresendWebhook(c.req.raw))
	.post("/dotwire/postsend", (c) => dotwire.handlePostSendWebhook(c.req.raw))
	.route("/calendar", calendar)
	.route("/bank", bank)
	.route("/chat", chat)
	.route("/demo", demo)
	.route("/goals", goals)
	.route("/habits", habits)
	.route("/import", importer)
	.route("/onboarding", onboarding)
	.route("/profile", profile)
	.route("/transactions", transactions)
	.route("/posts", posts)
	.route("/purchase-check", purchaseCheck)
	.route("/reflections", reflections)
	.use("/review/*", refreshBankOnOpen)
	.route("/review", review)
	.route("/settings", settings)
	.route("/users", users);

export type AppType = typeof app;
