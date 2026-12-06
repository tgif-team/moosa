import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type {
	BankCompleteResponse,
	BankConnection,
	BankConnectionsResponse,
	HabitSummary,
} from "@moosa/shared";
import type { Result } from "../lib/onboarding/api.ts";
import {
	accountEnding,
	activeConnection,
	authOutcome,
	authReturnFromParams,
	bankInitial,
	bankProblem,
	filterBanks,
	linkedLine,
	parseAuthReturn,
	problemText,
	queryParams,
	resolveComplete,
	waitForSync,
} from "../lib/onboarding/bank.ts";
import { bankConsent } from "../lib/onboarding/bank-consent.ts";
import {
	deliverReturn,
	finishOnce,
	markHandled,
	onReturn,
	resetBankReturn,
	takeReturn,
} from "../lib/onboarding/bank-return.ts";

const conn = (over: Partial<BankConnection> = {}): BankConnection => ({
	id: "00000000-0000-4000-8000-000000000001",
	bank: "OTP Bank",
	country: "HU",
	status: "active",
	validUntil: "2027-03-01T00:00:00.000Z",
	lastSyncedAt: null,
	accounts: [{ last4: "1234", currency: "HUF" }],
	syncing: false,
	...over,
});

const summary = { purchases: 120 } as HabitSummary;

// ---- URLs -------------------------------------------------------------------

test("a build's return URL: code and state", () => {
	assert.deepEqual(parseAuthReturn("moosa://bank?state=abc&code=x%2By"), {
		kind: "code",
		code: "x+y",
		state: "abc",
	});
});

test("Expo Go's return URL works the same way", () => {
	assert.deepEqual(
		parseAuthReturn("exp://192.168.1.5:8081/--/bank?code=c1&state=s1#frag"),
		{ kind: "code", code: "c1", state: "s1" },
	);
});

test("errors from the bank and our callback", () => {
	assert.deepEqual(parseAuthReturn("moosa://bank?error=expired"), {
		kind: "problem",
		problem: "expired",
		state: null,
	});
	assert.deepEqual(
		parseAuthReturn("moosa://bank?state=s&error=access_denied"),
		{ kind: "problem", problem: "cancelled", state: "s" },
	);
	assert.deepEqual(parseAuthReturn("moosa://bank?state=s&error=not_approved"), {
		kind: "problem",
		problem: "cancelled",
		state: "s",
	});
	assert.deepEqual(parseAuthReturn("moosa://bank?state=s&error=server_error"), {
		kind: "problem",
		problem: "unreachable",
		state: "s",
	});
	assert.deepEqual(
		parseAuthReturn("moosa://bank?state=s&error=temporarily_unavailable"),
		{ kind: "problem", problem: "unreachable", state: "s" },
	);
	assert.deepEqual(
		parseAuthReturn("moosa://bank?state=s&error=invalid_request"),
		{
			kind: "problem",
			problem: "failed",
			state: "s",
		},
	);
});

test("half a return is a failure, nothing is no return", () => {
	assert.deepEqual(parseAuthReturn("moosa://bank?code=only"), {
		kind: "problem",
		problem: "failed",
		state: null,
	});
	assert.equal(parseAuthReturn("moosa://bank"), null);
	assert.equal(authReturnFromParams({}), null);
	assert.deepEqual(authReturnFromParams({ code: ["a", "b"], state: "s" }), {
		kind: "code",
		code: "a",
		state: "s",
	});
});

test("query parsing survives a broken escape and plus signs", () => {
	assert.deepEqual(queryParams("x://y?a=%E0%A4%A&b=1+2&c"), {
		b: "1 2",
		c: "",
	});
});

test("the login window's result", () => {
	assert.deepEqual(authOutcome({ type: "cancel" }), {
		kind: "problem",
		problem: "cancelled",
		state: null,
	});
	assert.equal(authOutcome({ type: "dismiss" }).kind, "problem");
	assert.deepEqual(
		authOutcome({ type: "success", url: "moosa://bank?code=c&state=s" }),
		{ kind: "code", code: "c", state: "s" },
	);
	assert.deepEqual(authOutcome({ type: "success", url: "moosa://bank" }), {
		kind: "problem",
		problem: "failed",
		state: null,
	});
	assert.deepEqual(authOutcome({ type: "locked" }), {
		kind: "problem",
		problem: "failed",
		state: null,
	});
});

// ---- Errors -----------------------------------------------------------------

test("status first: 401, 404 and 500 carry no code", () => {
	assert.equal(bankProblem(0, null), "offline");
	assert.equal(bankProblem(401, { error: "Unauthorized" }), "signed_out");
	assert.equal(bankProblem(404, { error: "not found" }), "not_available");
	assert.equal(bankProblem(500, { error: "x" }), "server");
});

test("server codes map to calm problems", () => {
	const body = (code: string) => ({ code, error: "x" });
	assert.equal(bankProblem(400, body("login_expired")), "expired");
	assert.equal(bankProblem(502, body("session_expired")), "expired");
	assert.equal(bankProblem(429, body("rate_limited")), "rate_limited");
	assert.equal(bankProblem(502, body("bank_unreachable")), "unreachable");
	assert.equal(bankProblem(400, body("no_accounts")), "no_accounts");
	assert.equal(bankProblem(400, body("unknown_bank")), "unknown_bank");
	assert.equal(bankProblem(503, body("not_configured")), "not_available");
	assert.equal(bankProblem(403, body("not_allowed")), "not_available");
	assert.equal(bankProblem(400, body("bad_request")), "failed");
	assert.equal(bankProblem(429, null), "rate_limited");
	assert.equal(bankProblem(504, null), "unreachable");
	assert.equal(bankProblem(418, null), "failed");
});

test("problem lines: the consent wording where it exists, the bank's name where known", () => {
	assert.equal(problemText("cancelled"), bankConsent.cancelled);
	assert.equal(problemText("failed"), bankConsent.failed);
	assert.match(
		problemText("unreachable", "OTP Bank"),
		/^OTP Bank didn't answer/,
	);
	assert.match(problemText("unreachable", null), /^Your bank didn't answer/);
	assert.match(problemText("expired"), /timed out/);
	assert.match(problemText("rate_limited"), /slow down/);
	// Voice: never "should", no guilt words.
	for (const p of [
		"cancelled",
		"expired",
		"unreachable",
		"rate_limited",
		"no_accounts",
		"unknown_bank",
		"not_available",
		"offline",
		"signed_out",
		"server",
		"failed",
	] as const) {
		assert.doesNotMatch(problemText(p), /should|fail|error|·/i, p);
	}
});

// ---- Texts ------------------------------------------------------------------

test("account ending", () => {
	assert.equal(accountEnding(conn()), "Account ending 1234");
	assert.equal(accountEnding(conn({ accounts: [] })), null);
	assert.equal(
		accountEnding(
			conn({
				accounts: [
					{ last4: "4821", currency: null },
					{ last4: "1234", currency: null },
					{ last4: "5678", currency: null },
					{ last4: "9999", currency: null },
				],
			}),
		),
		"Accounts ending 4821, 1234 and 5678",
	);
});

test("linked line only when rows were matched", () => {
	assert.equal(linkedLine(0), null);
	assert.match(linkedLine(3) ?? "", /nothing counts twice/);
});

test("bank search ignores case and accents, keeps the server's order", () => {
	const banks = [
		{ name: "Mock ASPSP", country: "FI", logo: null, sandbox: true },
		{ name: "OTP Bank", country: "HU", logo: null, sandbox: false },
		{ name: "Gránit Bank", country: "HU", logo: null, sandbox: false },
	];
	assert.deepEqual(
		filterBanks(banks, "").map((b) => b.name),
		["Mock ASPSP", "OTP Bank", "Gránit Bank"],
	);
	assert.deepEqual(
		filterBanks(banks, " granit ").map((b) => b.name),
		["Gránit Bank"],
	);
	assert.deepEqual(
		filterBanks(banks, "BANK").map((b) => b.name),
		["OTP Bank", "Gránit Bank"],
	);
	assert.deepEqual(filterBanks(banks, "zzz"), []);
	assert.equal(bankInitial(" ërste"), "Ë");
	assert.equal(bankInitial("&&"), "?");
});

test("the active connection is the one onboarding shows", () => {
	assert.equal(activeConnection([]), null);
	assert.equal(
		activeConnection([conn({ id: "a", status: "expired" }), conn({ id: "b" })])
			?.id,
		"b",
	);
});

// ---- Waiting for the first fetch -----------------------------------------

const list = (
	...connections: BankConnection[]
): Result<BankConnectionsResponse> => ({
	ok: true,
	data: { available: true, connections },
});
const noSleep = async () => {};

test("polling stops as soon as the connection stops syncing", async () => {
	let calls = 0;
	const replies = [
		list(conn({ syncing: true })),
		{ ok: false as const, status: 0, body: null },
		list(conn({ syncing: false, lastSyncedAt: "2026-12-05T10:00:00.000Z" })),
	];
	const out = await waitForSync(conn({ syncing: true }), {
		connections: async () => replies[calls++] ?? list(),
		sleep: noSleep,
	});
	assert.equal(out.kind, "done");
	assert.equal(calls, 3);
});

test("polling is capped", async () => {
	let calls = 0;
	const slept: number[] = [];
	const out = await waitForSync(
		conn({ syncing: true }),
		{
			connections: async () => {
				calls++;
				return list(conn({ syncing: true }));
			},
			sleep: async (ms) => {
				slept.push(ms);
			},
		},
		{ intervalMs: 50, maxTries: 4 },
	);
	assert.equal(out.kind, "still_syncing");
	assert.equal(calls, 4);
	assert.deepEqual(slept, [50, 50, 50, 50]);
});

test("polling notices a removed connection, and stops when cancelled", async () => {
	assert.deepEqual(
		await waitForSync(conn({ syncing: true }), {
			connections: async () => list(),
			sleep: noSleep,
		}),
		{ kind: "gone" },
	);
	let calls = 0;
	const out = await waitForSync(conn({ syncing: true }), {
		connections: async () => {
			calls++;
			return list(conn({ syncing: true }));
		},
		sleep: noSleep,
		cancelled: () => true,
	});
	assert.equal(out.kind, "still_syncing");
	assert.equal(calls, 0);
});

const complete = (
	over: Partial<BankCompleteResponse>,
): Result<BankCompleteResponse> => ({
	ok: true,
	data: {
		connection: conn(),
		imported: 10,
		linked: 0,
		syncing: false,
		warning: null,
		summary,
		...over,
	},
});
const deps = (over: Partial<Parameters<typeof resolveComplete>[1]> = {}) => ({
	connections: async () => list(conn()),
	summary: async (): Promise<Result<HabitSummary>> => ({
		ok: true,
		data: summary,
	}),
	sleep: noSleep,
	...over,
});

test("complete: the summary straight away", async () => {
	const out = await resolveComplete(complete({ linked: 4 }), deps());
	assert.equal(out.kind, "found");
	assert.equal(out.kind === "found" && out.linked, 4);
});

test("complete: a warning means connected, purchases later", async () => {
	assert.deepEqual(
		await resolveComplete(
			complete({ warning: "Your bank didn't answer", summary: null }),
			deps(),
		),
		{ kind: "later", connection: conn(), reason: "warning" },
	);
	assert.deepEqual(
		await resolveComplete(complete({ warning: "x", connection: null }), deps()),
		{ kind: "problem", problem: "unreachable" },
	);
});

test("complete: syncing waits, then reads the summary", async () => {
	let syncingSeen = false;
	let summaryCalls = 0;
	const out = await resolveComplete(
		complete({
			syncing: true,
			summary: null,
			connection: conn({ syncing: true }),
		}),
		deps({
			onSyncing: () => {
				syncingSeen = true;
			},
			summary: async () => {
				summaryCalls++;
				return { ok: true, data: summary };
			},
		}),
	);
	assert.equal(syncingSeen, true);
	assert.equal(summaryCalls, 1);
	assert.equal(out.kind, "found");
});

test("complete: still syncing at the cap means later", async () => {
	const out = await resolveComplete(
		complete({
			syncing: true,
			summary: null,
			connection: conn({ syncing: true }),
		}),
		deps({ connections: async () => list(conn({ syncing: true })) }),
		{ intervalMs: 0, maxTries: 2 },
	);
	assert.equal(out.kind, "later");
	assert.equal(out.kind === "later" && out.reason, "syncing");
});

test("complete: errors map through the status first", async () => {
	assert.deepEqual(
		await resolveComplete(
			{ ok: false, status: 400, body: { code: "login_expired", error: "x" } },
			deps(),
		),
		{ kind: "problem", problem: "expired" },
	);
	assert.deepEqual(
		await resolveComplete({ ok: false, status: 500, body: null }, deps()),
		{ kind: "problem", problem: "server" },
	);
});

// ---- The deep-link handoff ---------------------------------------------------

beforeEach(() => resetBankReturn());

test("a return through the link waits for the step, once", () => {
	let pinged = 0;
	const off = onReturn(() => {
		pinged++;
	});
	deliverReturn({ kind: "code", code: "c", state: "s1" });
	assert.equal(pinged, 1);
	assert.deepEqual(takeReturn(), { kind: "code", code: "c", state: "s1" });
	assert.equal(takeReturn(), null);
	off();
});

test("a login the step already handled is dropped", () => {
	markHandled("s2");
	deliverReturn({ kind: "code", code: "c", state: "s2" });
	assert.equal(takeReturn(), null);
});

test("one login is finished once, whoever asks", async () => {
	let runs = 0;
	const finish = async () => {
		runs++;
		return runs;
	};
	const [a, b] = await Promise.all([
		finishOnce("s3", finish),
		finishOnce("s3", finish),
	]);
	assert.equal(runs, 1);
	assert.equal(a, b);
});
