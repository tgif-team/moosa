import { Hono } from "hono";
import { logger } from "hono/logger";
import { auth } from "./auth";
import { dotwire } from "./dotwire";
import { refreshBankOnOpen } from "./lib/bank/refresh";
import { account } from "./routes/account";
import { balance } from "./routes/balance";
import { bank } from "./routes/bank";
import { breakdown } from "./routes/breakdown";
import { calendar } from "./routes/calendar";
import { chat } from "./routes/chat";
import { checkin } from "./routes/checkin";
import { commitments } from "./routes/commitments";
import { days } from "./routes/days";
import { daysLearn } from "./routes/days-learn";
import { deck } from "./routes/deck";
import { demo } from "./routes/demo";
import { feed } from "./routes/feed";
import { goals } from "./routes/goals";
import { gym } from "./routes/gym";
import { habits } from "./routes/habits";
import { importer } from "./routes/import";
import { money } from "./routes/money";
import { moosaLine } from "./routes/moosa-line";
import { moosaSuggestions } from "./routes/moosa-suggestions";
import { moospause } from "./routes/moospause";
import { nudges } from "./routes/nudges";
import { onboarding } from "./routes/onboarding";
import { moosaOpen } from "./routes/open";
import { moosaOptions } from "./routes/options";
import { patterns } from "./routes/patterns";
import { period } from "./routes/period";
import { profile } from "./routes/profile";
import { purchaseCheck, reflections } from "./routes/purchase-check";
import { purchaseContextRoutes } from "./routes/purchase-context";
import { pushToken } from "./routes/push";
import { review } from "./routes/review";
import { settings } from "./routes/settings";
import { sort } from "./routes/sort";
import { transactions } from "./routes/transactions";
import { trips } from "./routes/trips";
import { workoutRoutes } from "./routes/workouts";

export const app = new Hono()
	.basePath("/api")
	.use(logger())
	.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw))
	.post("/dotwire/presend", (c) => dotwire.handlePresendWebhook(c.req.raw))
	.post("/dotwire/postsend", (c) => dotwire.handlePostSendWebhook(c.req.raw))
	.route("/account", account)
	.route("/balance", balance)
	.route("/calendar", calendar)
	.route("/bank", bank)
	.route("/breakdown", breakdown)
	.route("/chat", chat)
	.route("/checkin", checkin)
	.route("/commitments", commitments)
	.route("/days", days)
	.route("/days", daysLearn)
	.route("/deck", deck)
	.route("/demo", demo)
	.route("/feed", feed)
	.route("/goals", goals)
	.route("/moospause", moospause)
	.route("/gym", gym)
	.route("/habits", habits)
	.route("/import", importer)
	.route("/onboarding", onboarding)
	.route("/moosa", moosaOpen)
	.route("/moosa-line", moosaLine)
	.route("/moosa", moosaSuggestions)
	.route("/moosa", moosaOptions)
	.route("/money", money)
	.route("/nudges", nudges)
	.route("/patterns", patterns)
	.route("/period", period)
	.route("/profile", profile)
	.route("/push-token", pushToken)
	.route("/transactions", transactions)
	.route("/transactions", purchaseContextRoutes)
	.route("/trips", trips)
	.route("/purchase-check", purchaseCheck)
	.route("/reflections", reflections)
	.use("/review/*", refreshBankOnOpen)
	.route("/review", review)
	.route("/settings", settings)
	.route("/sort", sort)
	.route("/workouts", workoutRoutes);

export type AppType = typeof app;
