import type { Day } from "@moosa/shared";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { Card, Text } from "@/components/ui";
import {
	clock,
	hourMarks,
	merchantOf,
	placeEvents,
	placePurchases,
	timelineHeight,
	timeRange,
	yOf,
} from "@/lib/days";
import { formatMoney } from "@/lib/display";
import { alpha, colors, radius, space } from "@/lib/theme";

const GUTTER = 44;
const EVENTS_SHARE = 0.56;

// One day, read top to bottom (#239): what the calendar had booked on the
// left, what you bought on the right, at the same height when they happened
// at the same time. Deadlines and all-day things sit above as one line each;
// purchases the bank dated but did not time sit below.
export function DayTimeline({ day }: { day: Day }) {
	const router = useRouter();
	const range = timeRange(day);
	const events = placeEvents(day, range);
	const purchases = placePurchases(day, range);
	const height = timelineHeight(range, purchases);
	const marks = hourMarks(range);
	const allDay = day.events.filter((e) => e.kind === "all_day");
	const due = day.events.filter((e) => e.kind === "deadline");
	const undated = day.purchases.filter((p) => p.minutes === null);
	const workouts = day.workouts;
	const tapped = workouts.filter((w) => w.startMin === null);
	const empty =
		!day.events.length && !day.purchases.length && !day.workouts.length;
	const open = (id: string) =>
		router.push({ pathname: "/transaction/[id]", params: { id } });

	if (empty)
		return (
			<Card>
				<Text variant="body" tone="muted">
					Nothing in your calendar and no purchases on this day.
				</Text>
			</Card>
		);

	return (
		<Card style={styles.card}>
			{allDay.map((e) => (
				<Line key={e.id} label="All day" text={e.title} />
			))}
			{due.map((e) => (
				<Line
					key={e.id}
					label={
						e.startMin >= 23 * 60 + 59 ? "Due" : `Due ${clock(e.startMin)}`
					}
					text={e.title}
				/>
			))}
			{tapped.length ? (
				<Line label="Trained" text="You trained this day" />
			) : null}

			<View style={[styles.grid, { height }]}>
				{marks.map((m) => (
					<View
						key={m.min}
						style={[styles.mark, { top: yOf(m.min, range.startMin) }]}
						pointerEvents="none"
					>
						<Text variant="label" tone="faint" style={styles.hour}>
							{m.label}
						</Text>
						<View style={styles.rule} />
					</View>
				))}

				<View style={[styles.events, { width: `${EVENTS_SHARE * 100}%` }]}>
					{events.map((p) => (
						<View
							key={p.event.id}
							accessible
							accessibilityLabel={`${p.event.title}, ${clock(p.event.startMin)} to ${clock(p.event.endMin)}${p.event.due ? ", a deadline" : ""}${p.event.yours ? ", added by you" : ""}`}
							style={[
								styles.event,
								p.event.yours && styles.yours,
								{
									top: p.top,
									height: p.height - 2,
									left: `${(p.lane / p.lanes) * 100}%`,
									width: `${100 / p.lanes}%`,
								},
							]}
						>
							<Text variant="tag" numberOfLines={p.height > 44 ? 2 : 1}>
								{p.event.title}
							</Text>
							{p.height > 44 ? (
								<Text variant="label" tone="muted" numberOfLines={1}>
									{clock(p.event.startMin)}–{clock(p.event.endMin)}
								</Text>
							) : null}
						</View>
					))}
					{workouts
						.filter((w) => w.startMin !== null && w.endMin !== null)
						.map((w) => {
							const top = yOf(w.startMin as number, range.startMin);
							const h = Math.max(
								30,
								yOf(w.endMin as number, range.startMin) - top,
							);
							return (
								<View
									key={`w${w.startMin}`}
									accessible
									accessibilityLabel={`Workout, ${clock(w.startMin as number)} to ${clock(w.endMin as number)}`}
									style={[styles.event, styles.workout, { top, height: h - 2 }]}
								>
									<Text variant="tag">Workout</Text>
								</View>
							);
						})}
				</View>

				<View style={styles.purchases}>
					{purchases.map((p) => (
						<View key={p.purchase.transaction.id}>
							{p.dot ? (
								<View style={[styles.dot, { top: p.dotTop - 4 }]} />
							) : null}
							<Pressable
								accessibilityRole="button"
								accessibilityLabel={`${merchantOf(p.purchase)}, ${formatMoney(p.purchase.transaction.money)} at ${clock(p.purchase.minutes as number)}`}
								onPress={() => open(p.purchase.transaction.id)}
								style={({ pressed }) => [
									styles.purchase,
									{ top: p.labelTop },
									pressed && styles.pressed,
								]}
							>
								<Text variant="tag" numberOfLines={1}>
									{merchantOf(p.purchase)}
								</Text>
								<Text variant="label" tone="muted" numberOfLines={1}>
									{formatMoney(p.purchase.transaction.money)},{" "}
									{clock(p.purchase.minutes as number)}
								</Text>
							</Pressable>
						</View>
					))}
				</View>
			</View>

			{undated.length ? (
				<View style={styles.undated}>
					<Text variant="label" tone="muted">
						Sometime this day. Your bank gives the date, not the time.
					</Text>
					{undated.map((p) => (
						<Pressable
							key={p.transaction.id}
							accessibilityRole="button"
							onPress={() => open(p.transaction.id)}
							style={({ pressed }) => [
								styles.undatedRow,
								pressed && styles.pressed,
							]}
						>
							<View style={styles.undatedDot} />
							<Text variant="body" numberOfLines={1} style={styles.undatedName}>
								{merchantOf(p)}
							</Text>
							<Text variant="amount">{formatMoney(p.transaction.money)}</Text>
						</Pressable>
					))}
				</View>
			) : null}
		</Card>
	);
}

function Line({ label, text }: { label: string; text: string }) {
	return (
		<View style={styles.line}>
			<Text variant="label" style={styles.lineLabel}>
				{label}
			</Text>
			<Text variant="body" numberOfLines={1} style={styles.lineText}>
				{text}
			</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.sm },
	line: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
	lineLabel: { width: GUTTER + 20 },
	lineText: { flex: 1 },
	grid: { marginTop: space.lg, marginBottom: space.xs, marginLeft: GUTTER },
	mark: {
		position: "absolute",
		left: -GUTTER,
		right: 0,
		flexDirection: "row",
		alignItems: "center",
		marginTop: -7,
	},
	hour: { width: GUTTER, fontVariant: ["tabular-nums"] },
	rule: {
		flex: 1,
		height: StyleSheet.hairlineWidth,
		backgroundColor: colors.line,
	},
	events: { position: "absolute", left: 0, top: 0, bottom: 0 },
	event: {
		position: "absolute",
		left: 0,
		borderRadius: radius.sm,
		borderRightWidth: 2,
		borderRightColor: colors.surface,
		backgroundColor: alpha(colors.violet, 0.12),
		borderLeftWidth: 3,
		borderLeftColor: colors.violet,
		paddingHorizontal: space.sm,
		paddingVertical: 4,
		overflow: "hidden",
	},
	/** Added in Moosa (#268): the same block, drawn in indigo so it reads as yours. */
	yours: {
		backgroundColor: alpha(colors.lilac, 0.4),
		borderLeftColor: colors.indigo,
	},
	workout: {
		width: "100%",
		backgroundColor: alpha(colors.ice, 0.55),
		borderLeftColor: colors.indigo,
	},
	purchases: {
		position: "absolute",
		left: `${EVENTS_SHARE * 100}%`,
		right: 0,
		top: 0,
		bottom: 0,
	},
	dot: {
		position: "absolute",
		left: 6,
		width: 8,
		height: 8,
		borderRadius: 4,
		backgroundColor: colors.text,
	},
	purchase: {
		position: "absolute",
		left: 20,
		right: 0,
		height: 34,
		justifyContent: "center",
	},
	pressed: { opacity: 0.6 },
	undated: {
		marginTop: space.sm,
		paddingTop: space.md,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: colors.line,
		gap: space.sm,
	},
	undatedRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
	undatedDot: {
		width: 8,
		height: 8,
		borderRadius: 4,
		borderWidth: 1.5,
		borderColor: colors.text,
	},
	undatedName: { flex: 1 },
});
