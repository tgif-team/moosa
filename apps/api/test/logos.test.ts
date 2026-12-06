// #308: the shop-logo switch, the one request per shop, and the cache the
// feed draws from.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
	clearLogoCache,
	iconUrl,
	loadLogo,
	logoOf,
	logoSource,
	logosFor,
	prefetchLogos,
} from "../src/lib/period/logos";

const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
const calls: string[] = [];
const fetcher = (async (url: string | URL | Request) => {
	calls.push(String(url));
	return new Response(PNG, { headers: { "content-type": "image/png" } });
}) as typeof fetch;

beforeEach(() => {
	clearLogoCache();
	calls.length = 0;
});

test("the switch: google by default, off, logodev only with a key", () => {
	assert.equal(logoSource({}), "google");
	assert.equal(logoSource({ SHOP_LOGOS: "off" }), "off");
	assert.equal(logoSource({ SHOP_LOGOS: " OFF " }), "off");
	assert.equal(logoSource({ SHOP_LOGOS: "logodev" }), "off");
	assert.equal(
		logoSource({ SHOP_LOGOS: "logodev", LOGO_DEV_TOKEN: "pk_x" }),
		"logodev",
	);
});

test("off: no shop gets a logo, so every row shows initials", () => {
	assert.equal(logoOf("WOLT BUDAPEST", "google"), "wolt.com");
	assert.equal(logoOf("WOLT BUDAPEST", "off"), null);
	assert.deepEqual(logosFor(["wolt.com"], "off"), {});
});

test("only the shop's web address goes out", () => {
	assert.equal(
		iconUrl("wolt.com", "google"),
		"https://www.google.com/s2/favicons?domain=wolt.com&sz=128",
	);
	assert.equal(
		iconUrl("wolt.com", "logodev", { LOGO_DEV_TOKEN: "pk_x" }),
		"https://img.logo.dev/wolt.com?token=pk_x&size=128&format=png",
	);
	assert.equal(iconUrl("wolt.com", "off"), null);
});

test("an unlisted domain is never fetched", async () => {
	assert.equal(
		await loadLogo("evil.example", { fetcher, source: "google" }),
		null,
	);
	assert.equal(calls.length, 0);
});

test("fetched once, kept a week, handed out as a data URI", async () => {
	const uri = await loadLogo("lidl.hu", { fetcher, source: "google", now: 0 });
	assert.equal(
		uri,
		`data:image/png;base64,${Buffer.from(PNG).toString("base64")}`,
	);
	await loadLogo("lidl.hu", { fetcher, source: "google", now: 86_400_000 });
	assert.equal(calls.length, 1);
	assert.deepEqual(logosFor(["lidl.hu", null, "lidl.hu"], "google"), {
		"lidl.hu": uri,
	});
});

test("not an image, or an error: nothing cached, initials stay", async () => {
	const html = (async () =>
		new Response("<html>", {
			headers: { "content-type": "text/html" },
		})) as typeof fetch;
	assert.equal(
		await loadLogo("tesco.hu", { fetcher: html, source: "google" }),
		null,
	);
	const boom = (async () => {
		throw new Error("down");
	}) as typeof fetch;
	assert.equal(
		await loadLogo("tesco.hu", { fetcher: boom, source: "google" }),
		null,
	);
	assert.deepEqual(logosFor(["tesco.hu"], "off"), {});
});

test("prefetch fetches every listed shop once, and nothing when off", async () => {
	const n = await prefetchLogos({ fetcher, source: "google" });
	assert.ok(n > 80, `only ${n} loaded`);
	assert.equal(calls.length, new Set(calls).size);
	assert.ok(
		calls.every((u) =>
			u.startsWith("https://www.google.com/s2/favicons?domain="),
		),
	);
	calls.length = 0;
	assert.equal(await prefetchLogos({ fetcher, source: "off" }), 0);
	assert.equal(calls.length, 0);
});
