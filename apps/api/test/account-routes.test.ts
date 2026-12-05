// Delete my data (#120) against the local dev database, with a faked Enable
// Banking and a faked chat service. Skipped when the database isn't running
// (`pnpm db:up`). Every row is made for throwaway users and removed after.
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
	bankAccounts,
	bankConnections,
	bankEntries,
	db,
	eq,
	goals,
	moosaMessages,
	session,
	sql,
	transactions,
	user,
} = await import("@moosa/db");
const { accountRouter } = await import("../src/routes/account");
const { bankClient } = await import("../src/lib/bank/client");
const { goalRoomId, inboxRoomId } = await import("../src/dotwire");
type ChatEraser = import("../src/routes/account").ChatEraser;
type DeleteAccountResponse =
	import("../src/routes/account").DeleteAccountResponse;

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const { privateKey } = generateKeyPairSync("rsa", {
	modulusLength: 2048,
	privateKeyEncoding: { type: "pkcs8", format: "pem" },
	publicKeyEncoding: { type: "spki", format: "pem" },
});

const made: string[] = [];

/** A user with a session, a goal, a purchase, Moosa's line and a bank. */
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
		expiresAt: new Date(Date.now() + 86_400_000),
		updatedAt: new Date(),
	});
	await db.insert(goals).values({
		userId: id,
		type: "limit",
		originalWords: "less takeaway",
		details: {},
	});
	const [tx] = await db
		.insert(transactions)
		.values({
			userId: id,
			amount: "1290",
			currency: "HUF",
			merchantRaw: "LIDL",
			occurredAt: new Date(),
			source: "bank",
		})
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
			validUntil: new Date(Date.now() + 80 * 86_400_000),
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
	};
}

const none = {
	user: 0,
	session: 0,
	goals: 0,
	transactions: 0,
	moosa: 0,
	bank: 0,
};
const full = {
	user: 1,
	session: 1,
	goals: 1,
	transactions: 1,
	moosa: 1,
	bank: 1,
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
		listUserErasures: async (userId) =>
			erased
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
				})),
	};
	return { chat, rooms, erased, calls };
}

function router(me: string | null, bank = fakeBank(), chat = fakeChat({})) {
	return {
		app: accountRouter({
			userId: async () => me,
			bank: () => bank.client,
			chat: chat.chat,
		}),
		bank,
		chat,
	};
}

const del = (app: ReturnType<typeof accountRouter>) =>
	app.request("/", { method: "DELETE" });

beforeEach(() => {
	mock.method(console, "warn", () => {});
});

after(async () => {
	mock.restoreAll();
	if (online)
		for (const id of made) await db.delete(user).where(eq(user.id, id));
});

test("signed out: refused, nothing touched", { skip }, async () => {
	const { app, bank, chat } = router(null);
	const res = await del(app);
	assert.equal(res.status, 401);
	assert.deepEqual(await res.json(), { error: "Sign in first." });
	assert.equal(bank.ended.length, 0);
	assert.deepEqual(chat.calls, []);
});

test("deletes the caller and only the caller", { skip }, async () => {
	const me = await makeUser("me");
	const other = await makeUser("other");
	const { app, bank, chat } = router(me);

	const res = await del(app);
	assert.equal(res.status, 200);
	const body = (await res.json()) as DeleteAccountResponse;
	assert.deepEqual(body, {
		deleted: true,
		bank: { ended: 1, notEnded: 0 },
		chat: { cleared: 6, kept: 0, erasure: "in_progress" },
	});

	assert.deepEqual(await rowsOf(me), none);
	assert.deepEqual(await rowsOf(other), full);
	// Only the caller's bank session, rooms and chat identity.
	assert.deepEqual(
		bank.ended.map((e) => e.sessionId),
		[`sess-${me}`],
	);
	assert.deepEqual(
		[...chat.rooms.keys()].sort(),
		[goalRoomId(me), inboxRoomId(me)].sort(),
	);
	assert.deepEqual(chat.erased, [{ userId: me, mode: "delete" }]);
	// The other user's Moosa line keeps its text.
	const [line] = await db
		.select()
		.from(moosaMessages)
		.where(eq(moosaMessages.userId, other));
	assert.equal(line.body, "Moosa says hi");
});

test("the bank session ends before the user row goes", { skip }, async () => {
	const me = await makeUser("order");
	const { app, bank } = router(me);
	assert.equal((await del(app)).status, 200);
	assert.deepEqual(bank.ended, [
		{ sessionId: `sess-${me}`, userStillThere: true },
	]);
});

test("a bank that can't be reached is counted, and the rest still goes", {
	skip,
}, async () => {
	const me = await makeUser("bankdown");
	const { app } = router(me, fakeBank(503));
	const res = await del(app);
	assert.equal(res.status, 200);
	const body = (await res.json()) as DeleteAccountResponse;
	assert.deepEqual(body.bank, { ended: 0, notEnded: 1 });
	assert.deepEqual(await rowsOf(me), none);
});

test("a second call is harmless", { skip }, async () => {
	const me = await makeUser("twice");
	const other = await makeUser("bystander");
	const bank = fakeBank();
	const chat = fakeChat({ erasure: "completed" });
	const { app } = router(me, bank, chat);
	assert.equal((await del(app)).status, 200);

	const res = await del(app);
	assert.equal(res.status, 200);
	const body = (await res.json()) as DeleteAccountResponse;
	// Nothing left to end or clear; the rooms aren't opened again.
	assert.deepEqual(body.bank, { ended: 0, notEnded: 0 });
	assert.equal(body.chat.cleared, 0);
	assert.equal(bank.ended.length, 1);
	assert.equal(chat.calls.filter((c) => c.startsWith("add")).length, 2);
	assert.deepEqual(await rowsOf(me), none);
	assert.deepEqual(await rowsOf(other), full);
});

test("dotwire refusing delete falls back to anonymize", { skip }, async () => {
	const me = await makeUser("anon");
	const { app, chat } = router(
		me,
		fakeBank(),
		fakeChat({ refuseDelete: true }),
	);
	assert.equal((await del(app)).status, 200);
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
	const { app } = router(me, fakeBank(), fakeChat({ erasure: "waiting" }));
	const res = await del(app);
	assert.equal(res.status, 200);
	const body = (await res.json()) as DeleteAccountResponse;
	assert.equal(body.chat.erasure, "waiting");
	assert.deepEqual(await rowsOf(me), none);
});

test("chat service down: the account stays so a retry can finish", {
	skip,
}, async () => {
	const me = await makeUser("chatdown");
	const { app } = router(me, fakeBank(), fakeChat({ down: true }));
	const res = await del(app);
	assert.equal(res.status, 502);
	const after = await rowsOf(me);
	assert.equal(after.user, 1);
	assert.equal(after.session, 1);
	// The bank step already ran: the session is ended and its purchases gone.
	assert.equal(after.bank, 0);
});
