// Delete my data (#120) against the local dev database, with a faked Enable
// Banking and a faked chat service. Skipped when the database isn't running
// (`pnpm db:up`) or has no account_deletions table yet (`pnpm db:push`).
// Every row is made for throwaway users and removed after. The clock is set
// in the year 2000, so a sweep here never reaches a real pending deletion.
//   pnpm --filter @moosa/api exec tsx --test test/account-routes.test.ts
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, beforeEach, mock, test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
process.env.DOTWIRE_PRIVATE_KEY_PEM ??= generateKeyPairSync("slh-dsa-sha2-256s")
	.privateKey.export({ type: "pkcs8", format: "pem" })
	.toString();
process.env.DOTWIRE_URL ??= "http://localhost:1";
process.env.DOTWIRE_ISSUER ??= "test";
process.env.DOTWIRE_AUDIENCE ??= "test";
process.env.DOTWIRE_KEY_ID ??= "test";

const {
	accountDeletions,
	bankAccounts,
	bankConnections,
	bankEntries,
	db,
	eq,
	goals,
	moosaMessages,
	pushTokens,
	session,
	sql,
	transactions,
	user,
} = await import("@moosa/db");
const { accountRouter } = await import("../src/routes/account");
const { bankClient } = await import("../src/lib/bank/client");
const { goalRoomId, inboxRoomId } = await import("../src/dotwire");
const { deleteAccountNow, GRACE_DAYS, sweepDeletions } = await import(
	"../src/lib/account-deletion"
);
const { scheduledBankUsers } = await import("../src/lib/bank/refresh");
const { pushNudge } = await import("../src/lib/moosa/push");
const { speakLater } = await import("../src/lib/moosa/speak");
type ChatEraser = import("../src/lib/account-deletion").ChatEraser;
type DeletionWire = import("../src/routes/account").DeletionWire;

const online = await db.execute(sql`select 1 from account_deletions`).then(
	() => true,
	() => false,
);
const skip = online
	? false
	: "local database not running, or no account_deletions table (pnpm db:push)";

const { privateKey } = generateKeyPairSync("rsa", {
	modulusLength: 2048,
	privateKeyEncoding: { type: "pkcs8", format: "pem" },
	publicKeyEncoding: { type: "spki", format: "pem" },
});

const DAY = 86_400_000;
const T0 = new Date("2000-01-01T12:00:00Z");
const at = (days: number) => new Date(T0.getTime() + days * DAY);

const made: string[] = [];

/** A user with a session, a push token, a goal, purchases, Moosa's line and a bank. */
async function makeUser(label: string) {
	const id = `test-account-${label}-${randomUUID()}`;
	made.push(id);
	await db
		.insert(user)
		.values({ id, name: label, email: `${id}@example.test` });
	await db.insert(session).values({
		id: `s-${id}`,
		token: `t-${id}`,
		userId: id,
		expiresAt: new Date(Date.now() + DAY),
		updatedAt: new Date(),
	});
	await db.insert(pushTokens).values({ userId: id, token: `push-${id}` });
	await db.insert(goals).values({
		userId: id,
		type: "limit",
		originalWords: "less takeaway",
		details: {},
	});
	const purchase = {
		userId: id,
		amount: "1290",
		currency: "HUF",
		merchantRaw: "LIDL",
		occurredAt: new Date(),
	};
	await db.insert(transactions).values({ ...purchase, source: "manual" });
	const [tx] = await db
		.insert(transactions)
		.values({ ...purchase, source: "bank" })
		.returning();
	await db.insert(moosaMessages).values({
		userId: id,
		kind: "nudge",
		trigger: { type: "open" },
		body: "Moosa says hi",
	});
	const [conn] = await db
		.insert(bankConnections)
		.values({
			userId: id,
			bank: "OTP Bank",
			country: "HU",
			sessionId: `sess-${id}`,
			validUntil: new Date(Date.now() + 80 * DAY),
		})
		.returning();
	const [acc] = await db
		.insert(bankAccounts)
		.values({ connectionId: conn.id, uid: "u1", identity: "i1" })
		.returning();
	await db.insert(bankEntries).values({
		accountId: acc.id,
		refHash: "r1",
		transactionId: tx.id,
		owned: true,
	});
	return id;
}

/** Rows a user still has, per table. */
async function rowsOf(id: string) {
	const count = async (q: Promise<unknown[]>) => (await q).length;
	return {
		user: await count(db.select().from(user).where(eq(user.id, id))),
		session: await count(
			db.select().from(session).where(eq(session.userId, id)),
		),
		push: await count(
			db.select().from(pushTokens).where(eq(pushTokens.userId, id)),
		),
		goals: await count(db.select().from(goals).where(eq(goals.userId, id))),
		transactions: await count(
			db.select().from(transactions).where(eq(transactions.userId, id)),
		),
		moosa: await count(
			db.select().from(moosaMessages).where(eq(moosaMessages.userId, id)),
		),
		bank: await count(
			db.select().from(bankConnections).where(eq(bankConnections.userId, id)),
		),
		pending: await count(
			db.select().from(accountDeletions).where(eq(accountDeletions.userId, id)),
		),
	};
}

const gone = {
	user: 0,
	session: 0,
	push: 0,
	goals: 0,
	transactions: 0,
	moosa: 0,
	bank: 0,
	pending: 0,
};
const full = {
	user: 1,
	session: 1,
	push: 1,
	goals: 1,
	transactions: 2,
	moosa: 1,
	bank: 1,
	pending: 0,
};
/** Asked for: signed out, no pushes, bank and its purchase gone, the rest kept. */
const waiting = {
	user: 1,
	session: 0,
	push: 0,
	goals: 1,
	transactions: 1,
	moosa: 1,
	bank: 0,
	pending: 1,
};

/** Enable Banking: records each ended session and whether its user still existed. */
function fakeBank(status = 200) {
	const ended: { sessionId: string; userStillThere: boolean }[] = [];
	const fetcher = (async (
		input: string | URL | Request,
		init?: RequestInit,
	) => {
		const url = new URL(String(input));
		if (url.pathname.startsWith("/sessions/") && init?.method === "DELETE") {
			const sessionId = decodeURIComponent(url.pathname.slice(10));
			const owner = sessionId.slice(5);
			const [row] = await db.select().from(user).where(eq(user.id, owner));
			ended.push({ sessionId, userStillThere: Boolean(row) });
			return new Response("{}", { status });
		}
		return new Response("{}", { status: 404 });
	}) as typeof fetch;
	const client = bankClient(
		{
			appId: "app-1",
			privateKey,
			redirectUrl: "https://example.test/api/bank/callback",
			sandbox: true,
			allowedUserIds: [],
		},
		fetcher,
	);
	return { ended, client };
}

type Refusal = { status: number; kind: string };

/** The chat service: two rooms per user, a list of erasures. */
function fakeChat(opts: {
	refuseDelete?: boolean;
	down?: boolean;
	erasure?: string;
}) {
	const rooms = new Map<string, number[]>();
	const erased: { userId: string; mode: string }[] = [];
	const calls: string[] = [];
	const chat: ChatEraser = {
		addRoomMembers: async (roomId) => {
			calls.push(`add ${roomId}`);
			if (opts.down) throw { status: 503, kind: "Unavailable" } as Refusal;
			if (!rooms.has(roomId)) rooms.set(roomId, [1, 2, 3]);
			return [];
		},
		getMessages: async (roomId) => ({
			roomId,
			messages: (rooms.get(roomId) ?? []).map((seq) => ({
				seq,
				time: "2026-12-05T10:00:00Z",
				senderId: "u",
				content: "x",
			})),
			hasMore: false,
		}),
		redactMessage: async (roomId, seq) => {
			rooms.set(
				roomId,
				(rooms.get(roomId) ?? []).filter((s) => s !== seq),
			);
			return {} as never;
		},
		eraseUser: async (userId, options) => {
			const mode = options?.mode ?? "anonymize";
			calls.push(`erase ${mode}`);
			if (mode === "delete" && opts.refuseDelete)
				throw { status: 400, kind: "BadRequest" } as Refusal;
			erased.push({ userId, mode });
			return {
				id: erased.length,
				userId,
				mode,
				requestedAt: "",
				status: opts.erasure ?? "in_progress",
				remaining: 0,
				blockedBy: [],
				completedAt: null,
			};
		},
		listUserErasures: async (userId) => {
			if (opts.down) throw { status: 503, kind: "Unavailable" } as Refusal;
			return erased
				.filter((e) => e.userId === userId)
				.map((e, i) => ({
					id: i + 1,
					userId,
					mode: e.mode,
					requestedAt: "",
					status: "in_progress",
					remaining: 0,
					blockedBy: [],
					completedAt: null,
				}));
		},
	};
	return { chat, rooms, erased, calls };
}

function router(
	me: string | null,
	{ bank = fakeBank(), chat = fakeChat({}), now = T0 } = {},
) {
	return {
		app: accountRouter({
			userId: async () => me,
			bank: () => bank.client,
			chat: chat.chat,
			now: () => now,
		}),
		bank,
		chat,
	};
}

type App = ReturnType<typeof accountRouter>;
const ask = (app: App) => app.request("/deletion", { method: "POST" });
const undo = (app: App) => app.request("/deletion", { method: "DELETE" });
const look = (app: App) => app.request("/deletion");

beforeEach(() => {
	mock.method(console, "warn", () => {});
	mock.method(console, "info", () => {});
});

after(async () => {
	mock.restoreAll();
	if (online)
		for (const id of made) await db.delete(user).where(eq(user.id, id));
});

test("signed out: every deletion call is refused", { skip }, async () => {
	const { app, bank, chat } = router(null);
	for (const res of [await look(app), await ask(app), await undo(app)]) {
		assert.equal(res.status, 401);
		assert.deepEqual(await res.json(), { error: "Sign in first." });
	}
	assert.equal(bank.ended.length, 0);
	assert.deepEqual(chat.calls, []);
});

test("asking ends the bank, stops pushes, signs out and keeps the rest", {
	skip,
}, async () => {
	const me = await makeUser("ask");
	const other = await makeUser("ask-other");
	const { app, bank, chat } = router(me);

	const res = await ask(app);
	assert.equal(res.status, 201);
	const body = (await res.json()) as {
		deletion: DeletionWire;
		bank: { ended: number; notEnded: number };
	};
	assert.deepEqual(body, {
		deletion: {
			requestedAt: T0.toISOString(),
			deleteAt: at(GRACE_DAYS).toISOString(),
			banksEnded: 1,
		},
		bank: { ended: 1, notEnded: 0 },
	});
	assert.deepEqual(await rowsOf(me), waiting);
	assert.deepEqual(await rowsOf(other), full);
	assert.deepEqual(
		bank.ended.map((e) => e.sessionId),
		[`sess-${me}`],
	);
	// The chat waits for the deadline.
	assert.deepEqual(chat.calls, []);
});

test("asking again keeps the first deadline", { skip }, async () => {
	const me = await makeUser("twice");
	assert.equal((await ask(router(me).app)).status, 201);
	const res = await ask(router(me, { now: at(3) }).app);
	const body = (await res.json()) as { deletion: DeletionWire };
	assert.equal(body.deletion.deleteAt, at(GRACE_DAYS).toISOString());
	assert.equal(body.deletion.banksEnded, 1);
});

test("undo keeps the account; the bank stays disconnected", {
	skip,
}, async () => {
	const me = await makeUser("undo");
	const { app } = router(me);
	await ask(app);
	assert.notEqual(
		((await (await look(app)).json()) as { deletion: unknown }).deletion,
		null,
	);

	const res = await undo(app);
	assert.equal(res.status, 200);
	assert.deepEqual(await res.json(), { deletion: null });
	assert.deepEqual(await look(app).then((r) => r.json()), { deletion: null });
	assert.deepEqual(await rowsOf(me), { ...waiting, pending: 0 });

	// A sweep after the old deadline leaves it alone.
	const sweep = await sweepDeletions(
		{ bank: () => fakeBank().client, chat: fakeChat({}).chat },
		at(30),
	);
	assert.ok(!sweep.deleted.includes(me));
	assert.equal((await rowsOf(me)).user, 1);
});

test("the sweep deletes only accounts past their 7 days", {
	skip,
}, async () => {
	const me = await makeUser("due");
	const later = await makeUser("later");
	const bystander = await makeUser("bystander");
	await ask(router(me).app);
	await ask(router(later, { now: at(3) }).app);
	const chat = fakeChat({ erasure: "completed" });
	const deps = { bank: () => fakeBank().client, chat: chat.chat };

	const early = await sweepDeletions(
		deps,
		new Date(at(GRACE_DAYS).getTime() - 1),
	);
	assert.ok(!early.deleted.includes(me));
	assert.deepEqual(await rowsOf(me), waiting);

	const due = await sweepDeletions(deps, at(GRACE_DAYS));
	assert.ok(due.deleted.includes(me));
	assert.ok(!due.deleted.includes(later));
	assert.deepEqual(await rowsOf(me), gone);
	assert.deepEqual(await rowsOf(later), waiting);
	assert.deepEqual(await rowsOf(bystander), full);
	// Only the deleted user's rooms and chat identity.
	assert.deepEqual(
		[...chat.rooms.keys()].sort(),
		[goalRoomId(me), inboxRoomId(me)].sort(),
	);
	assert.deepEqual(chat.erased, [{ userId: me, mode: "delete" }]);
	const [line] = await db
		.select()
		.from(moosaMessages)
		.where(eq(moosaMessages.userId, bystander));
	assert.equal(line.body, "Moosa says hi");
});

test("chat service down: the account stays pending and the next sweep finishes", {
	skip,
}, async () => {
	const me = await makeUser("chatdown");
	await ask(router(me).app);
	const down = await sweepDeletions(
		{ bank: () => fakeBank().client, chat: fakeChat({ down: true }).chat },
		at(GRACE_DAYS),
	);
	assert.ok(down.failed.includes(me));
	assert.deepEqual(await rowsOf(me), waiting);

	const up = await sweepDeletions(
		{ bank: () => fakeBank().client, chat: fakeChat({}).chat },
		at(GRACE_DAYS + 1 / 24),
	);
	assert.ok(up.deleted.includes(me));
	assert.deepEqual(await rowsOf(me), gone);
});

test("the final deletion ends any bank session before the row goes", {
	skip,
}, async () => {
	const me = await makeUser("order");
	const bank = fakeBank();
	const result = await deleteAccountNow(me, {
		bank: () => bank.client,
		chat: fakeChat({}).chat,
	});
	assert.deepEqual(result.bank, { ended: 1, notEnded: 0 });
	assert.deepEqual(bank.ended, [
		{ sessionId: `sess-${me}`, userStillThere: true },
	]);
	assert.deepEqual(await rowsOf(me), gone);
});

test("a bank that can't be reached is counted, and the rest still goes", {
	skip,
}, async () => {
	const me = await makeUser("bankdown");
	const res = await ask(router(me, { bank: fakeBank(503) }).app);
	const body = (await res.json()) as { bank: unknown; deletion: DeletionWire };
	assert.deepEqual(body.bank, { ended: 0, notEnded: 1 });
	assert.equal(body.deletion.banksEnded, 1);
	assert.deepEqual(await rowsOf(me), waiting);
});

test("deleting twice is harmless", { skip }, async () => {
	const me = await makeUser("again");
	const other = await makeUser("again-other");
	const chat = fakeChat({ erasure: "completed" });
	const deps = { bank: () => fakeBank().client, chat: chat.chat };
	await deleteAccountNow(me, deps);
	const second = await deleteAccountNow(me, deps);
	assert.deepEqual(second.bank, { ended: 0, notEnded: 0 });
	assert.equal(second.chat.cleared, 0);
	assert.equal(chat.calls.filter((c) => c.startsWith("add")).length, 2);
	assert.deepEqual(await rowsOf(me), gone);
	assert.deepEqual(await rowsOf(other), full);
});

test("dotwire refusing delete falls back to anonymize", { skip }, async () => {
	const me = await makeUser("anon");
	const chat = fakeChat({ refuseDelete: true });
	await deleteAccountNow(me, {
		bank: () => fakeBank().client,
		chat: chat.chat,
	});
	assert.deepEqual(
		chat.calls.filter((c) => c.startsWith("erase")),
		["erase delete", "erase anonymize"],
	);
	assert.deepEqual(chat.erased, [{ userId: me, mode: "anonymize" }]);
});

test("a held erasure still deletes the account and says it's waiting", {
	skip,
}, async () => {
	const me = await makeUser("held");
	const result = await deleteAccountNow(me, {
		bank: () => fakeBank().client,
		chat: fakeChat({ erasure: "waiting" }).chat,
	});
	assert.equal(result.chat.erasure, "waiting");
	assert.deepEqual(await rowsOf(me), gone);
});

test("background jobs skip an account waiting to be deleted", {
	skip,
}, async () => {
	const me = await makeUser("quiet");
	const other = await makeUser("loud");
	// After asking, a bank row is put back, so only the pending check can
	// keep the schedule away.
	await ask(router(me).app);
	await db.insert(bankConnections).values({
		userId: me,
		bank: "K&H Bank",
		country: "HU",
		sessionId: `again-${me}`,
		validUntil: new Date(Date.now() + 80 * DAY),
	});
	const scheduled = await scheduledBankUsers();
	assert.ok(!scheduled.includes(me));
	assert.ok(scheduled.includes(other));

	// Pushes: nothing is sent for the pending user.
	const sent: string[] = [];
	const fetcher = (async (_url: unknown, init?: RequestInit) => {
		sent.push(String(init?.body));
		return Response.json({ data: [] });
	}) as typeof fetch;
	const message = {
		id: randomUUID(),
		kind: "nudge",
		body: "hi",
	} as unknown as Parameters<typeof pushNudge>[1];
	await pushNudge(me, message, { fetch: fetcher, tokens: async () => ["t"] });
	assert.equal(sent.length, 0);
	await pushNudge(other, message, {
		fetch: fetcher,
		tokens: async () => ["t"],
	});
	assert.equal(sent.length, 1);

	// Nudges: Moosa doesn't speak to the pending user.
	const spoken: string[] = [];
	const run = async (userId: string) => {
		spoken.push(userId);
		return { sent: false as const, reason: "test" };
	};
	speakLater(me, { type: "open" }, undefined, run);
	speakLater(other, { type: "open" }, undefined, run);
	await new Promise((r) => setTimeout(r, 200));
	assert.deepEqual(spoken, [other]);
});
