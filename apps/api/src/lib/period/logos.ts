// Shop logos for the Money feed (#267, D4). A shop Moosa knows gets its
// website here; our server fetches that site's icon from a public icon
// service once and keeps it, so the phone never calls anyone else and only a
// shop's web address ever leaves us: never a person, an amount or a date.
// Anyone else gets initials.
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

const DOMAINS = new Set(SHOPS.map(([, d]) => d));

/** The shop's website when Moosa knows it; null for anyone else. */
export function logoOf(name: string): string | null {
	const text = fold(name);
	for (const [re, domain] of SHOPS) if (re.test(text)) return domain;
	return null;
}

/** Only these may be fetched: the endpoint is no open proxy. */
export const knownLogo = (domain: string) => DOMAINS.has(domain);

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

const ICON_URL = (domain: string) =>
	`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;

const cache = new Map<
	string,
	{ at: number; body: ArrayBuffer; type: string }
>();
const KEEP_MS = 7 * 86_400_000;

/** The shop's icon as a PNG, fetched once a week at most. Null when unavailable. */
export async function logoImage(
	domain: string,
	fetcher: typeof fetch = fetch,
	now = Date.now(),
): Promise<{ body: ArrayBuffer; type: string } | null> {
	if (!knownLogo(domain)) return null;
	const hit = cache.get(domain);
	if (hit && now - hit.at < KEEP_MS) return hit;
	try {
		const res = await fetcher(ICON_URL(domain), {
			signal: AbortSignal.timeout(4000),
		});
		if (!res.ok) return hit ?? null;
		const body = await res.arrayBuffer();
		const type = res.headers.get("content-type") ?? "image/png";
		if (!type.startsWith("image/")) return hit ?? null;
		const entry = { at: now, body, type };
		cache.set(domain, entry);
		return entry;
	} catch {
		return hit ?? null;
	}
}
