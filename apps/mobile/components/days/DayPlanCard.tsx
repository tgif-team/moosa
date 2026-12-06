import type { DayPlan, PlanItem } from "@moosa/shared";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import {
	BigNumber,
	Button,
	Card,
	Icon,
	ScoreBar,
	Tag,
	Text,
} from "@/components/ui";
import {
	useAnswerSuggestion,
	useRemovePlanItem,
	useSetPlan,
	useSetPlanItem,
} from "@/lib/days-data";
import {
	dayInSentence,
	itemClock,
	itemOutcome,
	itemTime,
	outcomeWords,
	planOutcome,
	restActual,
	roomLine,
	roomShare,
	unitsShown,
	wholeUnits,
} from "@/lib/days-plan";
import { formatMoney, splitMoney } from "@/lib/display";
import { settled, tap } from "@/lib/haptics";
import { colors, radius, space } from "@/lib/theme";

const TIME_COL = 58;

export type DayPlanCardProps = {
	plan: DayPlan;
	today: string;
	/** Goal id → its words, for the tags on items. */
	goalWords: Map<string, string>;
};

/**
 * One day's plan (#268). Ahead and today: what is on it, what each thing
 * usually costs you, the day's total against what is safe to spend, and
 * the one change Moosa suggests. A past day you planned: each thing's plan
 * against what really happened. Tap an item to change its figure or take
 * it off the plan.
 */
export function DayPlanCard({ plan, today, goalWords }: DayPlanCardProps) {
	const setItem = useSetPlanItem(plan.date);
	const remove = useRemovePlanItem(plan.date);
	const setPlan = useSetPlan(plan.date);
	const past = plan.when === "past";
	const total = splitMoney(past && plan.spent ? plan.spent : plan.expected);
	const share = roomShare(plan);
	const outcome = past ? planOutcome(plan) : null;
	const rest = past ? restActual(plan) : null;

	function edit(item: PlanItem) {
		if (past) return;
		tap();
		Alert.alert(item.title, item.estimate.line, [
			{
				text: "Change the amount",
				onPress: () =>
					Alert.prompt(
						"What will it cost?",
						"Your figure counts in the plan.",
						(text) => {
							const n = wholeUnits(text ?? "");
							if (n !== null) setItem.mutate({ id: item.id, expected: n });
						},
						"plain-text",
						unitsShown(Number(item.expected.amount)),
						"number-pad",
					),
			},
			...(item.yours && item.estimate.usual
				? [
						{
							text: `Use Moosa's ${formatMoney(item.estimate.usual)}`,
							onPress: () => setItem.mutate({ id: item.id, expected: null }),
						},
					]
				: []),
			{
				text: "Take it off the plan",
				style: "destructive" as const,
				onPress: () => remove.mutate(item.id),
			},
			{ text: "Cancel", style: "cancel" as const },
		]);
	}

	return (
		<Card style={styles.card}>
			<View style={styles.head}>
				<View style={styles.headWords}>
					<Text variant="label">
						{past
							? plan.set
								? "Spent, against your plan"
								: "Spent"
							: plan.when === "today"
								? "Today's plan expects"
								: `${capital(dayInSentence(plan.date, today))} could cost about`}
					</Text>
					<BigNumber value={total.value} unit={total.unit} size="figure" />
				</View>
				{past ? (
					outcome ? (
						<Tag label={outcome} variant="soft" />
					) : null
				) : plan.set ? (
					<Tag label="Plan set" />
				) : (
					<Tag label="Not set yet" variant="soft" />
				)}
			</View>

			{!past && share ? (
				<View style={styles.room}>
					<ScoreBar value={Math.max(0.02, share.share)} />
					<Text variant="label" tone="muted">
						{roomLine(plan)}
					</Text>
				</View>
			) : !past ? (
				<Text variant="label" tone="muted">
					{roomLine(plan)}
				</Text>
			) : null}

			<View style={styles.items}>
				{plan.items.map((item) => (
					<Pressable
						key={item.id}
						accessibilityRole={past ? undefined : "button"}
						accessibilityLabel={`${item.title}, ${itemTime(item)}, ${formatMoney(item.expected)}${item.actual ? `, really ${formatMoney(item.actual)}` : ""}`}
						accessibilityHint={
							past ? undefined : "Change the amount or take it off"
						}
						disabled={past}
						onPress={() => edit(item)}
						style={({ pressed }) => [styles.item, pressed && styles.pressed]}
					>
						<View style={styles.time}>
							<Text variant="label" style={styles.clock}>
								{itemClock(item).start}
							</Text>
							{itemClock(item).length ? (
								<Text variant="label" tone="faint">
									{itemClock(item).length}
								</Text>
							) : null}
						</View>
						<View style={styles.itemWords}>
							<Text variant="body" numberOfLines={2}>
								{item.title}
							</Text>
							<Text variant="label" tone="muted" numberOfLines={3}>
								{past
									? (itemOutcome(item) ?? item.estimate.line)
									: item.estimate.line}
							</Text>
							{item.goalIds.length ? (
								<View style={styles.tags}>
									{item.goalIds.map((id) => (
										<Tag
											key={id}
											label={goalWords.get(id) ?? "A goal"}
											variant="soft"
										/>
									))}
								</View>
							) : null}
							{item.source === "you" ? (
								<Text variant="label" tone="faint">
									Added by you
								</Text>
							) : null}
						</View>
						<View style={styles.amounts}>
							<Text variant="amount">
								{formatMoney(past && item.actual ? item.actual : item.expected)}
							</Text>
							{past && item.actual ? (
								<Text variant="label" tone="faint">
									plan {formatMoney(item.expected)}
								</Text>
							) : item.yours ? (
								<Text variant="label" tone="faint">
									your figure
								</Text>
							) : null}
						</View>
					</Pressable>
				))}
				<View style={styles.item}>
					<View style={styles.time}>
						<Text variant="label" style={styles.clock}>
							The rest
						</Text>
					</View>
					<View style={styles.itemWords}>
						<Text variant="body">Everyday spending</Text>
						<Text variant="label" tone="muted">
							{past && rest
								? outcomeWords(plan.rest, rest)
								: "What a usual day costs you outside these."}
						</Text>
					</View>
					<View style={styles.amounts}>
						<Text variant="amount">
							{formatMoney(past && rest ? rest : plan.rest)}
						</Text>
						{past && rest ? (
							<Text variant="label" tone="faint">
								plan {formatMoney(plan.rest)}
							</Text>
						) : null}
					</View>
				</View>
			</View>

			{plan.goals.length ? (
				<View style={styles.goals}>
					{plan.goals.map((g) => (
						<View key={g.goalId} style={styles.goal}>
							<Icon name="target" size={14} color={colors.violet} />
							<Text variant="label" tone="muted" style={styles.flex}>
								{goalLine(g)}
							</Text>
						</View>
					))}
				</View>
			) : null}

			{plan.intentions.length ? (
				<View style={styles.goals}>
					{plan.intentions.map((line) => (
						<View key={line} style={styles.goal}>
							<Icon name="checkmark.circle" size={14} color={colors.violet} />
							<Text variant="label" style={styles.flex}>
								{line}
							</Text>
						</View>
					))}
				</View>
			) : null}

			{!past && plan.suggestion && plan.suggestion.answer === null ? (
				<Suggestion plan={plan} />
			) : null}

			{!past && !plan.set ? (
				<Button
					label="Set this plan"
					loading={setPlan.isPending}
					onPress={() =>
						setPlan.mutate(undefined, {
							onSuccess: () => settled(),
							onError: () =>
								Alert.alert(
									"That didn't save",
									"Check your connection and try again.",
								),
						})
					}
				/>
			) : null}
			{!past && plan.set ? (
				<Text variant="label" tone="muted">
					Moosa compares it with what really happens, the evening after.
				</Text>
			) : null}
		</Card>
	);
}

function Suggestion({ plan }: { plan: DayPlan }) {
	const answer = useAnswerSuggestion(plan.date);
	const s = plan.suggestion;
	if (!s) return null;
	const busy = answer.isPending ? answer.variables?.answer : null;
	return (
		<Card variant="highlight" style={styles.suggestion}>
			<View style={styles.goal}>
				<Icon name="sparkles" size={16} color={colors.text} />
				<Text variant="label">
					Moosa suggests, saves {formatMoney(s.saves)}
				</Text>
			</View>
			<Text variant="body">{s.text}</Text>
			<View style={styles.buttons}>
				<View style={styles.flex}>
					<Button
						label="Do it"
						loading={busy === "accepted"}
						onPress={() => {
							tap();
							answer.mutate(
								{ id: s.id, answer: "accepted" },
								{ onSuccess: () => settled() },
							);
						}}
					/>
				</View>
				<View style={styles.flex}>
					<Button
						label="Not this time"
						variant="secondary"
						loading={busy === "skipped"}
						onPress={() => answer.mutate({ id: s.id, answer: "skipped" })}
					/>
				</View>
			</View>
		</Card>
	);
}

function goalLine(g: DayPlan["goals"][number]): string {
	const head = `${capital(g.words)}: about ${formatMoney(g.expected)}`;
	if (!g.left || !g.period) return `${head} toward it.`;
	const period = g.period === "day" ? "today" : `this ${g.period}`;
	return Number(g.left.amount) >= Number(g.expected.amount)
		? `${head} of the ${formatMoney(g.left)} left ${period}.`
		: `${head}, with ${formatMoney(g.left)} left ${period}.`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const styles = StyleSheet.create({
	card: { gap: space.lg },
	head: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
	headWords: { flex: 1, gap: 2 },
	room: { gap: space.sm, marginTop: -space.xs },
	items: { gap: 2 },
	item: {
		flexDirection: "row",
		alignItems: "flex-start",
		gap: space.sm,
		paddingVertical: space.sm,
		borderRadius: radius.sm,
	},
	pressed: { opacity: 0.6 },
	time: { width: TIME_COL, paddingTop: 2, gap: 2 },
	clock: { fontVariant: ["tabular-nums"] },
	itemWords: { flex: 1, gap: 2 },
	tags: { flexDirection: "row", flexWrap: "wrap", gap: space.xs, marginTop: 4 },
	amounts: { alignItems: "flex-end", gap: 2 },
	goals: { gap: space.xs },
	goal: { flexDirection: "row", alignItems: "center", gap: space.sm },
	suggestion: { gap: space.md },
	buttons: { flexDirection: "row", gap: space.sm },
	flex: { flex: 1 },
});
