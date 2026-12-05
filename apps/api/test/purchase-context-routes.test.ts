// Purchase context (#65) against the local dev database, through the real
// app: a throwaway user signs up, gets purchases from yesterday and four
// days ago, answers, and the review moves. The note classifier is faked
// through the router's seam. Skipped when the database isn't running
// (`pnpm db:up`).
//   pnpm --filter @moosa/api exec tsx --test test/purchase-context-routes.test.ts
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
	type PurchaseContext,
	type PurchaseContextResponse,
	purchaseContextResponseSchema,
	type TodayResponse,
} from "@moosa/shared";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
process.env.DOTWIRE_PRIVATE_KEY_PEM = generateKeyPairSync("slh-dsa-sha2-256s")
	.privateKey.export({ type: "pkcs8", format: "pem" })
	.toString();
process.env.DOTWIRE_URL ??= "http://localhost:1";
process.env.DOTWIRE_ISSUER ??= "test";
process.env.DOTWIRE_AUDIENCE ??= "test";
process.env.DOTWIRE_KEY_ID ??= "test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-00";
delete process.env.MISTRAL_API_KEY;

const { db, eq, sql, transactions, user, purchaseContext } = await import(
	"@moosa/db"
);
const { app } = await import("../src/app");
const { purchaseContextRouter } = await import(
	"../src/routes/purchase-context"
);
const { todayIn } = await import("../src/lib/review/dates");
const { addDays } = await import("../src/lib/score/util");
const { CONTEXT_CLOSED_MESSAGE } = await import(
	"../src/lib/purchase-context/rules"
);
const { savePurchaseContext } = await import(
	"../src/lib/purchase-context/service"
);

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const email = `test-context-${randomUUID()}@example.test`;
let me = "";
let token = "";
const ids = { late: "", old: "", lunch: "", other: "" };
const OTHER = `test-context-other-${randomUUID()}`;

const today = todayIn(new Date());
const yesterday = addDays(today, -1);
/** Budapest wall time → instant (CET in December). */
const local = (date: string, time: string) =>
	new Date(`${date}T${time}:00+01:00`);

before(async () => {
	if (!online) return;
	const res = await app.request("/api/auth/sign-up/email", {
		method: "POST",
		headers: { "content-type": "application/json", origin: "moosa://" },
		body: JSON.stringify({
			email,
			password: randomUUID(),
			name: "Context test",
		}),
	});
	assert.equal(res.status, 200, await res.clone().text());
	token = res.headers.get("set-auth-token") ?? "";
	me = ((await res.json()) as { user: { id: string } }).user.id;
	await db
		.insert(user)
		.values({ id: OTHER, name: "Other", email: `${OTHER}@example.test` });
	const rows: (typeof transactions.$inferInsert)[] = [];
	const add = (
		date: string,
		time: string,
		amount: string,
		category: string,
		merchant: string,
		userId = me,
	) => {
		const id = randomUUID();
		rows.push({
			id,
			userId,
			amount,
			currency: "HUF",
			merchantRaw: merchant.toUpperCase(),
			merchantName: merchant,
			category,
			occurredAt: local(date, time),
			source: "seed",
		});
		return id;
	};
	for (let i = 2; i <= 20; i++) {
		const d = addDays(today, -i);
		add(d, "09:00", "1000", "coffee", "Espresso Embassy");
		add(d, "12:30", "3000", "restaurant", "BCE Menza");
	}
	ids.old = add(addDays(today, -4), "23:20", "2500", "delivery", "Wolt");
	ids.lunch = add(yesterday, "12:30", "3000", "restaurant", "BCE Menza");
	ids.late = add(yesterday, "23:10", "4500", "fast_food", "Burger King");
	ids.other = add(yesterday, "13:00", "900", "coffee", "Kiosk", OTHER);
	await db.insert(transactions).values(rows);
});

after(async () => {
	if (online) {
		await db.delete(user).where(eq(user.id, me));
		await db.delete(user).where(eq(user.id, OTHER));
	}
	await (db.$client as { end: () => Promise<void> }).end();
});

const call = (method: string, path: string, body?: unknown) =>
	app.request(path, {
		method,
		headers: {
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});

const put = async (id: string, body: unknown) => {
	const res = await call("PUT", `/api/transactions/${id}/context`, body);
	return {
		status: res.status,
		body: (await res.json()) as Record<string, unknown>,
	};
};

test("a quick answer moves yesterday's score in place and settles it", {
	skip,
}, async () => {
	const before = await call("GET", "/api/review");
	assert.equal(before.status, 200);
	const r1 = (await before.json()) as TodayResponse;
	assert.notEqual(r1.score, null, "past the learning period");
	assert.equal(r1.provisional, true);
	assert.deepEqual(
		r1.askAbout.map((a) => [a.merchant, a.reason, a.reasons]),
		[["Burger King", "late_night", ["late_night"]]],
	);
	assert.deepEqual([r1.askLeft, r1.askTotal], [1, 1]);
	assert.equal(
		r1.timeline.find((t) => t.id === ids.late)?.contextKind,
		undefined,
	);

	const saved = await put(ids.late, { kind: "planned", source: "card" });
	assert.equal(saved.status, 200);
	const ctx = saved.body.context as PurchaseContext;
	assert.deepEqual(
		{ kind: ctx.kind, note: ctx.note, source: ctx.source, by: ctx.decidedBy },
		{ kind: "planned", note: null, source: "card", by: "user" },
	);

	// #102: the day comes back with the answer, the same as the next GET.
	const day = purchaseContextResponseSchema.parse(saved.body);
	assert.deepEqual(day, saved.body, "nothing stripped by the schema");

	const after = await call("GET", "/api/review");
	assert.equal(after.headers.get("x-review-cache"), "miss", "recomputed");
	const r2 = (await after.json()) as TodayResponse;
	assert.ok((r2.score ?? 0) > (r1.score ?? 0), `${r2.score} > ${r1.score}`);
	assert.equal(r2.provisional, false);
	assert.deepEqual(r2.askAbout, []);
	assert.deepEqual([r2.askLeft, r2.askTotal], [0, 1]);
	assert.equal(
		r2.timeline.find((t) => t.id === ids.late)?.contextKind,
		"planned",
	);
	assert.deepEqual(
		{ ...day, context: undefined },
		{
			context: undefined,
			date: r2.date,
			score: r2.score,
			tier: r2.tier,
			provisional: r2.provisional,
			askAbout: r2.askAbout,
			askLeft: r2.askLeft,
			askTotal: r2.askTotal,
		},
	);
	const again = await call("GET", "/api/review");
	assert.equal(again.headers.get("x-review-cache"), "hit");

	const detail = await call("GET", `/api/transactions/${ids.late}`);
	const d = (await detail.json()) as {
		purchaseContext: PurchaseContext | null;
		contextOpen: boolean;
	};
	assert.equal(d.purchaseContext?.kind, "planned");
	assert.equal(d.contextOpen, true);
	const old = (await (
		await call("GET", `/api/transactions/${ids.old}`)
	).json()) as { purchaseContext: unknown; contextOpen: boolean };
	assert.deepEqual(
		[old.purchaseContext, old.contextOpen, old.contextRemovable],
		[null, false, true],
	);
});

test("delete removes the answer and the score goes back", {
	skip,
}, async () => {
	const res = await call("DELETE", `/api/transactions/${ids.late}/context`);
	assert.equal(res.status, 200);
	const day = purchaseContextResponseSchema.parse(
		await res.json(),
	) as PurchaseContextResponse;
	const rows = await db
		.select()
		.from(purchaseContext)
		.where(eq(purchaseContext.transactionId, ids.late));
	assert.equal(rows.length, 0);
	const r = (await (await call("GET", "/api/review")).json()) as TodayResponse;
	assert.equal(r.provisional, true);
	assert.deepEqual(day, {
		context: null,
		date: r.date,
		score: r.score,
		tier: r.tier,
		provisional: true,
		askAbout: r.askAbout,
		askLeft: 1,
		askTotal: 1,
	});
});

test("purchases older than yesterday and other people's are refused calmly", {
	skip,
}, async () => {
	const old = await put(ids.old, { kind: "needed" });
	assert.equal(old.status, 400);
	assert.equal(old.body.error, CONTEXT_CLOSED_MESSAGE);
	// #197: a chat answer reaches 7 days back, so it can be removed as long.
	const del = await call("DELETE", `/api/transactions/${ids.old}/context`);
	assert.equal(del.status, 200);
	assert.equal((await put(ids.other, { kind: "needed" })).status, 404);
	assert.equal((await put("not-a-uuid", { kind: "needed" })).status, 404);
	assert.equal((await put(ids.late, {})).status, 400);
	assert.equal((await put(ids.late, { kind: "points" })).status, 400);
	assert.equal((await put(ids.late, { note: "x".repeat(281) })).status, 400);
	assert.equal(
		(await put(ids.late, { kind: "needed", source: "chat" })).status,
		400,
		"chat is reserved for #70",
	);
});

test("chat may reach a purchase from the last seven days; the cards may not", {
	skip,
}, async () => {
	const chat = await savePurchaseContext(
		me,
		ids.old,
		{ kind: "planned", note: "said in chat" },
		"chat",
	);
	assert.equal(chat.ok, true);
	const ctx = chat.ok ? chat.context : null;
	assert.deepEqual(
		[ctx?.source, ctx?.decidedBy, ctx?.kind],
		["chat", "user", "planned"],
	);
	const card = await savePurchaseContext(
		me,
		ids.old,
		{ kind: "planned" },
		"card",
	);
	assert.deepEqual(card, {
		ok: false,
		status: 400,
		error: CONTEXT_CLOSED_MESSAGE,
	});
	await db
		.delete(purchaseContext)
		.where(eq(purchaseContext.transactionId, ids.old));
});

test("a note alone: the AI picks a kind with the setting on, and only then", {
	skip,
}, async () => {
	const seen: unknown[] = [];
	const router = (aiOn: boolean, answer: string | null) =>
		purchaseContextRouter({
			userId: async () => me,
			aiOn: async () => aiOn,
			classify: async (input) => {
				seen.push(input);
				return answer as never;
			},
		});
	const send = async (
		r: ReturnType<typeof router>,
		id: string,
		body: unknown,
	) => {
		const res = await r.request(`/${id}/context`, {
			method: "PUT",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		});
		assert.equal(res.status, 200);
		return ((await res.json()) as { context: PurchaseContext }).context;
	};

	const ai = await send(router(true, "rough_day"), ids.lunch, {
		note: "exam week, long day",
	});
	assert.deepEqual(
		[ai.kind, ai.decidedBy, ai.note],
		["rough_day", "ai", "exam week, long day"],
	);
	assert.deepEqual(seen.at(-1), {
		note: "exam week, long day",
		purchase: {
			merchant: "BCE Menza",
			amount: "3000.00",
			currency: "HUF",
			category: "restaurant",
		},
		calendarKinds: [],
		goals: [],
	});

	const off = await send(router(false, "treat"), ids.lunch, { note: "lunch" });
	assert.deepEqual([off.kind, off.note], [null, "lunch"], "AI off: note only");
	const failed = await send(router(true, null), ids.lunch, { note: "hmm" });
	assert.deepEqual(
		[failed.kind, failed.note],
		[null, "hmm"],
		"AI miss: note only",
	);

	await send(router(true, "impulse"), ids.lunch, { kind: "needed" });
	const calls = seen.length;
	const kept = await send(router(true, "impulse"), ids.lunch, {
		note: "for the exam",
	});
	assert.deepEqual(
		[kept.kind, kept.decidedBy, kept.note],
		["needed", "user", "for the exam"],
	);
	assert.equal(
		seen.length,
		calls,
		"a kind the user picked is kept, no AI call",
	);

	const cleared = await send(router(true, "impulse"), ids.lunch, {
		note: null,
	});
	assert.deepEqual([cleared.kind, cleared.note], ["needed", null]);
});
