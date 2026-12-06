import assert from "node:assert/strict";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import {
	type BankConfig,
	bankClient,
	type EbTransaction,
	mayConnect,
	readConfig,
	readSetups,
	setupsFor,
	signToken,
} from "../src/lib/bank/client";
import { refHashes, toPurchases } from "../src/lib/bank/map";
import { pauseTime } from "../src/lib/bank/time";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
	modulusLength: 2048,
	privateKeyEncoding: { type: "pkcs8", format: "pem" },
	publicKeyEncoding: { type: "spki", format: "pem" },
});
const config: BankConfig = {
	appId: "app-1",
	privateKey,
	redirectUrl: "https://example.test/api/bank/callback",
	sandbox: false,
	allowedUserIds: ["owner"],
};

const entry = (over: Partial<EbTransaction> = {}): EbTransaction => ({
	transaction_amount: { amount: "1290", currency: "HUF" },
	credit_debit_indicator: "DBIT",
	status: "BOOK",
	booking_date: "2026-12-03",
	creditor: { name: "LIDL Budapest 112" },
	...over,
});

test("the token is signed for our application", () => {
	const [head, body, signature] = signToken(config).split(".") as [
		string,
		string,
		string,
	];
	assert.equal(JSON.parse(String(Buffer.from(head, "base64url"))).kid, "app-1");
	assert.ok(
		createVerify("RSA-SHA256")
			.update(`${head}.${body}`)
			.verify(publicKey, signature, "base64url"),
	);
});

test("off without settings; real banks only for listed users", () => {
	assert.equal(readConfig({}), null);
	assert.equal(mayConnect(config, "owner"), true);
	assert.equal(mayConnect(config, "someone"), false);
	assert.equal(mayConnect({ ...config, sandbox: true }, "someone"), true);
});

test("two setups: production next to the sandbox, for listed users only", () => {
	const env = {
		EB_APP_ID: "sandbox-app",
		EB_PRIVATE_KEY_PEM: "key-1",
		EB_REDIRECT_URL: "https://example.test/api/bank/callback",
		EB_SANDBOX: "true",
		EB_ALLOWED_USER_IDS: " owner , ",
	};
	// Only the old settings: as before, no production.
	const before = readSetups(env);
	assert.equal(before.default?.appId, "sandbox-app");
	assert.equal(before.default?.sandbox, true);
	assert.equal(before.production, null);

	const both = readSetups({
		...env,
		EB_PROD_APP_ID: "prod-app",
		EB_PROD_PRIVATE_KEY_PEM: "line1\\nline2",
	});
	assert.deepEqual(both.default, before.default);
	assert.deepEqual(both.production, {
		appId: "prod-app",
		privateKey: "line1\nline2",
		redirectUrl: "https://example.test/api/bank/callback",
		sandbox: false,
		allowedUserIds: ["owner"],
	});
	// Moosa's own test bank is there for everyone, whatever else is set.
	assert.deepEqual(Object.keys(setupsFor(both, "owner")), [
		"default",
		"production",
		"demo",
	]);
	assert.deepEqual(Object.keys(setupsFor(both, "someone")), [
		"default",
		"demo",
	]);
	// A production application alone is closed to everyone not listed.
	const prodOnly = { default: null, production: both.production };
	assert.deepEqual(Object.keys(setupsFor(prodOnly, "someone")), []);
});

test("all pages are read and failures get a safe code", async () => {
	const pages = [
		{ transactions: [entry()], continuation_key: "next" },
		{ transactions: [entry()] },
	];
	const ok = bankClient(config, (async () =>
		Response.json(pages.shift())) as typeof fetch);
	assert.equal((await ok.transactions("a", "2026-09-01")).length, 2);
	const limited = bankClient(
		config,
		(async () => new Response("{}", { status: 429 })) as typeof fetch,
	);
	await assert.rejects(limited.banks("HU"), { code: "rate_limited" });
});

test("only spending becomes purchases, with the date only", () => {
	const purchases = toPurchases([
		entry(),
		entry({ status: "RJCT" }),
		entry({
			credit_debit_indicator: "CRDT",
			creditor: null,
			debtor: { name: "Employer" },
		}),
		entry({
			creditor: { name: "Somebody Private" },
			remittance_information: ["átutalás"],
		}),
		entry({
			creditor: { name: "Some Corner Place" },
			merchant_category_code: "5814",
			transaction_date: "2026-12-01",
		}),
	]);
	assert.deepEqual(
		purchases.map((p) => [p.merchantName, p.category, p.day, p.dateOnly]),
		[
			["Lidl", "groceries", "2026-12-03", true],
			["Some Corner Place", "fast_food", "2026-12-01", true],
		],
	);
});

test("a file of only incoming money has no purchases", () => {
	assert.deepEqual(
		toPurchases([entry({ credit_debit_indicator: "CRDT" })]),
		[],
	);
});

test("equal entries without a bank reference stay apart", () => {
	const [a, b] = refHashes([entry(), entry()]);
	assert.notEqual(a, b);
	assert.deepEqual(refHashes([entry(), entry()]), [a, b]);
});

test("pending payments count and are marked; cancelled ones do not", () => {
	const purchases = toPurchases([
		entry({ status: "PDNG" }),
		entry({ status: "HOLD", creditor: { name: "Wolt" } }),
		entry({ status: "CNCL" }),
		entry({ status: "SCHD" }),
	]);
	assert.deepEqual(
		purchases.map((p) => [p.merchantName, p.pending]),
		[
			["Lidl", true],
			["Wolt", true],
		],
	);
});

test("only a request with the user's address counts as present", async () => {
	const seen: (string | null)[] = [];
	const client = bankClient(config, (async (_url, init) => {
		seen.push(new Headers(init?.headers).get("Psu-Ip-Address"));
		return Response.json({ transactions: [] });
	}) as typeof fetch);
	await client.transactions("a", "2026-09-01");
	await client.transactions("a", "2026-09-01", {
		ip: "203.0.113.7",
		userAgent: "test",
	});
	assert.deepEqual(seen, [null, "203.0.113.7"]);
});

test("a continued Pause gives the time only when it can't be another one", () => {
	const purchase = { cents: 129_000, currency: "HUF", day: "2026-12-03" };
	const pause = {
		total: { amount: "1290", currency: "HUF" },
		at: new Date("2026-12-03T22:40:00Z"),
	};
	// 23:40 in Budapest, still 3 December.
	assert.equal(pauseTime(purchase, [pause], [purchase]), pause.at);
	assert.equal(pauseTime(purchase, [pause, pause], [purchase]), null);
	assert.equal(pauseTime(purchase, [pause], [purchase, purchase]), null);
	const next = { ...purchase, day: "2026-12-04" };
	assert.equal(pauseTime(next, [pause], [next]), null);
	assert.equal(
		pauseTime(purchase, [{ ...pause, total: null }], [purchase]),
		null,
	);
});

test("a merchant code places a shop the name rules do not know", () => {
	const [purchase] = toPurchases([
		entry({
			creditor: { name: "Corner Dental" },
			merchant_category_code: "5912",
		}),
	]);
	assert.equal(purchase?.category, "health");
});
