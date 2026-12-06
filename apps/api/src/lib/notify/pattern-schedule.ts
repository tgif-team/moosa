/**
 * The heads-up before a recognised pattern repeats (docs/NOTIFICATIONS.md,
 * "Push 2"). Run like the gym question: an in-process timer that checks the
 * clock. Only users with push turned on; once per pattern per day (the
 * message itself is the record), at most one per user per tick, within the
 * shared daily limit of nudges.
 */
import { db, moosaMessages, pushTokens, sql } from "@moosa/db";
import { nudgesToday } from "../gym/store";
import { MAX_NUDGES_PER_DAY } from "../moosa/rules";
import { speak } from "../moosa/speak";
import { localDay } from "../patterns/similar";
import { fineCategories } from "../patterns/store";
import { pendingDeletionIds } from "../pending-deletion";
import { isQuietTime, patternsDue } from "./pattern-due";
import { loadPatternDay, type PatternDay } from "./pattern-load";

const TICK_MS = 15 * 60_000;

export type PatternTickDeps = {
	/** Everyone with a push token. */
	users: () => Promise<string[]>;
	pendingDeletion: () => Promise<Set<string>>;
	nudgesToday: (userId: string, now: Date) => Promise<number>;
	load: (userId: string, now: Date) => Promise<PatternDay>;
	fine: (userId: string) => Promise<Set<string>>;
	alreadySent: (
		userId: string,
		patternId: string,
		day: string,
	) => Promise<boolean>;
	/** True when a message was written. */
	send: (
		userId: string,
		trigger: { patternId: string; day: string },
		now: Date,
	) => Promise<boolean>;
};

export type PatternSent = { userId: string; patternId: string };

const defaults: PatternTickDeps = {
	users: async () => [
		...new Set(
			(await db.select({ userId: pushTokens.userId }).from(pushTokens)).map(
				(r) => r.userId,
			),
		),
	],
	pendingDeletion: pendingDeletionIds,
	nudgesToday,
	load: loadPatternDay,
	fine: fineCategories,
	alreadySent: async (userId, patternId, day) => {
		const rows = await db
			.select({ id: moosaMessages.id })
			.from(moosaMessages)
			.where(
				sql`${moosaMessages.userId} = ${userId} and ${moosaMessages.trigger}->>'type' = 'pattern' and ${moosaMessages.trigger}->>'patternId' = ${patternId} and ${moosaMessages.trigger}->>'day' = ${day}`,
			)
			.limit(1);
		return rows.length > 0;
	},
	send: async (userId, trigger, now) =>
		(await speak(userId, { type: "pattern", ...trigger }, { at: now })).sent,
};

async function headsUp(
	userId: string,
	now: Date,
	d: PatternTickDeps,
): Promise<PatternSent | null> {
	// Cheap first: nothing is loaded for a user at today's limit.
	if ((await d.nudgesToday(userId, now)) >= MAX_NUDGES_PER_DAY) return null;
	const { patterns, data } = await d.load(userId, now);
	if (!patterns.length) return null;
	const day = localDay(now);
	const due = patternsDue({ patterns, data, now, fine: await d.fine(userId) });
	for (const { id } of due) {
		if (await d.alreadySent(userId, id, day)) continue;
		if (await d.send(userId, { patternId: id, day }, now))
			return { userId, patternId: id };
	}
	return null;
}

/** One tick: in quiet hours it does nothing. */
export async function patternTick(
	now = new Date(),
	deps: Partial<PatternTickDeps> = {},
): Promise<PatternSent[]> {
	if (isQuietTime(now)) return [];
	const d = { ...defaults, ...deps };
	const [users, leaving] = await Promise.all([d.users(), d.pendingDeletion()]);
	const sent: PatternSent[] = [];
	for (const userId of users) {
		if (leaving.has(userId)) continue;
		try {
			const one = await headsUp(userId, now, d);
			if (one) sent.push(one);
		} catch (e) {
			console.warn(
				`[patterns] heads-up skipped: ${e instanceof Error ? e.name : "error"}`,
			);
		}
	}
	return sent;
}

export function startPatternSchedule() {
	let running = false;
	setInterval(() => {
		// A slow tick must not overlap the next one.
		if (running) return;
		running = true;
		patternTick()
			.catch((e) =>
				console.warn(
					`pattern schedule skipped: ${e instanceof Error ? e.name : "error"}`,
				),
			)
			.finally(() => {
				running = false;
			});
	}, TICK_MS).unref();
}
