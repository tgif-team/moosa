import { incomeLabel } from "@moosa/shared";
import { ListRow, Section } from "@/components/ui";
import { moneyCopy, useMoneyIn } from "@/lib/money";

/** The day's money in (#199). Shown only when there was some. */
export function MoneyIn({ date }: { date: string }) {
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
							: moneyCopy.unsure
					}
					money={r.money}
				/>
			))}
		</Section>
	);
}
