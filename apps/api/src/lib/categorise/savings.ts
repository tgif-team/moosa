import { fold, merchantKey } from "../import/normalise";

export const SAVING =
	/\b(vault|pocket|savings?|megtakaritas\w*|revolut trading|trading ?212|lightyear|interactive brokers|ibkr|xtb|etoro|degiro)\b/;

const NOISE =
	/\b(to|from|into|withdrawal|top up|topup|transfer|pocket|vault|savings?|megtakaritas\w*|huf|eur|usd|gbp)\b|\d+/g;

export const isSaving = (folded: string) => SAVING.test(folded);

export function savingDestination(text: string): { key: string; name: string } {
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
