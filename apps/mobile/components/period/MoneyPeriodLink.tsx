import { useRouter } from "expo-router";
import { ListRow } from "@/components/ui";
import { moneyParams, type Period, periodOf } from "@/lib/period-dates";

/**
 * The way into the Money tab at a given period (#238). Today, a tab or anything else drops
 * this in; `period` (or `date`, which opens that day) says where it lands.
 * With neither it opens this week.
 */
export function MoneyPeriodLink({
	period,
	date,
	title = "See more days",
	subtitle = "Any day, week or month, and why it went that way",
}: {
	period?: Period;
	date?: string;
	title?: string;
	subtitle?: string;
}) {
	const router = useRouter();
	const target = period ?? (date ? periodOf("day", date) : null);
	return (
		<ListRow
			title={title}
			subtitle={subtitle}
			onPress={() =>
				router.navigate({
					pathname: "/money",
					params: target ? moneyParams(target) : {},
				})
			}
		/>
	);
}
