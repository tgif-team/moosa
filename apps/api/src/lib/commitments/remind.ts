// The evening reminder (#266, Péter's D9): on the day a ticked step is for,
// one gentle push around 18:00 Budapest, "Still on for today: let KFC wait
// a day?". Like the gym question: an in-process timer that checks the
// clock, only with push turned on, never past Moosa's daily nudge limit,
// and each step at most once (the claim is `reminded_at`).
import { and, db, eq, insightCommitments, isNull } from "@moosa/db";
import { COMMITMENT_PUSH_TYPE } from "@moosa/shared";
import { nudgesToday } from "../gym/store";
import { pushToUser } from "../moosa/push";
import { MAX_NUDGES_PER_DAY } from "../moosa/rules";
import { REVIEW_TIME_ZONE } from "../review/load";
import { promiseWords, type StoredStep } from "./followup";
import { localToday } from "./service";

const TICK_MS = 15 * 60_000;
export const REMIND_HOUR = 18;

export function reminderBody(step: StoredStep, currency = "HUF"): string {
	return `Still on for today: ${promiseWords(step, currency)}?`;
}

const hourIn = (now: Date) =>
	Number(
		new Intl.DateTimeFormat("en-GB", {
			timeZone: REVIEW_TIME_ZONE,
			hour: "2-digit",
			hourCycle: "h23",
		}).format(now),
	);

export type RemindDeps = {
	due: (
		today: string,
	) => Promise<{ id: string; userId: string; step: unknown }[]>;
	nudgesToday: (userId: string, now: Date) => Promise<number>;
	claim: (id: string, now: Date) => Promise<boolean>;
	push: (
		userId: string,
		push: { body: string; data: Record<string, unknown> },
	) => Promise<number>;
};

const defaults: RemindDeps = {
	due: (today) =>
		db
			.select({
				id: insightCommitments.id,
				userId: insightCommitments.userId,
				step: insightCommitments.step,
			})
			.from(insightCommitments)
			.where(
				and(
					eq(insightCommitments.forDate, today),
					eq(insightCommitments.answer, "try"),
					isNull(insightCommitments.remindedAt),
				),
			),
	nudgesToday,
	claim: async (id, now) =>
		(
			await db
				.update(insightCommitments)
				.set({ remindedAt: now })
				.where(
					and(
						eq(insightCommitments.id, id),
						isNull(insightCommitments.remindedAt),
					),
				)
				.returning({ id: insightCommitments.id })
		).length > 0,
	push: (userId, push) => pushToUser(userId, push),
};

/** One tick: outside the reminder hour it does nothing. Returns pushes sent. */
export async function remindTick(
	now = new Date(),
	deps: Partial<RemindDeps> = {},
): Promise<number> {
	if (hourIn(now) !== REMIND_HOUR) return 0;
	const d = { ...defaults, ...deps };
	const today = localToday(now);
	let sent = 0;
	for (const row of await d.due(today)) {
		if ((await d.nudgesToday(row.userId, now)) >= MAX_NUDGES_PER_DAY) continue;
		if (!(await d.claim(row.id, now))) continue;
		const devices = await d.push(row.userId, {
			body: reminderBody(row.step as StoredStep),
			data: { type: COMMITMENT_PUSH_TYPE, id: row.id },
		});
		if (devices > 0) sent++;
	}
	return sent;
}

export function startCommitmentReminders() {
	const tick = () =>
		remindTick().catch((e) =>
			console.warn(
				`[commitments] reminder skipped: ${e instanceof Error ? e.name : "error"}`,
			),
		);
	void tick();
	setInterval(tick, TICK_MS).unref();
}
