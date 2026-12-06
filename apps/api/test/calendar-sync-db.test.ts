// #276: syncing a calendar source again keeps the rows of events that did
// not change, against the local dev database. Skipped when the database
// isn't running (`pnpm db:up`). Rows are for throwaway users.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { calendarEventKinds, calendarEvents, db, eq, inArray, sql, user } =
	await import("@moosa/db");
const { addLink, listSources, syncDevice, syncLink } = await import(
	"../src/lib/calendar/store"
);
const { deviceSyncSchema } = await import("@moosa/shared");
const { fromDevice } = await import("../src/lib/calendar/events");
const { dbDecisionStore } = await import("../src/lib/review/ai-decide");
const { titleHash } = await import("../src/lib/review/exception-ai");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const NOW = new Date("2026-12-05T12:00:00Z");
const users: string[] = [];

async function freshUser() {
	const id = `test-calendar-sync-${randomUUID()}`;
	users.push(id);
	await db
		.insert(user)
		.values({ id, name: "Calendar sync test", email: `${id}@example.test` });
	return id;
}

after(async () => {
	if (online && users.length)
		await db.delete(user).where(inArray(user.id, users));
	await (db.$client as { end: () => Promise<void> }).end();
});

const phone = [
	{
		title: "Előadás",
		start: new Date("2026-12-07T08:00:00Z"),
		end: new Date("2026-12-07T09:30:00Z"),
		allDay: false,
	},
	{
		title: "Anna birthday",
		start: new Date("2026-12-09T23:00:00Z"),
		end: new Date("2026-12-10T23:00:00Z"),
		allDay: true,
	},
	{
		title: "Statisztika vizsga",
		start: new Date("2026-12-08T09:00:00Z"),
		end: new Date("2026-12-08T11:00:00Z"),
		allDay: false,
	},
];

/** "title kind start" → id, for every calendar row of the user. */
async function rowIds(userId: string) {
	const rows = await db
		.select({
			id: calendarEvents.id,
			title: calendarEvents.title,
			kind: calendarEvents.kind,
			startsAt: calendarEvents.startsAt,
		})
		.from(calendarEvents)
		.where(eq(calendarEvents.userId, userId));
	return new Map(
		rows.map((r) => [`${r.title} ${r.kind} ${r.startsAt.toISOString()}`, r.id]),
	);
}

test("sending the same phone calendar again keeps every row", {
	skip,
}, async () => {
	const me = await freshUser();
	await syncDevice(me, phone, NOW);
	const first = await rowIds(me);
	assert.equal(first.size, 4); // the exam is a deadline and a class row
	const source = await syncDevice(me, phone, NOW);
	assert.deepEqual(await rowIds(me), first);
	assert.equal(source.eventsStored, 4);
});

test("a moved event gets a new row, the others keep theirs", {
	skip,
}, async () => {
	const me = await freshUser();
	await syncDevice(me, phone, NOW);
	const first = await rowIds(me);
	const moved = {
		...phone[0],
		start: new Date("2026-12-07T10:00:00Z"),
		end: new Date("2026-12-07T11:30:00Z"),
	};
	await syncDevice(me, [moved, phone[1], phone[2]], NOW);
	const second = await rowIds(me);
	assert.equal(second.size, 4);
	for (const [key, id] of first)
		if (!key.startsWith("Előadás")) assert.equal(second.get(key), id, key);
	assert.equal(second.has("Előadás class 2026-12-07T08:00:00.000Z"), false);
	const newId = second.get("Előadás class 2026-12-07T10:00:00.000Z");
	assert.ok(newId);
	assert.ok(![...first.values()].includes(newId));
});

test("an AI answer for an unchanged event survives a re-send and the review's cleanup", {
	skip,
}, async () => {
	const me = await freshUser();
	await syncDevice(me, phone, NOW);
	const eventId = (await rowIds(me)).get(
		"Anna birthday all_day 2026-12-09T23:00:00.000Z",
	);
	assert.ok(eventId);
	await db.insert(calendarEventKinds).values({
		eventId,
		titleHash: titleHash("Anna birthday"),
		userId: me,
		kind: "birthday",
	});
	await syncDevice(me, phone, NOW);
	// The review load saves new answers and deletes answers whose event is gone.
	await dbDecisionStore.saveEventKinds(me, []);
	const kept = await db
		.select({ eventId: calendarEventKinds.eventId })
		.from(calendarEventKinds)
		.where(eq(calendarEventKinds.userId, me));
	assert.deepEqual(kept, [{ eventId }]);
});

test("after a demo reset deleted the events, the next send puts them back", {
	skip,
}, async () => {
	const me = await freshUser();
	await syncDevice(me, phone, NOW);
	await db.delete(calendarEvents).where(eq(calendarEvents.userId, me));
	const source = await syncDevice(me, phone, NOW);
	assert.equal((await rowIds(me)).size, 4);
	assert.equal(source.eventsStored, 4);
});

test("an empty phone calendar removes the phone's rows only", {
	skip,
}, async () => {
	const me = await freshUser();
	await db.insert(calendarEvents).values({
		userId: me,
		kind: "class",
		title: "Seeded lecture",
		startsAt: new Date("2026-12-07T12:00:00Z"),
		endsAt: new Date("2026-12-07T13:00:00Z"),
		source: "seed",
	});
	await syncDevice(me, phone, NOW);
	const source = await syncDevice(me, [], NOW);
	assert.deepEqual(
		[...(await rowIds(me)).keys()],
		["Seeded lecture class 2026-12-07T12:00:00.000Z"],
	);
	assert.equal(source.eventsStored, 0);
});

const ICS = [
	"BEGIN:VCALENDAR",
	"VERSION:2.0",
	"BEGIN:VEVENT",
	"UID:lecture-1",
	"DTSTART:20261207T080000Z",
	"DTEND:20261207T093000Z",
	"SUMMARY:Makro előadás",
	"END:VEVENT",
	"BEGIN:VEVENT",
	"UID:deadline-1",
	"DTSTART:20261210T225900Z",
	"DTEND:20261210T225900Z",
	"SUMMARY:Assignment 2 is due",
	"END:VEVENT",
	"END:VCALENDAR",
	"",
].join("\r\n");

test("refreshing an unchanged calendar link keeps its rows", {
	skip,
}, async () => {
	const me = await freshUser();
	const fetcher = async () => ({
		status: "ok" as const,
		body: ICS,
		etag: null,
		lastModified: null,
	});
	await addLink(
		me,
		fetcher,
		"https://calendar.example.test/a.ics",
		undefined,
		NOW,
	);
	const first = await rowIds(me);
	assert.equal(first.size, 2);
	const [link] = await listSources(me);
	assert.ok(link);
	const row = await db.query.calendarSources.findFirst({
		where: (s, { eq }) => eq(s.id, link.id),
	});
	assert.ok(row);
	await syncLink(me, row, fetcher, NOW, true);
	assert.deepEqual(await rowIds(me), first);
});

test("a long title with an emoji at the cut is stored whole and keeps its row", {
	skip,
}, async () => {
	const me = await freshUser();
	const { events } = deviceSyncSchema.parse({
		events: [
			{
				title: `${"a".repeat(199)}😀tail`,
				start: "2026-12-07T08:00:00Z",
				end: "2026-12-07T09:00:00Z",
				allDay: false,
			},
		],
	});
	await syncDevice(me, fromDevice(events, NOW), NOW);
	const first = await rowIds(me);
	assert.deepEqual(
		[...first.keys()],
		[`${"a".repeat(199)}😀 class 2026-12-07T08:00:00.000Z`],
	);
	await syncDevice(me, fromDevice(events, NOW), NOW);
	assert.deepEqual(await rowIds(me), first);
});
