import { and, db, desc, eq, insightCommitments, sql } from "@moosa/db";
import type {
	AnswerCommitment,
	CommitmentState,
	Followup,
} from "@moosa/shared";
import {
	loadStoredWindow,
	REVIEW_TIME_ZONE,
	scoreInputFor,
} from "../review/load";
import { dailyStep, dayFacts } from "../score/index";
import { addDays } from "../score/util";
import { followupLine, promiseWords, type StoredStep } from "./followup";

/**
 * The insight loop (#266): the user's answer to Moosa's step, the next
 * day's follow-up, and what Moosa remembers of it. A step the user said
 * "not for me" to is not offered again for LEARN_DAYS.
 */

export const LEARN_DAYS = 14;

type Row = typeof insightCommitments.$inferSelect;

export const localToday = (now: Date) =>
	new Intl.DateTimeFormat("en-CA", { timeZone: REVIEW_TIME_ZONE }).format(now);

/** What a step is about, to tell two steps apart: kind and its subject. */
export function stepKey(step: StoredStep): string {
	switch (step.kind) {
		case "wait":
		case "decide_before":
		case "plan_morning":
			return `${step.kind}:${step.merchant.toLowerCase()}`;
		case "under":
		case "day_off":
			return `${step.kind}:${step.subject}`;
		case "swap":
			return `swap:${step.avoid}`;
		case "free":
			return `free:${step.text.toLowerCase()}`;
	}
}

async function rowsFrom(userId: string, from: string) {
	return db
		.select()
		.from(insightCommitments)
		.where(
			and(
				eq(insightCommitments.userId, userId),
				sql`${insightCommitments.sourceDate} >= ${from}`,
			),
		)
		.orderBy(desc(insightCommitments.sourceDate));
}

async function engineStep(
	userId: string,
	date: string,
): Promise<StoredStep | null> {
	const w = await loadStoredWindow(userId, date, date);
	return dailyStep(scoreInputFor(w, date));
}

/** The follow-up for a ticked step whose day is `date`, worked out and kept. */
async function followupFor(
	userId: string,
	row: Row,
	today: string,
): Promise<Followup> {
	const w = await loadStoredWindow(userId, row.sourceDate, row.forDate);
	const day = dayFacts(scoreInputFor(w, row.forDate));
	const before =
		dayFacts(scoreInputFor(w, row.sourceDate)).contributors.find(
			(c) => c.key === (row.step as StoredStep).contributor,
		)?.value ?? null;
	const line = followupLine({
		step: row.step as unknown as StoredStep,
		currency: day.currency,
		day,
		before,
		forDate: row.forDate,
		today,
		said: row.said,
	});
	if (line.outcome !== "unclear" && row.outcome !== line.outcome)
		await db
			.update(insightCommitments)
			.set({ outcome: line.outcome })
			.where(eq(insightCommitments.id, row.id));
	return { id: row.id, ...line };
}

/**
 * Today's slot for the reviewed day `date`: what the user said about its
 * step, whether Moosa learned to leave this kind of step out, and the
 * follow-up on the step ticked for `date` (only once `date` is over).
 */
export async function commitmentState(
	userId: string,
	date: string,
	now = new Date(),
): Promise<CommitmentState> {
	const today = localToday(now);
	const rows = await rowsFrom(userId, addDays(date, -LEARN_DAYS - 1));
	const own = rows.find((r) => r.sourceDate === date) ?? null;
	const ticked = rows.find(
		(r) => r.forDate === date && r.answer === "try" && r.closedAt === null,
	);
	const followup =
		ticked && date < today ? await followupFor(userId, ticked, today) : null;
	let skip = false;
	const declined = rows.filter(
		(r) => r.answer === "not_for_me" && r.sourceDate < date,
	);
	if (!own && declined.length > 0) {
		const step = await engineStep(userId, date);
		if (step) {
			const key = stepKey(step);
			skip = declined.some(
				(r) => stepKey(r.step as unknown as StoredStep) === key,
			);
		}
	}
	return { date, answer: own?.answer ?? null, skip, followup };
}

/** "I'll try it" or "Not for me" on the step from `sourceDate`. */
export async function answerStep(
	userId: string,
	body: AnswerCommitment,
	now = new Date(),
): Promise<CommitmentState> {
	const engine = await engineStep(userId, body.sourceDate);
	const step: StoredStep = engine ?? {
		kind: "free",
		text: body.text,
		contributor: null,
	};
	const values = {
		userId,
		sourceDate: body.sourceDate,
		forDate: addDays(body.sourceDate, 1),
		text: body.text,
		step: step as unknown as Record<string, unknown>,
		answer: body.answer,
		reason: body.answer === "not_for_me" ? (body.reason ?? null) : null,
		outcome: null,
		said: null,
		closedAt: null,
	};
	await db
		.insert(insightCommitments)
		.values(values)
		.onConflictDoUpdate({
			target: [insightCommitments.userId, insightCommitments.sourceDate],
			set: values,
		});
	return commitmentState(userId, body.sourceDate, now);
}

/** The user's own "Did you?" answer, when the data couldn't tell. */
export async function sayOutcome(
	userId: string,
	id: string,
	said: "yes" | "not_this_time",
	now = new Date(),
): Promise<Followup | null> {
	const [row] = await db
		.update(insightCommitments)
		.set({ said, outcome: said === "yes" ? "kept" : "missed" })
		.where(
			and(eq(insightCommitments.id, id), eq(insightCommitments.userId, userId)),
		)
		.returning();
	return row ? followupFor(userId, row, localToday(now)) : null;
}

/** The follow-up was seen and put away. */
export async function closeFollowup(
	userId: string,
	id: string,
	now = new Date(),
) {
	await db
		.update(insightCommitments)
		.set({ closedAt: now })
		.where(
			and(eq(insightCommitments.id, id), eq(insightCommitments.userId, userId)),
		);
}

/** One line per answered step, newest first, for what Moosa knows. */
export function commitmentLines(
	rows: Pick<
		Row,
		"id" | "answer" | "step" | "text" | "forDate" | "outcome" | "reason"
	>[],
	currency = "HUF",
): { id: string; text: string; evidence: string | null }[] {
	const outcomes = {
		kept: "You did it.",
		missed: "Not this time.",
		unclear: "Moosa couldn't tell.",
	};
	return rows.map((r) => {
		const promise = promiseWords(r.step as unknown as StoredStep, currency);
		if (r.answer === "not_for_me")
			return {
				id: r.id,
				text: `Not for you: ${promise}.`,
				evidence: "Moosa won't suggest this for a while.",
			};
		return {
			id: r.id,
			text: `You said you'd ${promise} on ${dayName(r.forDate)}.`,
			evidence: r.outcome ? outcomes[r.outcome] : null,
		};
	});
}

const dayName = (date: string) =>
	new Intl.DateTimeFormat("en-GB", {
		weekday: "long",
		day: "numeric",
		month: "short",
		timeZone: "UTC",
	}).format(new Date(`${date}T12:00:00Z`));

/**
 * Plain service for the Ask Moosa pipeline (#262, Márk): what the user
 * said they'd try lately and how it went, as short English lines. No
 * person's name can be in them: steps name shops and categories only.
 */
export async function commitmentsFor(
	userId: string,
	now = new Date(),
): Promise<string[]> {
	const rows = await rowsFrom(userId, addDays(localToday(now), -LEARN_DAYS));
	return commitmentLines(rows).map((l) =>
		l.evidence ? `${l.text} ${l.evidence}` : l.text,
	);
}

/** Recent answered steps for the What Moosa knows screen. */
export async function recentCommitments(userId: string, now = new Date()) {
	const rows = await rowsFrom(userId, addDays(localToday(now), -LEARN_DAYS));
	return commitmentLines(rows);
}
