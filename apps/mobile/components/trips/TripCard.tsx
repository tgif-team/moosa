import type { TripSummary } from "@moosa/shared";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { Icon, OnDark, PressScale, ScoreBar, Text } from "@/components/ui";
import { glow, SPARK } from "@/components/ui/glass";
import { splitMoney } from "@/lib/display";
import { tap } from "@/lib/haptics";
import { colors, radius, space, type } from "@/lib/theme";
import {
	bucketLine,
	costLabel,
	KIND_ICON,
	share,
	spentLine,
	tripMoney,
	tripSpan,
	tripWhen,
} from "@/lib/trips-copy";

// A trip as a pass (#269): a small piece of the Today hero, like Wallet's
// boarding pass. Ink to night with indigo glowing in from the bottom right
// and a hint of peach top right, as Goals' Moosa card (white above 8:1,
// muted above 6.2:1). Its badge carries the spark, in ink.

const NIGHT_SKY = [
	glow(colors.peach, 0.14, "ellipse 40% 70% at 100% 0%"),
	glow(colors.violet, 0.35, "ellipse 60% 90% at 0% 0%"),
	glow(colors.indigo, 0.85, "ellipse 90% 140% at 100% 100%"),
	`linear-gradient(160deg, ${colors.ink} 0%, ${colors.night} 100%)`,
].join(", ");

const BADGE = 40;

export function TripCard({
	trip,
	today,
	onPress,
}: {
	trip: TripSummary;
	today: string;
	/** Defaults to opening the trip. */
	onPress?: () => void;
}) {
	const router = useRouter();
	const when = tripWhen(trip, today);
	const ahead = trip.phase === "ahead";
	const figure = splitMoney({
		amount: String(ahead ? trip.forecast : trip.spent),
		currency: trip.currency,
	});
	const bar = ahead
		? trip.bucket
			? {
					value: share(trip.bucket.putAside, trip.bucket.target),
					line: bucketLine(trip.bucket, trip.currency),
				}
			: null
		: {
				value: share(trip.spent, trip.forecast),
				line: spentLine(trip.spent, trip.forecast, trip.currency),
			};
	const open = () => {
		tap();
		if (onPress) onPress();
		else router.push({ pathname: "/trip/[id]", params: { id: trip.id } });
	};
	return (
		<PressScale
			accessibilityRole="button"
			accessibilityLabel={`${trip.title}, ${tripSpan(trip)}, ${when}, ${ahead ? `about ${tripMoney(trip.forecast, trip.currency)}` : `${costLabel(trip.phase)} ${tripMoney(trip.spent, trip.currency)}. ${bar?.line}`}`}
			accessibilityHint="Opens the trip"
			onPress={open}
			style={styles.card}
		>
			<OnDark.Provider value>
				<View style={styles.top}>
					<View style={styles.badge}>
						<Icon name={KIND_ICON[trip.kind]} size={19} color={colors.text} />
					</View>
					<View style={styles.flex}>
						<Text variant="title" tone="onDark" numberOfLines={1}>
							{trip.title}
						</Text>
						<Text variant="label" tone="onDarkMuted" numberOfLines={1}>
							{tripSpan(trip)}
						</Text>
					</View>
					<View style={styles.when}>
						<Text variant="tag" tone="onDark">
							{when}
						</Text>
					</View>
				</View>

				{/* The perforation of a pass: a dashed line across. */}
				<View style={styles.tear} />

				<View style={styles.bottom}>
					<Text variant="label" tone="onDarkMuted">
						{costLabel(trip.phase)}
					</Text>
					<Text
						variant="figure"
						tone="onDark"
						numberOfLines={1}
						adjustsFontSizeToFit
					>
						{ahead ? "≈ " : ""}
						{figure.value}
						<Text style={styles.unit}>{` ${figure.unit}`}</Text>
					</Text>
				</View>

				{bar ? (
					<View style={styles.progress}>
						<ScoreBar value={Math.max(0.02, bar.value)} onDark />
						<Text variant="label" tone="onDarkMuted" numberOfLines={1}>
							{bar.line}
						</Text>
					</View>
				) : null}
			</OnDark.Provider>
		</PressScale>
	);
}

const styles = StyleSheet.create({
	card: {
		backgroundColor: colors.ink,
		backgroundImage: NIGHT_SKY,
		overflow: "hidden",
		borderRadius: radius.md,
		padding: space.lg,
		gap: space.md,
	},
	top: { flexDirection: "row", alignItems: "center", gap: space.md },
	badge: {
		width: BADGE,
		height: BADGE,
		borderRadius: BADGE / 2,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.lilac,
		backgroundImage: SPARK,
	},
	flex: { flex: 1, gap: 2 },
	when: {
		borderRadius: radius.pill,
		backgroundColor: colors.onDarkTrack,
		paddingHorizontal: space.sm,
		paddingVertical: space.xs,
	},
	tear: {
		borderTopWidth: 1,
		borderStyle: "dashed",
		borderColor: colors.onDarkLine,
		marginHorizontal: -space.lg,
	},
	bottom: { gap: 2 },
	unit: {
		fontSize: type.stat.fontSize,
		fontWeight: "500",
		color: colors.onDarkFaint,
	},
	progress: { gap: space.sm },
});
