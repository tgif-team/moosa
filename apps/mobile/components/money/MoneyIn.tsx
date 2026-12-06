import { incomeLabel } from "@moosa/shared";
import { useRouter } from "expo-router";
import { ListRow, Section, Tag } from "@/components/ui";
import { formatTime } from "@/lib/display";
import { moneyCopy, useMoneyIn } from "@/lib/money";

/**
 * The day's money in (#199). Shown only when there was some. Every row
 * opens its card (#235): to say what an unknown one was, or change it.
 */
export function MoneyIn({ date }: { date: string }) {
	const router = useRouter();
	const rows = useMoneyIn(date).data ?? [];
	if (rows.length === 0) return null;
	return (
		<Section title={moneyCopy.moneyIn}>
			{rows.map((r) => (
				<ListRow
					key={r.id}
					title={r.payer ?? "Someone"}
					subtitle={
						r.category
							? [incomeLabel(r.category), r.note].filter(Boolean).join(" · ")
							: formatTime(r.occurredAt)
					}
					money={r.money}
					trailing={
						r.category ? undefined : (
							<Tag label={moneyCopy.rowAsk} variant="soft" />
						)
					}
					onPress={() =>
						router.push({
							pathname: "/teach",
							params: { key: r.key, direction: "in" },
						})
					}
				/>
			))}
		</Section>
	);
}
