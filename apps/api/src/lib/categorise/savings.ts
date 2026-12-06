import { fold, merchantKey } from "../import/normalise";
import { cleanMerchant } from "./brands";

export const SAVING =
	/\b(vault|pocket|savings?|megtakaritas\w*|revolut trading|trading ?212|lightyear|interactive brokers|ibkr|xtb|etoro|degiro)\b/;

const NOISE =
	/\b(to|from|into|withdrawal|top[ -]?up|transfer|pocket|vault|savings?|megtakaritas\w*|revolut|huf|eur|usd|gbp)\b|\d+/g;

export const isSaving = (folded: string) => SAVING.test(folded);

export function savingDestination(text: string): { key: string; name: string } {
	const brand = cleanMerchant(text);
	if (brand.category === "saved" && brand.merchantName) {
		const name = brand.merchantName;
		return {
			key: merchantKey({ merchantName: name, merchantRaw: name }).slice(0, 80),
			name,
		};
	}
	const words = fold(text).replace(NOISE, " ").split(/\s+/).filter(Boolean);
	const name = words.length
		? words
				.slice(0, 3)
				.map((w) => w.replace(/^./, (c) => c.toUpperCase()))
				.join(" ")
		: "Savings vault";
	return {
		key: merchantKey({ merchantName: name, merchantRaw: name }).slice(0, 80),
		name,
	};
}
