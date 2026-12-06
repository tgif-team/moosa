import {
	and,
	balanceAnchors,
	calendarEvents,
	db,
	desc,
	eq,
	goals,
	insightCommitments,
	tripMatches,
	trips,
} from "@moosa/db";
import {
	createTripSchema,
	type MoosaAction,
	type MoosaCard,
	type Trip,
	tripLineSchema,
} from "@moosa/shared";
import { z } from "zod";
import { setBalance } from "../balance/store";
import { sayOutcome } from "../commitments/service";
import { maskNames, peopleNames } from "../days/people";
import { addDayEvent, deleteDayEvent, PlanError } from "../days/plan";
import { localDay, localTime } from "../import/values";
import { formatMoney } from "../money";
import { purposeOf, setPurpose } from "../money/payments";
import {
	answerMatch,
	createTrip,
	removeTrip,
	setLine,
	startBucket,
	TripError,
} from "../trips/service";
import type { Applied } from "./actions";

export type MoreAction = Extract<
	MoosaAction,
	{
		type:
			| "event_add"
			| "event_remove"
			| "step_said"
			| "balance_set"
			| "trip_add"
			| "trip_remove"
			| "trip_bucket"
			| "trip_line"
			| "trip_match";
	}
>;

export const EVENT_GONE = "I can't find that event any more.";
export const STEP_GONE = "I can't find that step any more.";
export const TRIP_GONE = "I can't find that trip any more.";
const FAILED = "That didn't go through. Try again.";

const fail = (body: string): Applied => ({ ok: false, body, undo: null });

const longDay = new Intl.DateTimeFormat("en-GB", {
	weekday: "long",
	day: "numeric",
	month: "long",
	timeZone: "UTC",
});
const shortDay = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});
const noon = (date: string) => new Date(`${date}T12:00:00Z`);

export const dayWords = (date: string) => longDay.format(noon(date));
export const spanWords = (from: string, to: string) =>
	from === to
		? shortDay.format(noon(from))
		: `${shortDay.format(noon(from))} – ${shortDay.format(noon(to))}`;

export const clock = (min: number) =>
	`${String(Math.floor((min % 1440) / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

const minutesOf = (hhmm: string) => {
	const [h, m] = hhmm.split(":").map(Number) as [number, number];
	return h * 60 + m;
};

export function bucketCard(
	trip: Pick<Trip, "id" | "from" | "forecast" | "currency" | "bucketOffer">,
	title: string,
): MoosaCard | null {
	if (!trip.bucketOffer) return null;
	return {
		body: "Start a bucket for it?",
		title: `${title}: put aside ${formatMoney(trip.bucketOffer.perDay, trip.currency)} a day until ${shortDay.format(noon(trip.from))}`,
		detail: `It becomes a saving goal of ${formatMoney(trip.forecast, trip.currency)} and comes out of your safe to spend. Moosa moves no money.`,
		confirm: "Start it",
		action: { type: "trip_bucket", tripId: trip.id, on: true },
	};
}

async function eventRow(userId: string, id: string) {
	const [row] = await db
		.select({
			kind: calendarEvents.kind,
			title: calendarEvents.title,
			startsAt: calendarEvents.startsAt,
			endsAt: calendarEvents.endsAt,
		})
		.from(calendarEvents)
		.where(
			and(
				eq(calendarEvents.id, id),
				eq(calendarEvents.userId, userId),
				eq(calendarEvents.source, "you"),
			),
		);
	return row ?? null;
}

async function stepRow(userId: string, id: string) {
	const [row] = await db
		.select({ said: insightCommitments.said })
		.from(insightCommitments)
		.where(
			and(eq(insightCommitments.id, id), eq(insightCommitments.userId, userId)),
		);
	return row ?? null;
}

async function latestAnchor(userId: string): Promise<string | null> {
	const [row] = await db
		.select({ id: balanceAnchors.id })
		.from(balanceAnchors)
		.where(
			and(eq(balanceAnchors.userId, userId), eq(balanceAnchors.source, "you")),
		)
		.orderBy(desc(balanceAnchors.at))
		.limit(1);
	return row?.id ?? null;
}

async function tripRow(userId: string, id: string) {
	const [row] = await db
		.select({
			title: trips.title,
			from: trips.from,
			to: trips.to,
			currency: trips.currency,
			goalId: trips.goalId,
			lines: trips.lines,
		})
		.from(trips)
		.where(and(eq(trips.id, id), eq(trips.userId, userId)));
	return row
		? { ...row, lines: z.array(tripLineSchema).catch([]).parse(row.lines) }
		: null;
}

async function matchOf(userId: string, tripId: string, transactionId: string) {
	const [row] = await db
		.select({ answer: tripMatches.answer })
		.from(tripMatches)
		.where(
			and(
				eq(tripMatches.tripId, tripId),
				eq(tripMatches.transactionId, transactionId),
				eq(tripMatches.userId, userId),
			),
		);
	return row?.answer ?? null;
}

const safeTitle = async (userId: string, title: string) =>
	maskNames(title, await peopleNames(userId).catch(() => []));

export async function stateOfMore(
	userId: string,
	action: MoreAction,
): Promise<unknown> {
	switch (action.type) {
		case "event_add":
		case "trip_add":
			return null;
		case "event_remove":
			return eventRow(userId, action.eventId);
		case "step_said":
			return stepRow(userId, action.id);
		case "balance_set":
			return latestAnchor(userId);
		case "trip_remove": {
			const row = await tripRow(userId, action.tripId);
			return row && { title: row.title, from: row.from, to: row.to };
		}
		case "trip_bucket":
			return (await tripRow(userId, action.tripId))?.goalId ?? null;
		case "trip_line":
			return (
				(await tripRow(userId, action.tripId))?.lines.find(
					(l) => l.key === action.line,
				)?.amount ?? null
			);
		case "trip_match":
			return matchOf(userId, action.tripId, action.transactionId);
	}
}

async function apply(
	userId: string,
	action: MoreAction,
	now: Date,
): Promise<Applied> {
	switch (action.type) {
		case "event_add": {
			const { startMin, endMin } = action;
			if (
				(startMin === null) !== (endMin === null) ||
				(startMin !== null && endMin !== null && endMin <= startMin)
			)
				return fail(FAILED);
			const { id } = await addDayEvent(userId, {
				date: action.date,
				title: action.title,
				startMin,
				endMin,
			});
			return {
				ok: true,
				body: `Added. ${action.title} is in your calendar for ${dayWords(action.date)}.`,
				undo: { type: "event_remove", eventId: id },
			};
		}
		case "event_remove": {
			const row = await eventRow(userId, action.eventId);
			if (!row || !(await deleteDayEvent(userId, action.eventId)))
				return fail(EVENT_GONE);
			const startMin =
				row.kind === "all_day" ? null : minutesOf(localTime(row.startsAt));
			const length = Math.round(
				(row.endsAt.getTime() - row.startsAt.getTime()) / 60_000,
			);
			return {
				ok: true,
				body: `Removed ${row.title} from your calendar.`,
				undo: {
					type: "event_add",
					date: localDay(row.startsAt),
					title: row.title,
					startMin,
					endMin:
						startMin === null
							? null
							: Math.min(2880, startMin + Math.max(1, length)),
				},
			};
		}
		case "step_said": {
			const was = await stepRow(userId, action.id);
			if (!was) return fail(STEP_GONE);
			if (action.said === null)
				await db
					.update(insightCommitments)
					.set({ said: null, outcome: null })
					.where(
						and(
							eq(insightCommitments.id, action.id),
							eq(insightCommitments.userId, userId),
						),
					);
			else await sayOutcome(userId, action.id, action.said, now);
			return {
				ok: true,
				body:
					action.said === "yes"
						? "Nice. That step is marked as done."
						: action.said === "not_this_time"
							? "Noted: not this time."
							: "Done. I've taken that back.",
				undo: { type: "step_said", id: action.id, said: was.said },
			};
		}
		case "balance_set": {
			if (action.amount === null) {
				if (!action.anchorId) return fail(FAILED);
				const [gone] = await db
					.delete(balanceAnchors)
					.where(
						and(
							eq(balanceAnchors.id, action.anchorId),
							eq(balanceAnchors.userId, userId),
							eq(balanceAnchors.source, "you"),
						),
					)
					.returning({ id: balanceAnchors.id });
				return gone
					? { ok: true, body: "Done. That balance is taken back.", undo: null }
					: fail("That balance entry is already gone.");
			}
			await setBalance(userId, action.amount, action.currency, now);
			const anchorId = await latestAnchor(userId);
			return {
				ok: true,
				body: `Done. Your balance is ${formatMoney(action.amount, action.currency)}, and Moosa counts on from there.`,
				undo: anchorId
					? {
							type: "balance_set",
							amount: null,
							currency: action.currency,
							anchorId,
						}
					: null,
			};
		}
		case "trip_add": {
			const input = createTripSchema.safeParse({
				title: action.title,
				from: action.from,
				to: action.to,
			});
			if (!input.success)
				return fail(
					"A trip runs 1 to 21 days, ending on or after its first day.",
				);
			const trip = await createTrip(userId, input.data, now);
			const title = await safeTitle(userId, trip.title);
			const offer = bucketCard(trip, title);
			return {
				ok: true,
				body: `Done. ${title}, ${spanWords(trip.from, trip.to)}: about ${formatMoney(trip.forecast, trip.currency)}. It's in Your days, where you can change any line.`,
				undo: { type: "trip_remove", tripId: trip.id },
				...(offer && { followUps: [offer] }),
			};
		}
		case "trip_remove": {
			const row = await tripRow(userId, action.tripId);
			if (!row) return fail(TRIP_GONE);
			await removeTrip(userId, action.tripId);
			return {
				ok: true,
				body: `Removed ${await safeTitle(userId, row.title)}. Its purchases stay as they are.`,
				undo: {
					type: "trip_add",
					title: row.title,
					from: row.from,
					to: row.to,
				},
			};
		}
		case "trip_bucket": {
			const row = await tripRow(userId, action.tripId);
			if (!row) return fail(TRIP_GONE);
			const title = await safeTitle(userId, row.title);
			if (action.on) {
				if (row.goalId)
					return {
						ok: true,
						body: `${title} already has a bucket.`,
						undo: null,
					};
				const trip = await startBucket(userId, action.tripId, now);
				const perDay = trip.bucket?.perDay;
				return {
					ok: true,
					body: `Done. ${title} has a bucket: ${formatMoney(trip.bucket?.target ?? trip.forecast, trip.currency)} by ${shortDay.format(noon(trip.from))}${perDay ? `, ${formatMoney(perDay, trip.currency)} a day` : ""}.`,
					undo: { type: "trip_bucket", tripId: action.tripId, on: false },
				};
			}
			if (!row.goalId) return { ok: true, body: "Done.", undo: null };
			await db
				.update(trips)
				.set({ goalId: null, updatedAt: new Date() })
				.where(and(eq(trips.id, action.tripId), eq(trips.userId, userId)));
			await db
				.delete(goals)
				.where(and(eq(goals.id, row.goalId), eq(goals.userId, userId)));
			return {
				ok: true,
				body: `Done. The bucket for ${title} is gone; the trip stays.`,
				undo: { type: "trip_bucket", tripId: action.tripId, on: true },
			};
		}
		case "trip_line": {
			const row = await tripRow(userId, action.tripId);
			if (!row) return fail(TRIP_GONE);
			const old = row.lines.find((l) => l.key === action.line);
			if (!old) return fail("This line is gone.");
			const trip = await setLine(
				userId,
				action.tripId,
				action.line,
				action.amount,
				now,
			);
			return {
				ok: true,
				body: `Done. ${old.label} is ${formatMoney(action.amount, trip.currency)}, so ${await safeTitle(userId, trip.title)} comes to about ${formatMoney(trip.forecast, trip.currency)}.`,
				undo: {
					type: "trip_line",
					tripId: action.tripId,
					line: action.line,
					amount: old.amount,
				},
			};
		}
		case "trip_match": {
			const row = await tripRow(userId, action.tripId);
			if (!row) return fail(TRIP_GONE);
			const was = await matchOf(userId, action.tripId, action.transactionId);
			const undo: MoosaAction = { ...action, answer: was };
			if (action.answer === null) {
				await db
					.delete(tripMatches)
					.where(
						and(
							eq(tripMatches.tripId, action.tripId),
							eq(tripMatches.transactionId, action.transactionId),
							eq(tripMatches.userId, userId),
						),
					);
				const purpose = await purposeOf(
					userId,
					"out",
					action.transactionId,
				).catch(() => null);
				if (purpose?.group?.toLowerCase() === row.title.toLowerCase())
					await setPurpose(userId, "out", action.transactionId, {
						group: null,
					}).catch(() => null);
				return { ok: true, body: "Done. I've taken that back.", undo };
			}
			await answerMatch(
				userId,
				action.tripId,
				action.transactionId,
				action.answer,
				now,
			);
			const title = await safeTitle(userId, row.title);
			return {
				ok: true,
				body:
					action.answer === "in"
						? `Done. It counts as part of ${title}.`
						: `Done. It's not part of ${title}.`,
				undo,
			};
		}
	}
}

export async function applyMore(
	userId: string,
	action: MoreAction,
	now: Date,
): Promise<Applied> {
	try {
		return await apply(userId, action, now);
	} catch (e) {
		if (e instanceof TripError || e instanceof PlanError)
			return fail(e.message);
		throw e;
	}
}
