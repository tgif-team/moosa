import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { gzipSync } from "node:zlib";
import {
	CalendarFetchError,
	checkHost,
	checkUrl,
	createCalendarFetcher,
	type FetchPolicy,
	fetchCalendar,
	isPublicAddress,
	type Resolver,
} from "../src/lib/calendar/fetch";
import { parseIcs } from "../src/lib/calendar/ics";

const code = async (p: Promise<unknown>) => {
	try {
		await p;
		return "ok";
	} catch (e) {
		assert.ok(e instanceof CalendarFetchError, String(e));
		return e.code;
	}
};

const fake =
	(table: Record<string, string[]>): Resolver =>
	async (host) => {
		const list = table[host];
		if (!list)
			throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
		return list.map((address) => ({
			address,
			family: address.includes(":") ? 6 : 4,
		}));
	};

describe("address and host checks", () => {
	test("public addresses pass", () => {
		for (const ip of ["142.250.185.78", "8.8.8.8", "2a00:1450:4001:82b::200e"])
			assert.equal(isPublicAddress(ip), true, ip);
	});

	test("private, local and special addresses are refused", () => {
		for (const ip of [
			"127.0.0.1",
			"127.1.2.3",
			"10.0.0.5",
			"172.16.0.1",
			"172.31.255.255",
			"192.168.1.1",
			"169.254.169.254",
			"100.64.0.1",
			"100.127.255.254",
			"224.0.0.1",
			"239.255.255.250",
			"0.0.0.0",
			"255.255.255.255",
			"::",
			"::1",
			"fe80::1",
			"fc00::1",
			"fd12:3456::1",
			"ff02::1",
			"::ffff:127.0.0.1",
			"::ffff:7f00:1",
			"::ffff:a9fe:a9fe",
			"64:ff9b::a9fe:a9fe",
			"not-an-ip",
		])
			assert.equal(isPublicAddress(ip), false, ip);
		assert.equal(isPublicAddress("172.32.0.1"), true, "just outside 172.16/12");
		assert.equal(
			isPublicAddress("100.128.0.1"),
			true,
			"just outside 100.64/10",
		);
	});

	test("hosts: names that resolve to private addresses are refused (fake resolver)", async () => {
		const policy = {
			resolve: fake({
				"calendar.google.com": ["142.250.185.78"],
				"evil.example.com": ["10.0.0.5"],
				"mixed.example.com": ["93.184.215.14", "127.0.0.1"],
				"v6.example.com": ["::1"],
				"empty.example.com": [],
			}),
			isAllowedAddress: isPublicAddress,
		};
		assert.equal(await code(checkHost("calendar.google.com", policy)), "ok");
		assert.equal(
			await code(checkHost("evil.example.com", policy)),
			"blocked_host",
		);
		assert.equal(
			await code(checkHost("mixed.example.com", policy)),
			"blocked_host",
		);
		assert.equal(
			await code(checkHost("v6.example.com", policy)),
			"blocked_host",
		);
		assert.equal(
			await code(checkHost("empty.example.com", policy)),
			"unreachable",
		);
		assert.equal(
			await code(checkHost("nxdomain.example.com", policy)),
			"unreachable",
		);
		for (const h of [
			"localhost",
			"api.localhost",
			"printer.local",
			"metadata.google.internal",
			"metadata",
			"router.home.arpa",
			"127.0.0.1",
			"[::1]",
			"169.254.169.254",
		])
			assert.equal(await code(checkHost(h, policy)), "blocked_host", h);
	});

	test("urls: https only (webcal is https), no logins, default port", () => {
		const prod = { allowHttp: false };
		const c = (u: string) => {
			try {
				return checkUrl(u, prod).toString();
			} catch (e) {
				return (e as CalendarFetchError).code;
			}
		};
		assert.equal(
			c("webcal://calendar.google.com/calendar/ical/x/basic.ics"),
			"https://calendar.google.com/calendar/ical/x/basic.ics",
		);
		assert.equal(
			c("  https://moodle.example.edu/cal.ics  "),
			"https://moodle.example.edu/cal.ics",
		);
		assert.equal(c("http://example.com/a.ics"), "not_https");
		assert.equal(c("ftp://example.com/a.ics"), "not_https");
		assert.equal(c("file:///etc/passwd"), "not_https");
		assert.equal(c("https://user:pw@example.com/a.ics"), "bad_request");
		assert.equal(c("https://example.com:8443/a.ics"), "blocked_host");
		assert.equal(c("not a url"), "bad_request");
	});

	test("production fetcher refuses local targets before any connection", async () => {
		assert.equal(
			await code(fetchCalendar("http://example.com/a.ics")),
			"not_https",
		);
		assert.equal(
			await code(fetchCalendar("https://localhost/a.ics")),
			"blocked_host",
		);
		assert.equal(
			await code(fetchCalendar("https://127.0.0.1/a.ics")),
			"blocked_host",
		);
		assert.equal(
			await code(fetchCalendar("https://10.0.0.5/a.ics")),
			"blocked_host",
		);
		assert.equal(
			await code(fetchCalendar("https://169.254.169.254/latest/meta-data/")),
			"blocked_host",
		);
		assert.equal(
			await code(fetchCalendar("https://[::ffff:127.0.0.1]/a.ics")),
			"blocked_host",
		);
	});
});

describe("fetcher against a local fixture server (test policy)", () => {
	const ICS = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n";
	let server: http.Server;
	let base = "";
	before(async () => {
		server = http.createServer((req, res) => {
			const path = req.url ?? "/";
			if (path === "/ok.ics") {
				if (req.headers["if-none-match"] === '"v1"') {
					res.writeHead(304).end();
					return;
				}
				res
					.writeHead(200, { "content-type": "text/calendar", etag: '"v1"' })
					.end(ICS);
			} else if (path === "/gzip.ics") {
				res.writeHead(200, { "content-encoding": "gzip" }).end(gzipSync(ICS));
			} else if (path === "/folded.ics" || path === "/folded-cr.ics") {
				const eol = path === "/folded.ics" ? "\r\n" : "\r";
				const o = Buffer.from("ő");
				res
					.writeHead(200)
					.end(
						Buffer.concat([
							Buffer.from(
								`BEGIN:VCALENDAR${eol}BEGIN:VEVENT${eol}DTSTART:20261206T090000Z${eol}SUMMARY:El`,
							),
							o.subarray(0, 1),
							Buffer.from(`${eol} `),
							o.subarray(1),
							Buffer.from(`adás${eol}END:VEVENT${eol}END:VCALENDAR${eol}`),
						]),
					);
			} else if (path === "/html") {
				res
					.writeHead(200, { "content-type": "text/html" })
					.end("<html>login</html>");
			} else if (path === "/big.ics") {
				res.writeHead(200);
				res.end(`BEGIN:VCALENDAR\r\n${"X".repeat(5000)}`);
			} else if (path === "/bomb.ics") {
				res.writeHead(200, { "content-encoding": "gzip" });
				res.end(gzipSync(`BEGIN:VCALENDAR\r\n${"X".repeat(100_000)}`));
			} else if (path.startsWith("/loop")) {
				const n = Number(path.slice(5) || 0);
				res.writeHead(302, { location: `/loop${n + 1}` }).end();
			} else if (path === "/hop") {
				res.writeHead(302, { location: "/ok.ics" }).end();
			} else if (path === "/to-private") {
				res.writeHead(302, { location: "http://10.0.0.5/cal.ics" }).end();
			} else if (path === "/to-metadata") {
				res.writeHead(302, { location: "https://169.254.169.254/" }).end();
			} else if (path === "/slow") {
				// never answers
			} else if (path === "/404") {
				res.writeHead(404).end("nope");
			}
		});
		await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
		base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});
	after(() => {
		server.closeAllConnections();
		server.close();
	});

	// Only the loopback fixture server is reachable; everything else stays refused.
	const policy: FetchPolicy = {
		resolve: fake({}),
		isAllowedAddress: (ip) => ip === "127.0.0.1",
		allowHttp: true,
		timeoutMs: 500,
		maxBytes: 1000,
		maxRedirects: 3,
	};
	const f = createCalendarFetcher(policy);

	test("fetches, sends conditional headers, handles 304 and gzip", async () => {
		const r = await f(`${base}/ok.ics`);
		assert.equal(r.status, "ok");
		assert.ok(r.status === "ok" && r.body.startsWith("BEGIN:VCALENDAR"));
		assert.ok(r.status === "ok" && r.etag === '"v1"');
		assert.deepEqual(await f(`${base}/ok.ics`, { etag: '"v1"' }), {
			status: "not_modified",
		});
		const g = await f(`${base}/gzip.ics`);
		assert.ok(g.status === "ok" && g.body === ICS);
	});

	test("joins lines folded mid-character before decoding (CRLF and bare CR)", async () => {
		for (const path of ["/folded.ics", "/folded-cr.ics"]) {
			const r = await f(`${base}${path}`);
			assert.equal(r.status, "ok");
			const { events } = parseIcs(r.status === "ok" ? r.body : "", {
				now: new Date("2026-12-06T00:00:00Z"),
				daysBack: 1,
				daysAhead: 1,
				maxEvents: 10,
				maxTitleLength: 200,
			});
			assert.equal(events[0]?.title, "Előadás", path);
		}
	});

	test("follows up to 3 redirects and re-checks every hop", async () => {
		assert.equal((await f(`${base}/hop`)).status, "ok");
		assert.equal(await code(f(`${base}/loop`)), "unreachable");
		assert.equal(await code(f(`${base}/to-private`)), "blocked_host");
		assert.equal(await code(f(`${base}/to-metadata`)), "blocked_host");
	});

	test("refuses non-calendars, oversized and gzip-bomb bodies, errors and timeouts", async () => {
		assert.equal(await code(f(`${base}/html`)), "not_calendar");
		assert.equal(await code(f(`${base}/big.ics`)), "too_large");
		assert.equal(await code(f(`${base}/bomb.ics`)), "too_large");
		assert.equal(await code(f(`${base}/404`)), "unreachable");
		const t0 = Date.now();
		assert.equal(await code(f(`${base}/slow`)), "unreachable");
		assert.ok(Date.now() - t0 < 2000);
	});
});
