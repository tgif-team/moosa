import { lookup as dnsLookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { CALENDAR_LIMITS, type CalendarErrorCode } from "@moosa/shared";

/**
 * Fetches a user-supplied calendar link on a public server, so every step
 * guards against server-side request forgery:
 *
 * - https only (webcal:// is read as https://), default port only, no
 *   user:password in the link;
 * - no local names (localhost, *.local, *.internal, single-label names);
 * - every address the name resolves to must be public: loopback, private,
 *   link-local, unique-local, CGNAT, multicast, reserved and unspecified
 *   ranges are refused, also inside IPv4-mapped / NAT64 IPv6 addresses;
 * - the check runs inside the socket's DNS lookup, so the address that is
 *   checked is the address that is connected to (no DNS-rebinding window);
 * - at most 3 redirects, each hop checked again;
 * - 8 s for the whole fetch, 2 MB body (counted after decompression);
 * - the body must be an iCalendar ("BEGIN:VCALENDAR").
 */

export class CalendarFetchError extends Error {
	constructor(
		readonly code: CalendarErrorCode,
		message: string,
	) {
		super(message);
	}
}

export type ResolvedAddress = { address: string; family: number };
export type Resolver = (hostname: string) => Promise<ResolvedAddress[]>;

export type FetchPolicy = {
	resolve: Resolver;
	/** true: the address may be connected to. */
	isAllowedAddress: (address: string) => boolean;
	/** Production: false. Only tests serve fixtures over plain http. */
	allowHttp: boolean;
	timeoutMs: number;
	maxBytes: number;
	maxRedirects: number;
};

export const defaultResolver: Resolver = (hostname) =>
	dnsLookup(hostname, { all: true });

const blocked = new BlockList();
for (const [net, prefix] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24],
	["192.88.99.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 4],
	["240.0.0.0", 4],
] as const)
	blocked.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
	["::", 128],
	["::1", 128],
	["100::", 64],
	["2001:db8::", 32],
	["fc00::", 7],
	["fe80::", 10],
	["fec0::", 10],
	["ff00::", 8],
] as const)
	blocked.addSubnet(net, prefix, "ipv6");

/** The 8 hextets of an IPv6 address (with an optional dotted IPv4 tail). */
function hextets(ip: string): number[] | null {
	let s = ip.toLowerCase().split("%")[0] ?? "";
	const v4 = s.match(/(\d+\.\d+\.\d+\.\d+)$/)?.[1];
	if (v4) {
		const o = v4.split(".").map(Number);
		s =
			s.slice(0, -v4.length) +
			`${(((o[0] ?? 0) << 8) | (o[1] ?? 0)).toString(16)}:${(((o[2] ?? 0) << 8) | (o[3] ?? 0)).toString(16)}`;
	}
	const [head, tail] = s.split("::");
	const h = head ? head.split(":") : [];
	const t = tail ? tail.split(":") : [];
	const fill = s.includes("::") ? 8 - h.length - t.length : 0;
	const all = [...h, ...Array(fill).fill("0"), ...t].map((x) =>
		Number.parseInt(x, 16),
	);
	return all.length === 8 && all.every((x) => x >= 0 && x <= 0xffff)
		? all
		: null;
}

/** IPv4 carried inside an IPv6 address (::ffff:a.b.c.d, ::a.b.c.d, 64:ff9b::a.b.c.d). */
function embeddedV4(h: number[]): string | null {
	const zeros = (n: number) => h.slice(0, n).every((x) => x === 0);
	const mapped = zeros(5) && (h[5] === 0xffff || h[5] === 0);
	const nat64 =
		h[0] === 0x64 && h[1] === 0xff9b && h.slice(2, 6).every((x) => x === 0);
	if (!mapped && !nat64) return null;
	const a = h[6] ?? 0;
	const b = h[7] ?? 0;
	return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
}

/** true for an address that is safe to connect to from the server. */
export function isPublicAddress(address: string): boolean {
	const family = isIP(address);
	if (family === 4) return !blocked.check(address, "ipv4");
	if (family !== 6) return false;
	const h = hextets(address);
	if (!h) return false;
	const v4 = embeddedV4(h);
	if (v4) return isPublicAddress(v4) && !(v4 === "0.0.0.0");
	return !blocked.check(address, "ipv6");
}

const BLOCKED_NAME =
	/(^|\.)(localhost|local|internal|intranet|lan|home|corp|home\.arpa|localdomain)$/i;

export const PRODUCTION_POLICY: FetchPolicy = {
	resolve: defaultResolver,
	isAllowedAddress: isPublicAddress,
	allowHttp: false,
	timeoutMs: 8000,
	maxBytes: CALENDAR_LIMITS.maxLinkBytes,
	maxRedirects: 3,
};

const ERR = {
	bad: "That doesn't look like a calendar link. Copy the full address (it usually ends in .ics).",
	https:
		"Only secure (https) calendar links work. Copy the link that starts with https:// or webcal://.",
	login:
		"Remove the username and password from the link; use the calendar's private address instead.",
	port: "This link uses an unusual port. Use the calendar's standard https address.",
	blocked:
		"This link points to a private or local address, so Moosa can't open it.",
	unreachable:
		"Moosa couldn't open this link. Check that it's the calendar's public or secret address and try again.",
	timeout:
		"The calendar server took too long to answer. Try again in a minute.",
	notCalendar:
		"This link didn't return a calendar. Copy the iCal / .ics address, not the web page.",
	tooLarge: "This calendar is too large to import (over 2 MB).",
	redirects: "This link redirects too many times.",
} as const;

/** Parses and checks a link before any network access. */
export function checkUrl(
	input: string,
	policy: Pick<FetchPolicy, "allowHttp">,
): URL {
	const raw = input.trim().replace(/^webcals?:\/\//i, "https://");
	let url: URL;
	try {
		url = new URL(raw);
	} catch {
		throw new CalendarFetchError("bad_request", ERR.bad);
	}
	const httpOk = policy.allowHttp && url.protocol === "http:";
	if (url.protocol !== "https:" && !httpOk)
		throw new CalendarFetchError("not_https", ERR.https);
	if (url.username || url.password)
		throw new CalendarFetchError("bad_request", ERR.login);
	if (url.port && !httpOk)
		throw new CalendarFetchError("blocked_host", ERR.port);
	const host = url.hostname.replace(/^\[|\]$/g, "");
	if (!host) throw new CalendarFetchError("bad_request", ERR.bad);
	return url;
}

/** Throws unless the host is a public name or address (the name is resolved). */
export async function checkHost(
	hostname: string,
	policy: Pick<FetchPolicy, "resolve" | "isAllowedAddress">,
): Promise<ResolvedAddress[]> {
	const host = hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
	if (isIP(host)) {
		if (!policy.isAllowedAddress(host))
			throw new CalendarFetchError("blocked_host", ERR.blocked);
		return [{ address: host, family: isIP(host) }];
	}
	if (!host.includes(".") || BLOCKED_NAME.test(host))
		throw new CalendarFetchError("blocked_host", ERR.blocked);
	let addresses: ResolvedAddress[];
	try {
		addresses = await policy.resolve(host);
	} catch {
		throw new CalendarFetchError("unreachable", ERR.unreachable);
	}
	if (!addresses.length)
		throw new CalendarFetchError("unreachable", ERR.unreachable);
	if (addresses.some((a) => !policy.isAllowedAddress(a.address)))
		throw new CalendarFetchError("blocked_host", ERR.blocked);
	return addresses;
}

/** A socket lookup that only ever yields checked addresses. */
function guardedLookup(policy: FetchPolicy): LookupFunction {
	return (hostname, options, callback) => {
		checkHost(hostname, policy).then(
			(addresses) => {
				const family = options.family;
				const usable = family
					? addresses.filter((a) => a.family === family)
					: addresses;
				if (!usable.length) {
					callback(
						new CalendarFetchError("unreachable", ERR.unreachable),
						"",
						0,
					);
					return;
				}
				if (options.all)
					(callback as unknown as (e: null, a: ResolvedAddress[]) => void)(
						null,
						usable,
					);
				else callback(null, usable[0]?.address ?? "", usable[0]?.family ?? 4);
			},
			(e: Error) => callback(e as NodeJS.ErrnoException, "", 0),
		);
	};
}

export type FetchResult =
	| {
			status: "ok";
			body: string;
			etag: string | null;
			lastModified: string | null;
	  }
	| { status: "not_modified" };

type Hop = {
	status: number;
	headers: http.IncomingHttpHeaders;
	body: string | null;
};

function requestOnce(
	url: URL,
	policy: FetchPolicy,
	headers: Record<string, string>,
	signal: AbortSignal,
): Promise<Hop> {
	return new Promise((resolve, reject) => {
		// Any stalled stage (connect, headers, body, decompression) ends here.
		signal.addEventListener("abort", () => reject(new Error("aborted")), {
			once: true,
		});
		const mod = url.protocol === "http:" ? http : https;
		const req = mod.request(
			url,
			{
				method: "GET",
				headers: {
					accept: "text/calendar, text/plain;q=0.9, */*;q=0.5",
					"accept-encoding": "gzip, deflate, br",
					"user-agent": "Moosa-Calendar/1.0",
					...headers,
				},
				lookup: guardedLookup(policy),
				signal,
			},
			(res) => {
				const status = res.statusCode ?? 0;
				if (status !== 200) {
					res.resume();
					resolve({ status, headers: res.headers, body: null });
					return;
				}
				const declared = Number(res.headers["content-length"] ?? 0);
				const encoding = String(
					res.headers["content-encoding"] ?? "",
				).toLowerCase();
				if (!encoding && declared > policy.maxBytes) {
					reject(new CalendarFetchError("too_large", ERR.tooLarge));
					res.destroy();
					return;
				}
				const stream =
					encoding === "gzip" || encoding === "x-gzip"
						? res.pipe(createGunzip())
						: encoding === "deflate"
							? res.pipe(createInflate())
							: encoding === "br"
								? res.pipe(createBrotliDecompress())
								: res;
				res.on("error", reject);
				res.on("aborted", () => reject(new Error("aborted")));
				const chunks: Buffer[] = [];
				let size = 0;
				stream.on("data", (chunk: Buffer) => {
					size += chunk.length;
					if (size > policy.maxBytes) {
						reject(new CalendarFetchError("too_large", ERR.tooLarge));
						res.destroy();
						stream.destroy();
						return;
					}
					chunks.push(chunk);
				});
				stream.on("end", () =>
					resolve({
						status,
						headers: res.headers,
						body: Buffer.from(
							Buffer.concat(chunks)
								.toString("latin1")
								.replace(/(\r\n?|\n)[ \t]/g, ""),
							"latin1",
						).toString("utf8"),
					}),
				);
				stream.on("error", (e) => reject(e));
			},
		);
		req.on("error", reject);
		req.end();
	});
}

/** Looks like an iCalendar: "BEGIN:VCALENDAR" right at the start. */
export const looksLikeCalendar = (body: string) =>
	/^\s*BEGIN:VCALENDAR/i.test(body.replace(/^﻿/, "").slice(0, 1024));

export type CalendarFetcher = (
	link: string,
	conditional?: { etag?: string | null; lastModified?: string | null },
) => Promise<FetchResult>;

export function createCalendarFetcher(policy: FetchPolicy): CalendarFetcher {
	return async (link, conditional) => {
		let url = checkUrl(link, policy);
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), policy.timeoutMs);
		try {
			for (let hop = 0; ; hop++) {
				await checkHost(url.hostname, policy);
				const headers: Record<string, string> = {};
				if (hop === 0 && conditional?.etag)
					headers["if-none-match"] = conditional.etag;
				if (hop === 0 && conditional?.lastModified)
					headers["if-modified-since"] = conditional.lastModified;
				let res: Hop;
				try {
					res = await requestOnce(url, policy, headers, controller.signal);
				} catch (e) {
					if (e instanceof CalendarFetchError) throw e;
					if (controller.signal.aborted)
						throw new CalendarFetchError("unreachable", ERR.timeout);
					const cause = (e as { cause?: unknown }).cause;
					if (cause instanceof CalendarFetchError) throw cause;
					throw new CalendarFetchError("unreachable", ERR.unreachable);
				}
				if ([301, 302, 303, 307, 308].includes(res.status)) {
					const location = res.headers.location;
					if (!location)
						throw new CalendarFetchError("unreachable", ERR.unreachable);
					if (hop >= policy.maxRedirects)
						throw new CalendarFetchError("unreachable", ERR.redirects);
					let next: URL;
					try {
						next = new URL(location, url);
					} catch {
						throw new CalendarFetchError("unreachable", ERR.unreachable);
					}
					url = checkUrl(next.toString(), policy);
					continue;
				}
				if (res.status === 304) return { status: "not_modified" };
				if (res.status !== 200 || res.body === null)
					throw new CalendarFetchError("unreachable", ERR.unreachable);
				if (!looksLikeCalendar(res.body))
					throw new CalendarFetchError("not_calendar", ERR.notCalendar);
				const header = (h: string | string[] | undefined) =>
					typeof h === "string" ? h : null;
				return {
					status: "ok",
					body: res.body,
					etag: header(res.headers.etag),
					lastModified: header(res.headers["last-modified"]),
				};
			}
		} finally {
			clearTimeout(timer);
		}
	};
}

export const fetchCalendar = createCalendarFetcher(PRODUCTION_POLICY);
