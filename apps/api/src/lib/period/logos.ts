// Shop logos for the Money feed (#267, D4; #308). A shop Moosa knows gets its
// website here; our server fetches every listed shop's icon from one icon
// service when it starts (not when someone pays), keeps it, and hands it to
// the phone inside the feed itself, so the phone never calls anyone else and
// only a shop's web address ever leaves us: never a person, an amount or a
// date. Anyone else gets initials.
//
// One switch, SHOP_LOGOS, picks the service or turns logos off:
//   google  (default) Google's public favicon service, undocumented, no key
//   logodev logo.dev's image API; needs LOGO_DEV_TOKEN (a publishable pk_ key)
//   off     no logos anywhere: every row shows initials on its category colour
import { fold } from "../import/normalise";

/** Words in the shop's name (folded, accents off) → its website. */
const SHOPS: [RegExp, string][] = [
	// Groceries and drugstores
	[/\blidl\b/, "lidl.hu"],
	[/\baldi\b/, "aldi.hu"],
	[/\bspar\b|interspar/, "spar.hu"],
	[/\btesco\b/, "tesco.hu"],
	[/\bauchan\b/, "auchan.hu"],
	[/\bpenny\b/, "penny.hu"],
	[/\bcba\b|\bprima\b/, "cba.hu"],
	[/\bcoop\b/, "coop.hu"],
	[/\brossmann\b/, "rossmann.hu"],
	[/\bdm\b|drogerie markt/, "dm.hu"],
	[/\bmuller\b/, "mueller.hu"],
	[/\bdouglas\b/, "douglas.hu"],
	[/\bpepco\b/, "pepco.hu"],
	// Food out and delivery
	[/\bwolt\b/, "wolt.com"],
	[/\bfoodora\b|netpincer/, "foodora.hu"],
	[/mcdonald/, "mcdonalds.com"],
	[/burger ?king/, "burgerking.hu"],
	[/\bkfc\b/, "kfc.hu"],
	[/starbucks/, "starbucks.com"],
	[/costa coffee|\bcosta\b/, "costa.co.uk"],
	[/\bsubway\b/, "subway.com"],
	[/pizza ?hut/, "pizzahut.hu"],
	[/domino.?s/, "dominos.com"],
	[/five guys/, "fiveguys.com"],
	[/\bfornetti\b/, "fornetti.hu"],
	[/\blipoti\b/, "lipoti.hu"],
	[/\bbudapest bagel|\bbagel\b/, "budapestbagel.hu"],
	// Getting around
	[/\bbolt\b/, "bolt.eu"],
	[/\buber\b/, "uber.com"],
	[/\bbkk\b|budapesti kozlekedesi/, "bkk.hu"],
	[/\bmav\b|mav-start/, "mavcsoport.hu"],
	[/volanbusz/, "volanbusz.hu"],
	[/flixbus/, "flixbus.com"],
	[/ryanair/, "ryanair.com"],
	[/wizz ?air/, "wizzair.com"],
	[/\bmol\b/, "mol.hu"],
	[/\bomv\b/, "omv.hu"],
	[/\bshell\b/, "shell.hu"],
	[/airbnb/, "airbnb.com"],
	[/booking\.com|\bbooking\b/, "booking.com"],
	// Shopping
	[/\bikea\b/, "ikea.com"],
	[/decathlon/, "decathlon.hu"],
	[/\bh ?& ?m\b|\bhm\b/, "hm.com"],
	[/\bzara\b/, "zara.com"],
	[/primark/, "primark.com"],
	[/media ?markt/, "mediamarkt.hu"],
	[/euronics/, "euronics.hu"],
	[/\balza\b/, "alza.hu"],
	[/\bemag\b/, "emag.hu"],
	[/amazon|\bamzn\b/, "amazon.com"],
	[/\btemu\b/, "temu.com"],
	[/shein/, "shein.com"],
	[/aliexpress/, "aliexpress.com"],
	[/\blibri\b/, "libri.hu"],
	[/bookline/, "bookline.hu"],
	[/\bjysk\b/, "jysk.hu"],
	[/\bobi\b/, "obi.hu"],
	[/praktiker/, "praktiker.hu"],
	[/\btedi\b/, "tedi.com"],
	// Subscriptions and software
	[/netflix/, "netflix.com"],
	[/spotify/, "spotify.com"],
	[/youtube/, "youtube.com"],
	[/disney/, "disneyplus.com"],
	[/hbo|\bmax\.com\b/, "max.com"],
	[/apple\.com|\bapple\b|itunes/, "apple.com"],
	[/google/, "google.com"],
	[/microsoft|xbox/, "microsoft.com"],
	[/playstation|\bpsn\b|sony interactive/, "playstation.com"],
	[/\bsteam\b|steampowered/, "steampowered.com"],
	[/openai|chatgpt/, "openai.com"],
	[/anthropic|claude\.ai/, "anthropic.com"],
	[/\bnotion\b/, "notion.so"],
	[/\bfigma\b/, "figma.com"],
	[/\badobe\b/, "adobe.com"],
	[/duolingo/, "duolingo.com"],
	// Phone, banks and gyms
	[/telekom/, "telekom.hu"],
	[/vodafone/, "vodafone.hu"],
	[/yettel/, "yettel.hu"],
	[/\bdigi\b/, "digi.hu"],
	[/revolut/, "revolut.com"],
	[/\botp\b/, "otpbank.hu"],
	[/\berste\b/, "erstebank.hu"],
	[/\bk ?& ?h\b|\bkh bank\b/, "kh.hu"],
	[/raiffeisen/, "raiffeisen.hu"],
	[/\bwise\b/, "wise.com"],
	[/paypal/, "paypal.com"],
	[/spirit fitness/, "spiritfitness.hu"],
	[/allyoucanmove|all you can move/, "allyoucanmove.hu"],
	[/\bmyclub\b/, "myclub.hu"],
];

const DOMAINS = [...new Set(SHOPS.map(([, d]) => d))];
const KNOWN = new Set(DOMAINS);

export type LogoSource = "google" | "logodev" | "off";

/** Which icon service is in use; "off" when switched off or not set up. */
export function logoSource(env = process.env): LogoSource {
	const want = (env.SHOP_LOGOS ?? "google").trim().toLowerCase();
	if (want === "off") return "off";
	if (want === "logodev") return env.LOGO_DEV_TOKEN ? "logodev" : "off";
	return "google";
}

/** The shop's website when Moosa knows it and logos are on; null otherwise. */
export function logoOf(name: string, source = logoSource()): string | null {
	if (source === "off") return null;
	const text = fold(name);
	for (const [re, domain] of SHOPS) if (re.test(text)) return domain;
	return null;
}

/** Only these may be fetched: nothing outside Moosa's own list leaves us. */
export const knownLogo = (domain: string) => KNOWN.has(domain);

/** "Wolt" → "WO", "Nagy Anna" → "NA", "7-Eleven" → "7E". */
export function initialsOf(name: string): string {
	const words = name
		.replace(/[^\p{L}\p{N}\s]/gu, " ")
		.split(/\s+/)
		.filter(Boolean);
	if (words.length === 0) return "?";
	if (words.length === 1) return (words[0] as string).slice(0, 2).toUpperCase();
	return `${(words[0] as string)[0]}${(words[1] as string)[0]}`.toUpperCase();
}

/** The one request made per shop: only its web address goes out. */
export function iconUrl(
	domain: string,
	source: LogoSource,
	env = process.env,
): string | null {
	const d = encodeURIComponent(domain);
	if (source === "google")
		return `https://www.google.com/s2/favicons?domain=${d}&sz=128`;
	if (source === "logodev")
		return `https://img.logo.dev/${d}?token=${encodeURIComponent(env.LOGO_DEV_TOKEN ?? "")}&size=128&format=png`;
	return null;
}

type Entry = { at: number; source: LogoSource; uri: string };
const cache = new Map<string, Entry>();
const KEEP_MS = 7 * 86_400_000;
// Icons are small; anything bigger is not an icon.
const MAX_BYTES = 200_000;

/** Fetch one shop's icon into the cache, at most once a week. */
export async function loadLogo(
	domain: string,
	opts: { fetcher?: typeof fetch; now?: number; source?: LogoSource } = {},
): Promise<string | null> {
	const { fetcher = fetch, now = Date.now(), source = logoSource() } = opts;
	if (!knownLogo(domain)) return null;
	const url = iconUrl(domain, source);
	if (!url) return null;
	const hit = cache.get(domain);
	if (hit && hit.source === source && now - hit.at < KEEP_MS) return hit.uri;
	try {
		const res = await fetcher(url, { signal: AbortSignal.timeout(4000) });
		const type = res.headers.get("content-type") ?? "";
		if (!res.ok || !type.startsWith("image/")) return hit?.uri ?? null;
		const body = Buffer.from(await res.arrayBuffer());
		if (body.length === 0 || body.length > MAX_BYTES) return hit?.uri ?? null;
		const uri = `data:${type.split(";")[0]};base64,${body.toString("base64")}`;
		cache.set(domain, { at: now, source, uri });
		return uri;
	} catch {
		return hit?.uri ?? null;
	}
}

/**
 * The icons for these shops, ready to draw, from the cache only: the feed
 * never waits on the icon service. A shop not cached yet is fetched in the
 * background and shows initials until the next load.
 */
export function logosFor(
	domains: Iterable<string | null>,
	source = logoSource(),
): Record<string, string> {
	const out: Record<string, string> = {};
	if (source === "off") return out;
	for (const d of domains) {
		if (!d || out[d] || !knownLogo(d)) continue;
		const hit = cache.get(d);
		if (hit && hit.source === source) out[d] = hit.uri;
		else void loadLogo(d, { source });
	}
	return out;
}

/**
 * Fetch every listed shop's icon, a few at a time: on start, then weekly.
 * The list is fixed, so what goes out says nothing about anyone's purchases.
 */
export async function prefetchLogos(
	opts: { fetcher?: typeof fetch; source?: LogoSource } = {},
): Promise<number> {
	const source = opts.source ?? logoSource();
	if (source === "off") return 0;
	const queue = [...DOMAINS];
	let loaded = 0;
	const worker = async () => {
		for (let d = queue.shift(); d; d = queue.shift())
			if (await loadLogo(d, { ...opts, source })) loaded++;
	};
	await Promise.all(Array.from({ length: 6 }, worker));
	return loaded;
}

export function startLogoPrefetch() {
	const run = () =>
		void prefetchLogos().then((n) => {
			if (logoSource() !== "off")
				console.log(`[logos] ${n}/${DOMAINS.length} shop icons ready`);
		});
	run();
	setInterval(run, 6 * 86_400_000).unref();
}

/** For tests: forget every cached icon. */
export const clearLogoCache = () => cache.clear();
