import { StyleSheet, View } from "react-native";
import { Text } from "@/components/ui";
import { localDate } from "@/lib/display";
import { space } from "@/lib/theme";
import { useTrips } from "@/lib/trips";
import { daysTrips, todayTrip, tripCopy } from "@/lib/trips-copy";
import { TripCard } from "./TripCard";

function Label({ text }: { text: string }) {
	return (
		<Text variant="caption" tone="muted" accessibilityRole="header">
			{text}
		</Text>
	);
}

/**
 * Your days (#269): trips coming up or on now (two at most), then the last
 * one that ended in the past two weeks, so its forecast against actual is a
 * tap away. Nothing at all without trips.
 */
export function DaysTrips() {
	const today = localDate(new Date());
	const trips = useTrips().data ?? [];
	const { coming, last } = daysTrips(trips, today);
	if (coming.length === 0 && !last) return null;
	return (
		<View style={styles.wrap}>
			{coming.length > 0 ? (
				<View style={styles.group}>
					<Label text={tripCopy.comingUp} />
					{coming.map((t) => (
						<TripCard key={t.id} trip={t} today={today} />
					))}
				</View>
			) : null}
			{last ? (
				<View style={styles.group}>
					<Label text={tripCopy.lastTrip} />
					<TripCard trip={last} today={today} />
				</View>
			) : null}
		</View>
	);
}

/** Today (#269): the trip that is on now, or a week away at most. */
export function TodayTrip() {
	const today = localDate(new Date());
	const trip = todayTrip(useTrips().data ?? []);
	if (!trip) return null;
	return <TripCard trip={trip} today={today} />;
}

const styles = StyleSheet.create({
	wrap: { gap: space.lg, marginBottom: space.sm },
	group: { gap: space.sm },
});
