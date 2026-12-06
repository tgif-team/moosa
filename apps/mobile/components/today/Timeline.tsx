import type { TodayResponse } from "@moosa/shared";
import { useRouter } from "expo-router";
import { useRef } from "react";
import { Empty, ListRow, Tag, Unfold } from "@/components/ui";
import { contextChips, formatTime, subjectWords } from "@/lib/display";
import { moneyCopy } from "@/lib/money";
import { space } from "@/lib/theme";
import { type RowTrack, trackRows } from "@/lib/timeline-grow";
import { rowTag } from "@/lib/today-copy";

type Item = TodayResponse["timeline"][number];

// Which goal a purchase counted toward, by transaction id. A limit goal is
// named by its subject ("delivery"); a swap goal cannot say which side a
// purchase was on, so it is only marked as part of the swap.
function goalTags(checkIns: TodayResponse["goalCheckIns"]) {
	const tags = new Map<string, string>();
	for (const c of checkIns) {
		if (c.type === "save_toward") continue;
		const label = c.type === "limit" ? subjectWords(c.subject) : "swap";
		for (const id of c.transactionIds) if (!tags.has(id)) tags.set(id, label);
	}
	return tags;
}

function subtitle(item: Item, chips: number): string {
	// The row is one line that ends in an ellipsis, so the merchant survives
	// and the chips go first; they are capped to what usually fits.
	const facts = contextChips(item.context).slice(0, chips);
	// No time of day means the source only had a date: show none.
	if (item.context.timeOfDay !== null)
		facts.unshift(formatTime(item.occurredAt));
	return facts.join(", ");
}

// The day's purchases, newest first, so one that just arrived is on top.
// A row opens the purchase and the day behind it.
export function Timeline({
	timeline,
	checkIns,
	settled,
}: {
	timeline: TodayResponse["timeline"];
	checkIns: TodayResponse["goalCheckIns"];
	settled: boolean;
}) {
	const router = useRouter();
	const track = useRef<RowTrack | null>(null);
	track.current = trackRows(
		track.current,
		timeline.map((item) => item.id),
		settled,
	);
	if (timeline.length === 0) {
		return <Empty title="No purchases on this day." />;
	}
	const tags = goalTags(checkIns);
	return (
		<>
			{[...timeline].reverse().map((item) => {
				// #199, #235: a bank payment Moosa can't place yet opens its card.
				const unknown = item.source === "bank" && item.category === null;
				const tag = unknown
					? { label: moneyCopy.rowAsk, variant: "soft" as const }
					: rowTag(item, tags.get(item.id));
				const row = (
					<ListRow
						key={item.id}
						title={item.merchantName ?? item.merchantRaw}
						subtitle={subtitle(item, tag ? 1 : 2)}
						money={item.money}
						onPress={() =>
							unknown
								? router.push({
										pathname: "/teach",
										params: { transactionId: item.id },
									})
								: router.push({
										pathname: "/transaction/[id]",
										params: { id: item.id },
									})
						}
						trailing={
							tag ? <Tag label={tag.label} variant={tag.variant} /> : undefined
						}
					/>
				);
				return track.current?.grown.has(item.id) ? (
					<Unfold key={item.id} open gap={space.sm}>
						{row}
					</Unfold>
				) : (
					row
				);
			})}
		</>
	);
}
