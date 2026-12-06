import { merchantKey } from "../import/normalise";
import { brandOf } from "./brands";

type Named = { merchantName: string | null; merchantRaw: string };

export const keyOf = (row: Named) => merchantKey(row).slice(0, 80) || "unknown";

const BUSINESS =
	/\b(kft|zrt|nyrt|bt|kkt|ltd|gmbh|inc|llc|plc|sa|ag|bv|ou|ab|as|srl|sro|limited|payments|services|shop|store|market|bolt|aruhaz|etterem|bisztro|cafe|kave|kavezo|bar|pub|pizza|burger|bakery|pekseg|hotel|szalon|studio|sport|center|centrum|patika|gyogyszertar|benzinkut|egyetem|university|alapitvany|egyesulet|bank|posta|mav|bkk|volan)\b/;

const LEGAL =
	/\b(kft|zrt|nyrt|bt|kkt|ltd|gmbh|inc|llc|plc|sa|ag|bv|ou|ab|as|srl|sro|limited)\b/;

const fold = (s: string) =>
	s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function looksLikePerson(name: string): boolean {
	const words = name.trim().split(/\s+/);
	if (words.length < 2 || words.length > 3) return false;
	if (!words.every((w) => /^[\p{L}][\p{L}'-]*$/u.test(w))) return false;
	return !BUSINESS.test(fold(name));
}

export function isBusiness(row: Named, answered = false): boolean {
	const brand = brandOf(row.merchantRaw, row.merchantName);
	const raw = fold(row.merchantRaw);
	if (brand) {
		const word = new RegExp(
			`\\b${fold(brand.merchantName).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`,
		);
		if (word.test(raw)) return true;
	}
	return (answered ? LEGAL : BUSINESS).test(
		fold(row.merchantName ?? row.merchantRaw),
	);
}
