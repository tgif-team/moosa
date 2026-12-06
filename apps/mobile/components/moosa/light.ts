export type Span = { text: string; bold: boolean };

export type LightBlock =
	| { kind: "para"; spans: Span[] }
	| { kind: "bullet"; spans: Span[] }
	| { kind: "number"; n: number; spans: Span[] };

function spansOf(line: string): Span[] {
	return line
		.split(/\*\*(.+?)\*\*/)
		.map((text, i) => ({ text, bold: i % 2 === 1 }))
		.filter((s) => s.text);
}

export function parseLight(text: string): LightBlock[] {
	const blocks: LightBlock[] = [];
	for (const line of text.split("\n")) {
		const bullet = /^[-*] (.*)$/.exec(line);
		const number = /^(\d+)\. (.*)$/.exec(line);
		if (bullet) blocks.push({ kind: "bullet", spans: spansOf(bullet[1]) });
		else if (number)
			blocks.push({
				kind: "number",
				n: Number(number[1]),
				spans: spansOf(number[2]),
			});
		else if (line.trim()) blocks.push({ kind: "para", spans: spansOf(line) });
	}
	return blocks;
}

export function plainLight(text: string): string {
	return parseLight(text)
		.map((b) => {
			const t = b.spans.map((s) => s.text).join("");
			return b.kind === "bullet"
				? `- ${t}`
				: b.kind === "number"
					? `${b.n}. ${t}`
					: t;
		})
		.join("\n");
}
