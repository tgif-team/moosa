import type { TripSummary } from "@moosa/shared";
import { Alert, StyleSheet, View } from "react-native";
import { Button, Card, ScoreBar, Tag, Text } from "@/components/ui";
import { wholeUnits } from "@/lib/days-plan";
import { splitMoney } from "@/lib/display";
import { settled, tap } from "@/lib/haptics";
import { space, type } from "@/lib/theme";
import { tripError, usePutAside } from "@/lib/trips";
import {
	bucketPace,
	paceLine,
	share,
	tripCopy,
	tripMoney,
} from "@/lib/trips-copy";

/**
 * A trip's bucket (#269), as Revolut's vaults feel: what is put aside of the
 * target, the pace a day still asks, and one way to add to it. Moosa only
 * keeps count; the money stays where it is. Made for the trip screen and the
 * Goals tab alike.
 */
export function BucketCard({ trip }: { trip: TripSummary }) {
	const aside = usePutAside(trip.id);
	const b = trip.bucket;
	if (!b) return null;
	const have = splitMoney({
		amount: String(b.putAside),
		currency: trip.currency,
	});
	const full = b.putAside >= b.target;
	const pace = bucketPace(b);
	const status = pace.charAt(0).toUpperCase() + pace.slice(1);

	function add() {
		tap();
		Alert.prompt(
			tripCopy.putAsideTitle,
			tripCopy.putAsideBody,
			(text) => {
				const n = wholeUnits(text ?? "");
				if (n !== null && n > 0)
					aside.mutate(n, { onSuccess: () => settled() });
			},
			"plain-text",
			"",
			"number-pad",
		);
	}

	return (
		<Card style={styles.card}>
			<View style={styles.head}>
				<View style={styles.flex}>
					<Text variant="label">{`Bucket for ${trip.title}`}</Text>
					<Text variant="figure" numberOfLines={1} adjustsFontSizeToFit>
						{have.value}
						<Text variant="stat" tone="faint" style={styles.unit}>
							{` of ${tripMoney(b.target, trip.currency)}`}
						</Text>
					</Text>
				</View>
				<Tag
					label={status}
					variant={(b.onTrack && b.putAside > 0) || full ? "solid" : "soft"}
				/>
			</View>
			<ScoreBar
				value={Math.max(0.02, share(b.putAside, b.target))}
				animated
				accessibilityLabel={`${tripMoney(b.putAside, trip.currency)} of ${tripMoney(b.target, trip.currency)} put aside`}
			/>
			<Text variant="label" tone="muted">
				{paceLine(b, trip.from, trip.currency)}
			</Text>
			{aside.isError ? (
				<Text variant="label" tone="danger">
					{tripError(aside.error)}
				</Text>
			) : null}
			{trip.phase === "ahead" ? (
				<Button
					label={tripCopy.putAside}
					variant="secondary"
					loading={aside.isPending}
					onPress={add}
				/>
			) : null}
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.md },
	head: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
	flex: { flex: 1, gap: 2 },
	unit: { fontWeight: type.amount.fontWeight },
});
