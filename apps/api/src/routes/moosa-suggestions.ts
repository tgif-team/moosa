import { Hono } from "hono";
import { auth } from "../auth";
import { chipsFor, type ReportData } from "../lib/moosa/report";
import { loadReportData } from "../lib/moosa/report-load";
import { todayIn } from "../lib/review/dates";
import { addDays } from "../lib/score/util";

/**
 * `GET /moosa/suggestions` (#224 D8): up to 3 questions this user can ask
 * Ask Moosa and get answered from their own data, for the empty chat. Worked
 * out on the server from stored data; nothing goes to an AI service.
 */
export function moosaSuggestionsRouter(
	load: (userId: string, from: string, to: string) => Promise<ReportData> = (
		userId,
		from,
		to,
	) => loadReportData(userId, from, to, addDays(to, -7), false),
	now: () => Date = () => new Date(),
) {
	return new Hono().get("/suggestions", async (c) => {
		const session = await auth.api.getSession({ headers: c.req.raw.headers });
		if (!session) return c.json({ error: "Unauthorized" }, 401);
		const today = todayIn(now());
		try {
			const data = await load(
				session.user.id,
				addDays(`${today.slice(0, 8)}01`, -100),
				today,
			);
			return c.json({ suggestions: chipsFor(data, today, "en") });
		} catch {
			console.warn("[moosa] suggestions not read");
			return c.json({ suggestions: [] });
		}
	});
}

export const moosaSuggestions = moosaSuggestionsRouter();
