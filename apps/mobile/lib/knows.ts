import type { KnowsLine, KnowsResponse } from "@moosa/shared";

export const knowsKey = ["knows"] as const;

const SECTIONS: { title: string; kinds: KnowsLine["kind"][] }[] = [
	{ title: "What you said you'd try", kinds: ["commitment"] },
	{ title: "You confirmed", kinds: ["habit"] },
	{ title: "Your answers", kinds: ["pattern", "answers"] },
	{ title: "People and money in", kinds: ["people"] },
	{ title: "At checkout", kinds: ["pauses"] },
	{ title: "Your usual", kinds: ["usual"] },
];

/** The row under a line that opens the screen the line is about. */
export const KNOWS_LINKS = {
	pauses: { title: "Your pauses", href: "/pauses" },
	patterns: { title: "Open Patterns", href: "/patterns" },
} as const satisfies Record<
	NonNullable<KnowsLine["link"]>,
	{ title: string; href: string }
>;

export function knowsSections(res: KnowsResponse) {
	return SECTIONS.map(({ title, kinds }) => ({
		title,
		lines: res.lines.filter((l) => kinds.includes(l.kind)),
	})).filter((s) => s.lines.length > 0);
}

export function knowsDetail(res: KnowsResponse | undefined) {
	if (!res) return undefined;
	const n = res.lines.length;
	const m = res.asking.length;
	if (n === 0 && m === 0) return "Nothing yet";
	const known = n > 0 ? `${n} ${n === 1 ? "thing" : "things"}` : "";
	const fresh = m > 0 ? `${m} new` : "";
	return [known, fresh].filter(Boolean).join(", ");
}
