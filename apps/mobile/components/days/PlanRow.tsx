import { useRouter } from "expo-router";
import { GroupRow } from "@/components/ui";
import { useTodayAndTomorrow } from "@/lib/days-data";
import { planRow, shiftDate } from "@/lib/days-plan";
import { localDate } from "@/lib/display";

/**
 * The plan's quiet row on Today (#268): today's plan before 17:00, then
 * "Plan tomorrow", or tomorrow's plan once it is set. Opens Your days on
 * that day.
 */
export function PlanRow() {
	const router = useRouter();
	const plans = useTodayAndTomorrow();
	const today = localDate(new Date());
	const row = planRow({
		hour: new Date().getHours(),
		today: plans.data?.today ?? null,
		tomorrow: plans.data?.tomorrow ?? null,
	});
	const date = row.tomorrow ? shiftDate(today, 1) : today;
	return (
		<GroupRow
			title={row.title}
			detail={row.detail}
			onPress={() =>
				router.navigate({ pathname: "/patterns", params: { date } })
			}
			chevron
		/>
	);
}
