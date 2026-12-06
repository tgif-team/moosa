import { z } from "zod";
import { askOrNull, type SeamDeps } from "../llm-seam";

export type NamedShop = {
	name: string | null;
	kind: string | null;
	person: boolean;
};

export const NAMES_PER_CALL = 40;

const NAMES_TASK =
	"You get merchant strings from Hungarian bank statements. For each, give the clean name a customer would recognise (the brand, not the operating company or the city: 'Biotech USA Mammut' → 'Biotech USA', 'Anthropic Claude subscription' → 'Claude (Anthropic)'), a short plural meaning group a friend would use ('AI tools', 'Fast food', 'Protein and supplements', 'Taxis'), and person: true if the string is a private individual rather than a business.";

const namesSchema = z.object({
	items: z.array(
		z.object({
			key: z.string(),
			name: z.string(),
			kind: z.string(),
			person: z.boolean(),
		}),
	),
});

export async function askNames(
	items: { key: string; raw: string }[],
	deps: SeamDeps = {},
): Promise<Map<string, NamedShop>> {
	const out = new Map<string, NamedShop>();
	for (let i = 0; i < items.length; i += NAMES_PER_CALL) {
		const chunk = items.slice(i, i + NAMES_PER_CALL);
		const asked = new Set(chunk.map((c) => c.key));
		const answer = await askOrNull(
			{ task: NAMES_TASK, input: { items: chunk }, schema: namesSchema },
			deps,
		);
		for (const item of answer?.items ?? []) {
			if (!asked.has(item.key)) continue;
			const name = item.name.trim();
			const kind = item.kind.trim();
			out.set(item.key, {
				name:
					item.person || !name || name.length > 40 || /\d{5,}/.test(name)
						? null
						: name,
				kind: item.person || !kind || kind.length > 30 ? null : kind,
				person: item.person,
			});
		}
	}
	return out;
}
