// Bank and habits routes (#46) against the local dev database, with a faked
// Enable Banking and a faked AI. Skipped when the database isn't running
// (`pnpm db:up`). Every row is made for a throwaway user and removed after.
//   pnpm --filter @moosa/api exec tsx --test test/bank-routes.test.ts
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type {
	BankCompleteResponse,
	BankConnectionsResponse,
	BankListResponse,
	NoticedHabitsResponse,
} from "@moosa/shared";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const {
	bankAccounts,
	bankAuthStates,
	bankConnections,
	bankEntries,
	db,
	eq,
	noticedHabits,
	sql,
	transactions,
	user,
} = await import("@moosa/db");
const { bankRouter } = await import("../src/routes/bank");
const { bankClient } = await import("../src/lib/bank/client");
const { bankPeriods, deleteConnection, getConnection, syncConnection } =
	await import("../src/lib/bank/store");
const { habitsRouter } = await import("../src/routes/habits");
const { confirmedHabits } = await import("../src/lib/habits/store");
type BankConfig = import("../src/lib/bank/client").BankConfig;

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const ME = `test-bank-${randomUUID()}`;
/** Not on the allow-list. */
const OTHER = `test-bank-other-${randomUUID()}`;
const { privateKey } = generateKeyPairSync("rsa", {
	modulusLength: 2048,
	privateKeyEncoding: { type: "pkcs8", format: "pem" },
	publicKeyEncoding: { type: "spki", format: "pem" },
});
const sandbox: BankConfig = {
	appId: "app-1",
	privateKey,
	redirectUrl: "https://example.test/api/bank/callback",
	sandbox: true,
	allowedUserIds: [],
};
const production: BankConfig = {
	...sandbox,
	sandbox: false,
	allowedUserIds: [ME],
};

const daysAgo = (n: number) =>
	new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

const HU_BANKS = [
	{ name: "OTP Bank", country: "HU", logo: "https://logo.test/otp.png" },
	{ name: "K&H Bank", country: "HU", logo: "" },
];

/** A small Enable Banking: two Hungarian banks, the mock bank in Finland. */
function fakeBank(
	hu: { name: string; country: string; logo: string }[] = HU_BANKS,
) {
	const fake = {
		/** Sessions ended at the bank. */
		deleted: [] as string[],
		slowMs: 0,
		started: [] as {
			state: string;
			aspsp: { name: string; country: string };
		}[],
		sessions: 0,
		failSession: false,
		/** `date_from` of every transactions request. */
		asked: [] as string[],
		/** Bank list requests. */
		lists: 0,
		entries: [
			{
				entry_reference: "r1",
				transaction_amount: { amount: "1290", currency: "HUF" },
				credit_debit_indicator: "DBIT",
				status: "BOOK",
				booking_date: daysAgo(2),
				creditor: { name: "LIDL Budapest 112" },
			},
			{
				entry_reference: "r2",
				transaction_amount: { amount: "4500", currency: "HUF" },
				credit_debit_indicator: "DBIT",
				status: "BOOK",
				booking_date: daysAgo(3),
				creditor: { name: "Wolt" },
			},
		],
	};
	const fetcher = (async (
		input: string | URL | Request,
		init?: RequestInit,
	) => {
		const url = new URL(String(input));
		const method = init?.method ?? "GET";
		const body = init?.body ? JSON.parse(String(init.body)) : {};
		if (url.pathname === "/aspsps") {
			fake.lists++;
			const all = [...hu, { name: "Mock ASPSP", country: "FI", logo: null }];
			return Response.json({
				aspsps: url.searchParams.get("country") === "HU" ? hu : all,
			});
		}
		if (url.pathname === "/auth" && method === "POST") {
			fake.started.push(body);
			return Response.json({ url: `https://login.test/?s=${body.state}` });
		}
		if (url.pathname === "/sessions" && method === "POST") {
			fake.sessions++;
			if (fake.failSession) return new Response("{}", { status: 503 });
			const accounts =
				body.code === "none"
					? []
					: [
							{
								uid: `acc-${fake.sessions}`,
								currency: "HUF",
								identification_hash: "h1",
							},
						];
			return Response.json({
				session_id: `sess-${fake.sessions}`,
				access: {
					valid_until: new Date(Date.now() + 80 * 86_400_000).toISOString(),
				},
				accounts,
			});
		}
		if (url.pathname.startsWith("/sessions/") && method === "DELETE") {
			fake.deleted.push(url.pathname.slice("/sessions/".length));
			return Response.json({});
		}
		if (url.pathname.endsWith("/transactions")) {
			fake.asked.push(url.searchParams.get("date_from") ?? "");
			if (fake.slowMs) await new Promise((r) => setTimeout(r, fake.slowMs));
			return Response.json({ transactions: fake.entries });
		}
		return new Response("{}", { status: 404 });
	}) as typeof fetch;
	return { fake, fetcher };
}

const signedIn = async () => ME;

function router(
	config: BankConfig | null,
	fetcher: typeof fetch,
	budget = 5_000,
) {
	return bankRouter({
		config: () => config,
		fetcher,
		userId: signedIn,
		completeBudgetMs: budget,
	});
}

const json = (body: unknown) => ({
	method: "POST",
	headers: { "Content-Type": "application/json" },
	body: JSON.stringify(body),
});

type App = ReturnType<typeof router>;

/** Starts a login and returns its state, as the bank would hand it back. */
async function connect(
	app: App,
	fake: ReturnType<typeof fakeBank>["fake"],
	bank = "OTP Bank",
) {
	const res = await app.request("/connect", json({ bank, country: "HU" }));
	assert.equal(res.status, 200);
	assert.match(
		((await res.json()) as { url: string }).url,
		/^https:\/\/login\.test/,
	);
	return fake.started.at(-1)?.state as string;
}

const complete = (app: App, state: string, code = "ok") =>
	app.request("/complete", json({ code, state }));

const removeConnections = async (app: App) => {
	const list = (await (
		await app.request("/connections")
	).json()) as BankConnectionsResponse;
	for (const c of list.connections)
		await app.request(`/connections/${c.id}`, { method: "DELETE" });
};

before(async () => {
	if (!online) return;
	await db.insert(user).values([
		{ id: ME, name: "Bank test", email: `${ME}@example.test` },
		{ id: OTHER, name: "Bank test 2", email: `${OTHER}@example.test` },
	]);
});

after(async () => {
	if (online) {
		await db.delete(user).where(eq(user.id, ME));
		await db.delete(user).where(eq(user.id, OTHER));
	}
	await (db.$client as { end: () => Promise<void> }).end();
});

test("not configured, not allowed, and signed out", { skip }, async () => {
	const { fetcher } = fakeBank();
	const off = await router(null, fetcher).request("/banks");
	assert.equal(off.status, 503);
	assert.equal(((await off.json()) as { code: string }).code, "not_configured");

	const closed = await router(
		{ ...production, allowedUserIds: [] },
		fetcher,
	).request("/banks");
	assert.equal(closed.status, 403);
	assert.equal(((await closed.json()) as { code: string }).code, "not_allowed");
	const list = (await (
		await router({ ...production, allowedUserIds: [] }, fetcher).request(
			"/connections",
		)
	).json()) as BankConnectionsResponse;
	assert.equal(list.available, false);

	const anonymous = bankRouter({
		config: () => sandbox,
		fetcher,
		userId: async () => null,
	});
	assert.equal((await anonymous.request("/banks")).status, 401);
});

test("banks: logos, and the sandbox test bank first", { skip }, async () => {
	const { fetcher } = fakeBank();
	const body = (await (
		await router(sandbox, fetcher).request("/banks?country=HU")
	).json()) as BankListResponse;
	assert.deepEqual(body.banks, [
		{ name: "Mock ASPSP", country: "FI", logo: null, sandbox: true },
		{ name: "K&H Bank", country: "HU", logo: null, sandbox: true },
		{
			name: "OTP Bank",
			country: "HU",
			logo: "https://logo.test/otp.png",
			sandbox: true,
		},
	]);
	// Real banks: no test bank.
	const real = (await (
		await router(production, fetcher).request("/banks")
	).json()) as BankListResponse;
	assert.deepEqual(
		real.banks.map((b) => b.name),
		["K&H Bank", "OTP Bank"],
	);
	assert.equal(
		(await router(sandbox, fetcher).request("/banks?country=hu")).status,
		400,
	);
});

test("banks: the lists are kept a few minutes, not fetched every time", {
	skip,
}, async () => {
	const { fake, fetcher } = fakeBank();
	const app = router(sandbox, fetcher);
	const first = await (await app.request("/banks?country=HU")).json();
	assert.equal(fake.lists, 2, "Hungary, and all countries for the test bank");
	assert.deepEqual(
		await (await app.request("/banks?country=HU")).json(),
		first,
	);
	assert.equal(
		(await app.request("/connect", json({ bank: "OTP Bank" }))).status,
		200,
	);
	assert.equal(fake.lists, 2);
	// Another application (here: another router) asks for itself.
	await router(sandbox, fetcher).request("/banks?country=HU");
	assert.equal(fake.lists, 4);
});

test("connect: the test bank under its own country; exp:// for test banks or listed users", {
	skip,
}, async () => {
	const { fake, fetcher } = fakeBank();
	const app = router(sandbox, fetcher);
	const res = await app.request(
		"/connect",
		json({
			bank: "Mock ASPSP",
			country: "HU",
			returnUrl: "exp://10.0.0.2:8081/--/bank",
		}),
	);
	assert.equal(res.status, 200);
	assert.deepEqual(fake.started.at(-1)?.aspsp, {
		name: "Mock ASPSP",
		country: "FI",
	});

	const unknown = await app.request("/connect", json({ bank: "Nope Bank" }));
	assert.equal(
		((await unknown.json()) as { code: string }).code,
		"unknown_bank",
	);

	const prod = router(production, fetcher);
	// A listed user on real banks may come back to Expo Go (#74).
	assert.equal(
		(
			await prod.request(
				"/connect",
				json({ bank: "OTP Bank", returnUrl: "exp://10.0.0.2:8081/--/bank" }),
			)
		).status,
		200,
	);
	const refused = await prod.request(
		"/connect",
		json({ bank: "OTP Bank", returnUrl: "moosa-evil://bank" }),
	);
	assert.equal(refused.status, 400);
	assert.equal(
		((await refused.json()) as { code: string }).code,
		"bad_request",
	);
	const elsewhere = await prod.request(
		"/connect",
		json({ bank: "OTP Bank", returnUrl: "https://evil.test/bank" }),
	);
	assert.equal(elsewhere.status, 400);
	assert.equal(
		(await prod.request("/connect", json({ bank: "OTP Bank" }))).status,
		200,
	);
});

/**
 * Two Enable Banking applications at once (#74): the sandbox for everyone,
 * production (real banks) only for listed users. One faked Enable Banking
 * each, told apart by the application id the token is signed for.
 */
function twoBanks() {
	const test = fakeBank();
	const real = fakeBank([
		{ name: "Revolut", country: "HU", logo: "" },
		{ name: "OTP Bank", country: "HU", logo: "" },
	]);
	const appOf = (init?: RequestInit) => {
		const token = String(
			(init?.headers as Record<string, string>)?.Authorization ?? "",
		).slice("Bearer ".length);
		const head = token.split(".")[0] ?? "";
		return JSON.parse(String(Buffer.from(head, "base64url"))).kid as string;
	};
	const fetcher = ((input: string | URL | Request, init?: RequestInit) =>
		(appOf(init) === "app-prod" ? real : test).fetcher(
			input,
			init,
		)) as typeof fetch;
	return { test: test.fake, real: real.fake, fetcher };
}

const realApp: BankConfig = {
	...production,
	appId: "app-prod",
	allowedUserIds: [ME],
};

const bothRouter = (
	fetcher: typeof fetch,
	who: string,
	prod: BankConfig | null = realApp,
) =>
	bankRouter({
		config: () => sandbox,
		prodConfig: () => prod,
		fetcher,
		userId: async () => who,
		completeBudgetMs: 5_000,
	});

test("two setups: listed users get real banks plus the test bank, others the sandbox", {
	skip,
}, async () => {
	const { test: sandboxBank, real, fetcher } = twoBanks();
	const listed = (await (
		await bothRouter(fetcher, ME).request("/banks?country=HU")
	).json()) as BankListResponse;
	assert.deepEqual(
		listed.banks.map((b) => [b.name, b.sandbox]),
		[
			["Mock ASPSP", true],
			["OTP Bank", false],
			["Revolut", false],
		],
	);
	const others = (await (
		await bothRouter(fetcher, OTHER).request("/banks?country=HU")
	).json()) as BankListResponse;
	assert.deepEqual(
		others.banks.map((b) => [b.name, b.sandbox]),
		[
			["Mock ASPSP", true],
			["K&H Bank", true],
			["OTP Bank", true],
		],
	);
	const available = (await (
		await bothRouter(fetcher, OTHER).request("/connections")
	).json()) as BankConnectionsResponse;
	assert.equal(available.available, true);

	// Not listed: no real bank, and no Expo Go return through one.
	const app = bothRouter(fetcher, OTHER);
	const revolut = await app.request(
		"/connect",
		json({ bank: "Revolut", country: "HU" }),
	);
	assert.equal(revolut.status, 400);
	assert.equal(
		((await revolut.json()) as { code: string }).code,
		"unknown_bank",
	);
	assert.equal(
		(
			await app.request(
				"/connect",
				json({ bank: "Revolut", returnUrl: "exp://10.0.0.2:8081/--/bank" }),
			)
		).status,
		400,
	);
	// "OTP Bank" for them is the sandbox one.
	assert.equal(
		(
			await app.request(
				"/connect",
				json({ bank: "OTP Bank", returnUrl: "exp://10.0.0.2:8081/--/bank" }),
			)
		).status,
		200,
	);
	assert.equal(real.started.length, 0, "production never asked to log in");
	assert.equal(sandboxBank.started.length, 1);
	await db.delete(bankAuthStates).where(eq(bankAuthStates.userId, OTHER));
});

test("two setups: each connection syncs and disconnects with its own application", {
	skip,
}, async () => {
	const { test: sandboxBank, real, fetcher } = twoBanks();
	const app = bothRouter(fetcher, ME);

	// A real bank, returning to Expo Go.
	const res = await app.request(
		"/connect",
		json({ bank: "Revolut", returnUrl: "exp://10.0.0.2:8081/--/bank" }),
	);
	assert.equal(res.status, 200);
	const realState = real.started.at(-1)?.state as string;
	const realDone = (await (
		await complete(app, realState)
	).json()) as BankCompleteResponse;
	assert.equal(realDone.imported, 2);
	// And the test bank, next to it.
	assert.equal(
		(await app.request("/connect", json({ bank: "Mock ASPSP" }))).status,
		200,
	);
	const testState = sandboxBank.started.at(-1)?.state as string;
	const testDone = (await (
		await complete(app, testState)
	).json()) as BankCompleteResponse;
	assert.equal(real.sessions, 1);
	assert.equal(sandboxBank.sessions, 1);

	const realId = realDone.connection?.id as string;
	const testId = testDone.connection?.id as string;
	const rows = await db.query.bankConnections.findMany({
		where: (c, { eq }) => eq(c.userId, ME),
	});
	assert.deepEqual(Object.fromEntries(rows.map((r) => [r.bank, r.setup])), {
		Revolut: "production",
		"Mock ASPSP": "default",
	});

	const realAsked = real.asked.length;
	const testAsked = sandboxBank.asked.length;
	assert.equal(
		(await app.request(`/connections/${realId}/sync`, { method: "POST" }))
			.status,
		200,
	);
	assert.equal(real.asked.length, realAsked + 1);
	assert.equal(sandboxBank.asked.length, testAsked);
	assert.equal(
		(await app.request(`/connections/${testId}/sync`, { method: "POST" }))
			.status,
		200,
	);
	assert.equal(sandboxBank.asked.length, testAsked + 1);

	// Taken off the list: the real connection no longer syncs, but removing
	// it still works and ends the session at the production application.
	const dropped = bothRouter(fetcher, ME, { ...realApp, allowedUserIds: [] });
	const refused = await dropped.request(`/connections/${realId}/sync`, {
		method: "POST",
	});
	assert.equal(refused.status, 403);
	assert.equal(
		((await refused.json()) as { code: string }).code,
		"not_allowed",
	);
	assert.equal(
		(await dropped.request(`/connections/${realId}`, { method: "DELETE" }))
			.status,
		200,
	);
	assert.deepEqual(real.deleted, ["sess-1"]);
	assert.equal(
		(await app.request(`/connections/${testId}`, { method: "DELETE" })).status,
		200,
	);
	assert.deepEqual(sandboxBank.deleted, ["sess-1"]);
	assert.equal(
		(
			await db.query.transactions.findMany({
				where: (t, { eq }) => eq(t.userId, ME),
			})
		).length,
		0,
	);
});

test("callback: back to the app with the code, an error, or a calm page", {
	skip,
}, async () => {
	const { fake, fetcher } = fakeBank();
	const app = router(sandbox, fetcher);
	const state = await connect(app, fake);

	const ok = await app.request(`/callback?state=${state}&code=abc`);
	assert.equal(ok.status, 302);
	assert.equal(
		ok.headers.get("location"),
		`moosa://bank?state=${state}&code=abc`,
	);
	assert.equal(ok.headers.get("cache-control"), "no-store");
	assert.equal(ok.headers.get("referrer-policy"), "no-referrer");

	const denied = await app.request(
		`/callback?state=${state}&error=access_denied`,
	);
	assert.equal(
		denied.headers.get("location"),
		`moosa://bank?state=${state}&error=access_denied`,
	);

	const unknown = await app.request(`/callback?state=nope&code=abc`);
	assert.equal(unknown.status, 400);
	assert.match(unknown.headers.get("content-type") ?? "", /text\/html/);
	assert.equal(unknown.headers.get("cache-control"), "no-store");
	assert.equal(unknown.headers.get("referrer-policy"), "no-referrer");
	const page = await unknown.text();
	assert.ok(page.includes("This bank login has expired"));
	assert.ok(page.includes('href="moosa://bank?error=expired"'));
	assert.ok(!page.includes("abc"));

	await db
		.update(bankAuthStates)
		.set({ expiresAt: new Date(Date.now() - 1000) })
		.where(eq(bankAuthStates.state, state));
	const expired = await app.request(`/callback?state=${state}&code=abc`);
	assert.equal(expired.status, 400);
	assert.ok(
		(await expired.text()).includes('href="moosa://bank?error=expired"'),
	);
	assert.equal((await complete(app, state)).status, 400);
});

test("complete: imports, links a statement row, and is safe to repeat", {
	skip,
}, async () => {
	const { fake, fetcher } = fakeBank();
	const app = router(sandbox, fetcher);
	// The statement already had the Lidl purchase.
	await db.insert(transactions).values({
		userId: ME,
		amount: "1290",
		currency: "HUF",
		merchantRaw: "LIDL Budapest 112",
		merchantName: "Lidl",
		category: "groceries",
		occurredAt: new Date(`${daysAgo(2)}T10:00:00Z`),
		source: "import",
	});
	const state = await connect(app, fake);
	const res = await complete(app, state);
	assert.equal(res.status, 201);
	const body = (await res.json()) as BankCompleteResponse;
	assert.equal(body.imported, 1);
	assert.equal(body.linked, 1);
	assert.equal(body.syncing, false);
	assert.equal(body.warning, null);
	assert.equal(body.connection?.syncing, false);
	assert.equal(body.connection?.bank, "OTP Bank");
	assert.equal(body.summary?.purchases, 2);
	// The fetched period (89 days back) counts as data days.
	assert.ok((body.summary?.learning.daysWithData ?? 0) >= 89);

	const again = await complete(app, state);
	assert.equal(again.status, 201);
	const repeat = (await again.json()) as BankCompleteResponse;
	assert.equal(repeat.connection?.id, body.connection?.id);
	assert.equal(repeat.imported, 1);
	assert.equal(repeat.linked, 1);
	assert.equal(fake.sessions, 1, "the code is exchanged once");

	// Another user can't use this state.
	const other = bankRouter({
		config: () => sandbox,
		fetcher,
		userId: async () => "someone-else",
	});
	assert.equal(
		((await (await complete(other, state)).json()) as { code: string }).code,
		"login_expired",
	);

	// Too late to repeat.
	await db
		.update(bankAuthStates)
		.set({ consumedAt: new Date(Date.now() - 11 * 60_000) })
		.where(eq(bankAuthStates.state, state));
	assert.equal(
		((await (await complete(app, state)).json()) as { code: string }).code,
		"login_expired",
	);

	// Sync again: nothing new.
	const id = body.connection?.id as string;
	const sync = await app.request(`/connections/${id}/sync`, { method: "POST" });
	assert.equal(sync.status, 200);
	assert.deepEqual(
		{
			...((await sync.json()) as { imported: number; linked: number }),
			connection: undefined,
		},
		{ imported: 0, linked: 0, connection: undefined },
	);

	// "Not my account": the bank's purchase goes, the statement's stays.
	assert.equal(
		(await app.request(`/connections/${id}`, { method: "DELETE" })).status,
		200,
	);
	const left = await db.query.transactions.findMany({
		where: (t, { eq }) => eq(t.userId, ME),
	});
	assert.deepEqual(
		left.map((t) => t.source),
		["import"],
	);
	assert.equal(
		(await app.request(`/connections/${id}`, { method: "DELETE" })).status,
		404,
	);
	await db.delete(transactions).where(eq(transactions.userId, ME));
});

test("complete: a slow first fetch continues in the background", {
	skip,
}, async () => {
	const { fake, fetcher } = fakeBank();
	fake.slowMs = 400;
	const app = router(sandbox, fetcher, 50);
	const state = await connect(app, fake);
	const body = (await (
		await complete(app, state)
	).json()) as BankCompleteResponse;
	assert.equal(body.syncing, true);
	assert.equal(body.summary, null);
	assert.equal(body.connection?.syncing, true);
	assert.equal(body.imported, 0);

	let list: BankConnectionsResponse;
	for (let i = 0; ; i++) {
		list = (await (
			await app.request("/connections")
		).json()) as BankConnectionsResponse;
		if (!list.connections[0]?.syncing || i > 40) break;
		await new Promise((r) => setTimeout(r, 50));
	}
	assert.equal(list.connections[0]?.syncing, false);
	// A repeat now has the finished result.
	const done = (await (
		await complete(app, state)
	).json()) as BankCompleteResponse;
	assert.equal(done.syncing, false);
	assert.equal(done.imported, 2);
	assert.ok(done.summary);
	await removeConnections(app);
});

test("complete: no accounts, and a bank that is down", { skip }, async () => {
	const { fake, fetcher } = fakeBank();
	const app = router(sandbox, fetcher);
	const state = await connect(app, fake);
	const none = await complete(app, state, "none");
	assert.equal(none.status, 400);
	assert.equal(((await none.json()) as { code: string }).code, "no_accounts");
	assert.equal(
		((await (await complete(app, state, "none")).json()) as { code: string })
			.code,
		"login_expired",
	);

	// A failed code exchange leaves the login usable for another try.
	const second = await connect(app, fake);
	fake.failSession = true;
	const down = await complete(app, second);
	assert.equal(down.status, 502);
	assert.equal(
		((await down.json()) as { code: string }).code,
		"bank_unreachable",
	);
	fake.failSession = false;
	const retry = await complete(app, second);
	assert.equal(retry.status, 201);
	await removeConnections(app);
	await db.delete(transactions).where(eq(transactions.userId, ME));
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A transaction held open until `release`; `ready` once `work` is done. */
function heldTransaction(
	work: (
		tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
	) => Promise<void>,
	after?: (
		tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
	) => Promise<void>,
) {
	let release!: () => void;
	let ready!: () => void;
	const held = new Promise<void>((r) => {
		release = r;
	});
	const isReady = new Promise<void>((r) => {
		ready = r;
	});
	const done = db.transaction(async (tx) => {
		await work(tx);
		ready();
		await held;
		await after?.(tx);
	});
	return { ready: isReady, release, done };
}

/** A connected test bank with its two purchases imported. */
async function connected(app: App, fake: ReturnType<typeof fakeBank>["fake"]) {
	const body = (await (
		await complete(app, await connect(app, fake))
	).json()) as BankCompleteResponse;
	const id = body.connection?.id as string;
	const row = await getConnection(ME, id);
	assert.ok(row);
	return row;
}

test("a renamed shop still links its statement row and keeps its pending entry", {
	skip,
}, async () => {
	const { fake, fetcher } = fakeBank();
	const raw = "ODDSHOP XYZ BT";
	await db.insert(transactions).values({
		userId: ME,
		amount: "3000",
		currency: "HUF",
		merchantRaw: raw,
		merchantName: "Odd Shop",
		category: null,
		occurredAt: new Date(`${daysAgo(2)}T10:00:00Z`),
		source: "import",
	});
	const entry = (ref: string, amount: string, status: string, day: string) => ({
		entry_reference: ref,
		transaction_amount: { amount, currency: "HUF" },
		credit_debit_indicator: "DBIT",
		status,
		booking_date: day,
		creditor: { name: raw },
	});
	fake.entries = [
		entry("s1", "3000", "BOOK", daysAgo(2)),
		entry("p1", "5000", "PDNG", daysAgo(1)),
	];
	const app = router(sandbox, fetcher);
	const res = await complete(app, await connect(app, fake));
	const body = (await res.json()) as BankCompleteResponse;
	assert.equal(body.linked, 1);
	assert.equal(body.imported, 1);
	const held = await db.query.transactions.findFirst({
		where: (t, { and, eq }) => and(eq(t.userId, ME), eq(t.amount, "5000")),
	});
	assert.ok(held);
	await db
		.update(transactions)
		.set({ merchantName: "Odd Shop" })
		.where(eq(transactions.id, held.id));
	fake.entries = [
		entry("s1", "3000", "BOOK", daysAgo(2)),
		entry("b1", "5000", "BOOK", daysAgo(1)),
	];
	const id = body.connection?.id as string;
	const sync = await app.request(`/connections/${id}/sync`, { method: "POST" });
	assert.equal(sync.status, 200);
	const rows = await db.query.transactions.findMany({
		where: (t, { eq }) => eq(t.userId, ME),
	});
	assert.equal(rows.length, 2);
	assert.equal(rows.find((t) => Number(t.amount) === 5000)?.id, held.id);
	await removeConnections(app);
	await db.delete(transactions).where(eq(transactions.userId, ME));
});

test("complete: a first fetch that breaks still connects, with a warning", {
	skip,
}, async () => {
	const { fake, fetcher } = fakeBank();
	// An entry the mapping can't read: not a bank error.
	fake.entries = [{ entry_reference: "x" }] as unknown as typeof fake.entries;
	const app = router(sandbox, fetcher);
	const res = await complete(app, await connect(app, fake));
	assert.equal(res.status, 201);
	const body = (await res.json()) as BankCompleteResponse;
	assert.ok(body.connection);
	assert.equal(body.syncing, false);
	assert.equal(body.imported, 0);
	assert.equal(
		body.warning,
		"We couldn't fetch your purchases yet. Please try again later.",
	);
	assert.ok(body.summary);
	await removeConnections(app);
});

test("the covered period is only days the bank was asked about", {
	skip,
}, async () => {
	const { fake, fetcher } = fakeBank();
	const app = router(sandbox, fetcher);
	const row = await connected(app, fake);
	const present = {
		"Content-Type": "application/json",
		"x-forwarded-for": "203.0.113.7",
	};
	// Expired long ago, then connected again with the user present.
	await db
		.update(bankConnections)
		.set({
			expired: true,
			lastSyncedAt: new Date(Date.now() - 120 * 86_400_000),
			fetchedFrom: daysAgo(200),
		})
		.where(eq(bankConnections.id, row.id));
	const state = await connect(app, fake);
	const again = await app.request("/complete", {
		method: "POST",
		headers: present,
		body: JSON.stringify({ code: "ok", state }),
	});
	assert.equal(again.status, 201);
	assert.equal(fake.asked.at(-1), daysAgo(89), "the whole history again");
	assert.deepEqual(
		(await bankPeriods(ME)).map((p) => p.from),
		[fake.asked.at(-1)],
	);

	// Three weeks without the app: the refresh reaches back to the last sync.
	await db
		.update(bankConnections)
		.set({ lastSyncedAt: new Date(Date.now() - 20 * 86_400_000) })
		.where(eq(bankConnections.id, row.id));
	const sync = await app.request(`/connections/${row.id}/sync`, {
		method: "POST",
		headers: present,
	});
	assert.equal(sync.status, 200);
	assert.ok((fake.asked.at(-1) ?? "") <= daysAgo(20), fake.asked.at(-1));
	assert.deepEqual(
		(await bankPeriods(ME)).map((p) => p.from),
		[daysAgo(89)],
	);
	await removeConnections(app);
});

test("not my account while a sync is saving removes what it saved", {
	skip,
}, async () => {
	const { fake, fetcher } = fakeBank();
	const app = router(sandbox, fetcher);
	const row = await connected(app, fake);
	const account = await db.query.bankAccounts.findFirst({
		where: (a, { eq }) => eq(a.connectionId, row.id),
	});
	assert.ok(account);
	// A sync in the middle of saving: the connection locked, a purchase not
	// yet committed.
	const saving = heldTransaction(async (tx) => {
		await tx
			.select({ id: bankConnections.id })
			.from(bankConnections)
			.where(eq(bankConnections.id, row.id))
			.for("update");
		const [late] = await tx
			.insert(transactions)
			.values({
				userId: ME,
				amount: "990",
				currency: "HUF",
				merchantRaw: "SPAR",
				merchantName: "Spar",
				category: "groceries",
				occurredAt: new Date(),
				source: "bank",
			})
			.returning({ id: transactions.id });
		await tx.insert(bankEntries).values({
			accountId: account.id,
			refHash: "late",
			transactionId: late?.id as string,
			owned: true,
			pending: false,
		});
	});
	await saving.ready;
	const removing = deleteConnection(bankClient(sandbox, fetcher), row);
	await sleep(300);
	saving.release();
	await saving.done;
	await removing;
	const left = await db.query.transactions.findMany({
		where: (t, { eq }) => eq(t.userId, ME),
	});
	assert.deepEqual(
		left.map((t) => t.merchantName),
		[],
	);
});

test("a sync that waited for a removed connection saves nothing", {
	skip,
}, async () => {
	const { fake, fetcher } = fakeBank();
	const app = router(sandbox, fetcher);
	const row = await connected(app, fake);
	fake.slowMs = 400;
	const syncing = syncConnection(bankClient(sandbox, fetcher), row);
	await sleep(100); // now fetching from the bank
	const removing = heldTransaction(
		async (tx) => {
			await tx
				.select({ id: bankConnections.id })
				.from(bankConnections)
				.where(eq(bankConnections.id, row.id))
				.for("update");
		},
		async (tx) => {
			await tx.delete(bankConnections).where(eq(bankConnections.id, row.id));
		},
	);
	await removing.ready;
	await sleep(600); // the sync now waits for the lock
	removing.release();
	await removing.done;
	assert.deepEqual(await syncing, { imported: 0, linked: 0 });
	assert.equal(
		(
			await db
				.select({ id: bankAccounts.id })
				.from(bankAccounts)
				.where(eq(bankAccounts.connectionId, row.id))
		).length,
		0,
	);
	await db.delete(transactions).where(eq(transactions.userId, ME));
});

// ---------------------------------------------------------------- habits ---

async function seedSixWeeks() {
	const rows: (typeof transactions.$inferInsert)[] = [];
	for (let i = 1; i <= 42; i++) {
		const day = daysAgo(i);
		const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
		if (weekday === 0)
			rows.push({
				userId: ME,
				amount: "6500",
				currency: "HUF",
				merchantRaw: "WOLT",
				merchantName: "Wolt",
				category: "delivery",
				occurredAt: new Date(`${day}T12:00:00Z`),
				source: "import",
			});
		if (i % 2 === 0)
			rows.push({
				userId: ME,
				amount: "2400",
				currency: "HUF",
				merchantRaw: "LIDL",
				merchantName: "Lidl",
				category: "groceries",
				occurredAt: new Date(`${day}T12:00:00Z`),
				source: "import",
			});
	}
	await db.insert(transactions).values(rows);
}

test("habits: built once, answered, confirmed into the context", {
	skip,
}, async () => {
	let asked = 0;
	const app = habitsRouter({
		userId: signedIn,
		ask: async (input) => {
			asked++;
			const facts = input.facts as {
				key: string;
				text: string;
				evidence: string;
			}[];
			return {
				items: facts
					.slice(0, 3)
					.map((f) => ({ key: f.key, text: f.text, evidence: f.evidence })),
			};
		},
	});
	const post = (q = "") => app.request(`/noticed${q}`, { method: "POST" });

	// Too little history: nothing, and the AI isn't asked.
	const empty = (await (await post()).json()) as NoticedHabitsResponse;
	assert.deepEqual(empty.items, []);
	assert.equal(asked, 0);

	await seedSixWeeks();
	const first = (await (await post()).json()) as NoticedHabitsResponse;
	assert.equal(first.items.length, 3);
	assert.equal(asked, 1);
	assert.ok(
		first.items.every((h) => h.answer === null && h.text.length <= 120),
	);
	const again = (await (await post()).json()) as NoticedHabitsResponse;
	assert.deepEqual(again.items, first.items);
	assert.equal(asked, 1, "stored, not rebuilt");

	const [yes, no] = first.items as [
		(typeof first.items)[0],
		(typeof first.items)[0],
	];
	const put = (id: string, answer: unknown) =>
		app.request(`/noticed/${id}`, {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ answer }),
		});
	const answered = await put(yes.id, "yes");
	assert.equal(answered.status, 200);
	assert.equal(
		((await answered.json()) as { item: { answer: string } }).item.answer,
		"yes",
	);
	await put(no.id, "no");
	assert.equal((await put(yes.id, "maybe")).status, 400);
	assert.equal((await put(randomUUID(), "yes")).status, 404);
	assert.deepEqual(await confirmedHabits(ME), [yes.text]);

	// A rebuild keeps the answers and never asks the same fact again.
	const rebuilt = (await (
		await post("?refresh=true")
	).json()) as NoticedHabitsResponse;
	assert.equal(asked, 2);
	assert.deepEqual(
		rebuilt.items.slice(0, 2).map((h) => [h.id, h.answer]),
		[
			[yes.id, "yes"],
			[no.id, "no"],
		],
	);
	const texts = rebuilt.items.map((h) => h.text);
	assert.equal(new Set(texts).size, texts.length);
	assert.ok(rebuilt.items.length <= 4);

	// Another rebuild right away: the stored list, and the AI isn't asked.
	const soon = (await (
		await post("?refresh=true")
	).json()) as NoticedHabitsResponse;
	assert.equal(asked, 2);
	assert.deepEqual(soon.items, rebuilt.items);
	await db.delete(transactions).where(eq(transactions.userId, ME));
});

test("habits: two first calls at once build once", { skip }, async () => {
	await db.delete(noticedHabits).where(eq(noticedHabits.userId, ME));
	await seedSixWeeks();
	let asked = 0;
	const app = habitsRouter({
		userId: signedIn,
		ask: async (input) => {
			asked++;
			await sleep(200);
			const facts = input.facts as {
				key: string;
				text: string;
				evidence: string;
			}[];
			return {
				items: facts
					.slice(0, 3)
					.map((f) => ({ key: f.key, text: f.text, evidence: f.evidence })),
			};
		},
	});
	const post = async () =>
		(
			(await (
				await app.request("/noticed", { method: "POST" })
			).json()) as NoticedHabitsResponse
		).items;
	const [a, b] = await Promise.all([post(), post()]);
	assert.equal(asked, 1);
	assert.equal(a.length, 3);
	assert.deepEqual(a, b);
	await db.delete(transactions).where(eq(transactions.userId, ME));
});
