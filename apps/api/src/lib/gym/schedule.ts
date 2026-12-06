// The weekly gym question (#145, Péter's point 7): on Sunday evening, users
// who might train get one push, "Did you get to the gym this week?". Run
// like the bank refresh: an in-process timer that checks the clock. Each
// user is asked at most once a week (the claim is a row in gym_checkins),
// only with push turned on, and not on a day Moosa already used up its
// nudges. The push goes through `notify` (lib/notify), so the user's switch,
// quiet hours and the shared daily limit apply too.
import { db, pushTokens } from "@moosa/db";
import { GYM_PUSH_TYPE, GYM_QUESTION } from "@moosa/shared";
import { MAX_NUDGES_PER_DAY } from "../moosa/rules";
import {
	isQuietHours,
	type NotifyReason,
	type NotifyResult,
	notify,
} from "../notify/notify";
import { claimWeek, nudgesToday as countNudges, membershipOf } from "./store";
import { currentWeek, isAskTime } from "./week";

const TICK_MS = 15 * 60_000;

export type AskResult =
	| { asked: true; week: string; devices: number }
	| {
			asked: false;
			week: string;
			reason:
				| "no_membership"
				| "no_push"
				| "already_asked"
				/** `notify` said no; "daily_limit" also before the claim. */
				| NotifyReason;
	  };

export type AskDeps = {
	potentiallyTrains: (userId: string, now: Date) => Promise<boolean>;
	devices: (userId: string) => Promise<number>;
	nudgesToday: (userId: string, now: Date) => Promise<number>;
	claim: (userId: string, week: string, now: Date) => Promise<boolean>;
	push: (
		userId: string,
		push: ReturnType<typeof gymPush>,
		now: Date,
	) => Promise<NotifyResult>;
};

const tokenCount = async (userId: string) =>
	(
		await db.query.pushTokens.findMany({
			columns: { token: true },
			where: (t, { eq }) => eq(t.userId, userId),
		})
	).length;

export const askDefaults: AskDeps = {
	potentiallyTrains: async (userId, now) =>
		(await membershipOf(userId, now)).potentiallyTrains,
	devices: tokenCount,
	nudgesToday: countNudges,
	claim: claimWeek,
	push: (userId, push, now) =>
		notify(
			userId,
			{ type: GYM_PUSH_TYPE, key: push.data.week, ...push },
			{ now },
		),
};

export const gymPush = (week: string) => ({
	body: GYM_QUESTION,
	data: { type: GYM_PUSH_TYPE as typeof GYM_PUSH_TYPE, week },
});

/** Asks one user this week's question, if every rule allows it. */
export async function askUser(
	userId: string,
	now: Date,
	deps: Partial<AskDeps> = {},
): Promise<AskResult> {
	const d = { ...askDefaults, ...deps };
	const week = currentWeek(now);
	if (!(await d.potentiallyTrains(userId, now)))
		return { asked: false, week, reason: "no_membership" };
	if ((await d.devices(userId)) === 0)
		return { asked: false, week, reason: "no_push" };
	if ((await d.nudgesToday(userId, now)) >= MAX_NUDGES_PER_DAY)
		return { asked: false, week, reason: "daily_limit" };
	// The ask window reaches into quiet hours: don't use up the week's claim
	// on a push that cannot go out.
	if (isQuietHours(now)) return { asked: false, week, reason: "quiet" };
	if (!(await d.claim(userId, week, now)))
		return { asked: false, week, reason: "already_asked" };
	const result = await d.push(userId, gymPush(week), now);
	if (!result.sent) return { asked: false, week, reason: result.reason };
	return { asked: true, week, devices: result.devices };
}

/** One tick: outside Sunday evening it does nothing. */
export async function gymTick(
	now = new Date(),
	deps: Partial<AskDeps> & { users?: () => Promise<string[]> } = {},
): Promise<AskResult[]> {
	if (!isAskTime(now)) return [];
	const users = (await deps.users?.()) ?? [
		...new Set(
			(await db.select({ userId: pushTokens.userId }).from(pushTokens)).map(
				(r) => r.userId,
			),
		),
	];
	const results: AskResult[] = [];
	for (const userId of users) {
		try {
			results.push(await askUser(userId, now, deps));
		} catch (e) {
			console.warn(
				`[gym] ask skipped: ${e instanceof Error ? e.name : "error"}`,
			);
		}
	}
	return results;
}

export function startGymSchedule() {
	setInterval(() => {
		gymTick().catch((e) =>
			console.warn(
				`gym schedule skipped: ${e instanceof Error ? e.name : "error"}`,
			),
		);
	}, TICK_MS).unref();
}
