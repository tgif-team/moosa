import type { ReviewRangeItem } from "@moosa/shared";
import { Pressable, StyleSheet, View } from "react-native";
import { BigNumber, Card, ScoreColumn, Stat, Tag, Text } from "@/components/ui";
import { localDate, tierTone } from "@/lib/display";
import { base, colors, radius, space } from "@/lib/theme";
import {
	columnFill,
	columnLabel,
	lastSevenDays,
	WEEK_AVERAGE_UNIT,
	WEEK_LEARNING_LINE,
	type WeekCard,
	weekCard,
	weekdayLetter,
} from "@/lib/week";

const COLUMN_HEIGHT = 96;
const COLUMN_WIDTH = 18;

export type WeekColumnsProps = {
	/** Ascending, ending today; the last seven are the columns. Undefined while loading. */
	days: ReviewRangeItem[] | undefined;
	/** The date on screen, "YYYY-MM-DD". */
	selected: string;
	onSelect: (date: string) => void;
	/** Opens the weekly check-in; without it the link row is left out. */
	onOpenWeek?: () => void;
};

// "Your week" on Today: the week's average and its change against the usual,
// the last seven days as the card's big columns (a tap picks the day the
// screen shows), then a quiet box with three facts and the check-in link.
export function WeekColumns({
	days,
	selected,
	onSelect,
	onOpenWeek,
}: WeekColumnsProps) {
	const card = days ? weekCard(days) : null;
	return (
		<Card style={styles.card}>
			<View style={base.row}>
				<Text variant="amount" accessibilityRole="header">
					Your week
				</Text>
				{card?.usual != null ? (
					<Text variant="label" tone="muted">
						{`usual ${card.usual}`}
					</Text>
				) : null}
			</View>
			{card === null ? (
				<BigNumber size="figure" value="" loading />
			) : card.average !== null ? (
				<View style={styles.number}>
					{/* The number keeps its width; the chip takes what is left. */}
					<View style={styles.figure}>
						<BigNumber
							size="figure"
							value={String(card.average)}
							unit={WEEK_AVERAGE_UNIT}
						/>
					</View>
					{/* Tag aligns itself to the start, so the row aligns this wrapper
					    instead: its baseline is the Tag's text, on the figure's. */}
					{card.chip ? (
						<View style={styles.chip}>
							<Tag variant="soft" label={card.chip} />
						</View>
					) : null}
				</View>
			) : null}
			{days === undefined ? (
				<Loading />
			) : (
				<View style={styles.row}>
					{days.slice(-7).map((day) => (
						<Day
							key={day.date}
							day={day}
							selected={day.date === selected}
							onSelect={onSelect}
						/>
					))}
				</View>
			)}
			<Inset card={card} onOpenWeek={onOpenWeek} />
		</Card>
	);
}

function Day({
	day,
	selected,
	onSelect,
}: {
	day: ReviewRangeItem;
	selected: boolean;
	onSelect: (date: string) => void;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={columnLabel(day)}
			accessibilityState={{ selected }}
			onPress={() => onSelect(day.date)}
			style={({ pressed }) => [styles.day, pressed && styles.pressed]}
		>
			{/* The selected day at full strength, the other six at half. */}
			<View style={selected ? null : styles.dim}>
				<ScoreColumn
					value={columnFill(day.score)}
					tone={day.tier ? tierTone(day.tier.key) : undefined}
					height={COLUMN_HEIGHT}
					width={COLUMN_WIDTH}
				/>
			</View>
			<Text variant="label" tone={selected ? "default" : "muted"}>
				{weekdayLetter(day.date)}
			</Text>
		</Pressable>
	);
}

// Empty tracks with their letters while the week loads.
function Loading() {
	return (
		<View accessible accessibilityLabel="Your week, loading" style={styles.row}>
			{lastSevenDays(localDate(new Date())).map((date) => (
				<View key={date} style={styles.day}>
					<ScoreColumn value={0} height={COLUMN_HEIGHT} width={COLUMN_WIDTH} />
					<Text variant="label" tone="muted">
						{weekdayLetter(date)}
					</Text>
				</View>
			))}
		</View>
	);
}

// Three facts (or the learning line) over a hairline and the check-in link.
// While loading there are no facts yet, only the link.
function Inset({
	card,
	onOpenWeek,
}: {
	card: WeekCard | null;
	onOpenWeek?: () => void;
}) {
	const facts =
		card === null ? null : card.average === null ? (
			<Text variant="body" tone="muted">
				{WEEK_LEARNING_LINE}
			</Text>
		) : (
			<View style={styles.stats}>
				<Stat label="Rhythm" value={card.tier?.label ?? ""} />
				{card.best ? (
					<Stat
						label="Best day"
						value={card.best.day}
						unit={String(card.best.score)}
					/>
				) : null}
				<Stat
					label="In rhythm"
					value={String(card.inRhythm.count)}
					unit={`of ${card.inRhythm.of} ${card.inRhythm.of === 1 ? "day" : "days"}`}
				/>
			</View>
		);
	if (facts === null && !onOpenWeek) return null;
	return (
		<Card variant="alt" style={styles.inset}>
			{facts}
			{facts && onOpenWeek ? <View style={styles.hairline} /> : null}
			{onOpenWeek ? (
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Open your weekly check-in"
					onPress={onOpenWeek}
					style={({ pressed }) => [
						base.row,
						styles.link,
						pressed && styles.pressed,
					]}
				>
					<Text variant="body" tone="muted" style={styles.linkText}>
						See how your goals went.
					</Text>
					<Text variant="amount">Open check-in</Text>
				</Pressable>
			) : null}
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.lg },
	number: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
	figure: { flexShrink: 0 },
	chip: { flexShrink: 1 },
	row: { flexDirection: "row" },
	// The whole cell is the tap target, at least 44pt.
	day: {
		flex: 1,
		alignItems: "center",
		gap: space.xs,
		minHeight: 44,
		paddingVertical: space.xs,
	},
	dim: { opacity: 0.5 },
	pressed: { opacity: 0.6 },
	inset: { gap: space.md, borderRadius: radius.sm },
	stats: { flexDirection: "row", gap: space.md },
	hairline: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
	link: { minHeight: 44, gap: space.md },
	linkText: { flex: 1 },
});
