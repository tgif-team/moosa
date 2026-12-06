import type { Goal, GoalMover, GoalProgress } from "@moosa/shared";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { ChoiceEcho } from "@/components/nudges/ChoiceEcho";
import {
	Card,
	Icon,
	MerchantMark,
	PressScale,
	ScoreBar,
	Tag,
	Text,
} from "@/components/ui";
import {
	adjustLabel,
	limitText,
	money,
	STATE_TONE,
	STATE_WORDS,
	saveText,
	swapText,
	trendHeights,
	trendLabel,
	whenLabel,
} from "@/lib/goal-card";
import { openMoosa } from "@/lib/moosa-context";
import { colors, radius, space } from "@/lib/theme";

// One goal on the Goals tab (#240): am I on track, how much room is left,
// what moved it, the last four weeks, and the one way to change it, Moosa.

type Props = { goal: Goal; progress: GoalProgress | undefined; today: string };

export function GoalCard({ goal, progress, today }: Props) {
	if (goal.type === "limit" && progress?.type === "limit")
		return <LimitCard goal={goal} p={progress} />;
	if (goal.type === "save_toward" && progress?.type === "save_toward")
		return <SaveCard goal={goal} p={progress} today={today} />;
	if (goal.type === "swap" && progress?.type === "swap")
		return <SwapCard goal={goal} p={progress} />;
	return null;
}

function Top({
	label,
	state,
}: {
	label: string;
	state: GoalProgress["state"];
}) {
	const tone = STATE_TONE[state];
	return (
		<View style={styles.top}>
			<Text variant="label" style={styles.flex} numberOfLines={1}>
				{label}
			</Text>
			{tone ? (
				<Tag label={STATE_WORDS[state]} tone={tone} />
			) : (
				<Tag label={STATE_WORDS[state]} variant="soft" />
			)}
		</View>
	);
}

const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

function Bar({
	fill,
	tone,
	today,
	days,
	todayIndex,
	label,
}: {
	fill: number;
	tone: "good" | "okay" | "low";
	today?: number;
	days?: number;
	todayIndex?: number;
	label: string;
}) {
	return (
		<View style={styles.barBlock}>
			<View>
				<ScoreBar value={fill} tone={tone} accessibilityLabel={label} />
				{today !== undefined ? (
					<View
						pointerEvents="none"
						style={[styles.todayTick, { left: `${today * 100}%` }]}
					/>
				) : null}
			</View>
			{days === 7 && todayIndex !== undefined ? (
				<View
					style={styles.days}
					importantForAccessibility="no-hide-descendants"
				>
					{LETTERS.map((l, i) => (
						<Text
							// biome-ignore lint/suspicious/noArrayIndexKey: fixed week
							key={i}
							variant="label"
							tone={i === todayIndex ? "default" : "faint"}
							style={[styles.day, i === todayIndex && styles.dayToday]}
						>
							{i === todayIndex ? "Today" : l}
						</Text>
					))}
				</View>
			) : null}
		</View>
	);
}

function Movers({ movers, title }: { movers: GoalMover[]; title: string }) {
	const router = useRouter();
	if (movers.length === 0) return null;
	return (
		<View>
			<Text variant="label" style={styles.section}>
				{title}
			</Text>
			{movers.map((m) => (
				<Pressable
					key={m.id}
					accessibilityRole="button"
					accessibilityLabel={`${m.name}, ${whenLabel(m.at)}, ${money(Number(m.money.amount), m.money.currency)}`}
					onPress={() =>
						router.push({ pathname: "/transaction/[id]", params: { id: m.id } })
					}
					style={({ pressed }) => [styles.mover, pressed && styles.pressed]}
				>
					<MerchantMark
						logo={m.logo}
						initials={m.initials}
						category={m.category}
						kind="out"
						person={false}
						size={32}
					/>
					<View style={styles.flex}>
						<Text variant="amount" numberOfLines={1}>
							{m.name}
						</Text>
						<Text variant="label" tone="faint">
							{whenLabel(m.at)}
							{m.side === "prefer" ? " · the swap" : ""}
						</Text>
					</View>
					<Text variant="amount">
						{money(Number(m.money.amount), m.money.currency)}
					</Text>
					<Icon
						name="chevron.right"
						size={11}
						weight="semibold"
						color={colors.textFaint}
					/>
				</Pressable>
			))}
		</View>
	);
}

const TREND_HEIGHT = 44;

function Trend({ p }: { p: Extract<GoalProgress, { type: "limit" }> }) {
	if (p.trend.length === 0) return null;
	const { bars, cap } = trendHeights(p);
	const unit = p.days === 1 ? "days" : p.days === 7 ? "weeks" : "months";
	const labels = [
		...p.trend.map((t, i) => trendLabel(t.start, i === 0)),
		"Now",
	];
	return (
		<View
			accessible
			accessibilityLabel={`Last ${p.trend.length} ${unit}: ${p.trend
				.map((t) => money(Number(t.spent.amount), t.spent.currency))
				.join(
					", ",
				)}; now ${money(Number(p.period.spent.amount), p.period.spent.currency)}`}
		>
			<Text variant="label" style={styles.section}>
				Last {p.trend.length} {unit}
			</Text>
			<View style={styles.trend}>
				{bars.map((h, i) => {
					const now = i === bars.length - 1;
					return (
						<View
							// biome-ignore lint/suspicious/noArrayIndexKey: fixed order
							key={i}
							style={styles.trendCol}
						>
							<View style={styles.trendTrack}>
								<View
									style={[
										styles.trendBar,
										{ height: Math.max(3, h * TREND_HEIGHT) },
										now
											? p.state === "over"
												? styles.trendNowOver
												: styles.trendNow
											: null,
									]}
								/>
							</View>
							<Text
								variant="label"
								tone={now ? "default" : "faint"}
								style={styles.trendLabel}
							>
								{labels[i]}
							</Text>
						</View>
					);
				})}
				<View
					style={[styles.capLine, { bottom: Math.min(1, cap) * TREND_HEIGHT }]}
				/>
			</View>
		</View>
	);
}

function Adjust({ goal }: { goal: Goal }) {
	return (
		<PressScale
			accessibilityRole="button"
			accessibilityLabel="Adjust with Moosa"
			accessibilityHint="Opens Moosa with this goal, so you can change or drop it."
			onPress={() => openMoosa({ screen: "goals", label: adjustLabel(goal) })}
			style={styles.adjust}
		>
			<Icon name="sparkles" size={14} color={colors.onDark} />
			<Text variant="amount" tone="onDark">
				Adjust with Moosa
			</Text>
		</PressScale>
	);
}

function LimitCard({
	goal,
	p,
}: {
	goal: Extract<Goal, { type: "limit" }>;
	p: Extract<GoalProgress, { type: "limit" }>;
}) {
	const t = limitText(goal, p);
	const tone = STATE_TONE[p.state] ?? "good";
	return (
		<Card style={styles.card}>
			<Top label={t.label} state={p.state} />
			<View style={styles.head}>
				<Text variant="title">{t.title}</Text>
				<Text variant="body" tone="muted">
					{t.why}
				</Text>
			</View>
			<Bar
				fill={t.fill}
				tone={tone}
				today={t.today}
				days={p.days}
				todayIndex={p.todayIndex}
				label={`${t.big}, ${t.of}`}
			/>
			<View>
				<Text variant="title">
					{t.big}
					<Text variant="body" tone="faint">
						{"  "}
						{t.of}
					</Text>
				</Text>
				{t.hint ? (
					<Text variant="body" tone="muted">
						{t.hint}
					</Text>
				) : null}
			</View>
			<Movers movers={p.movers} title="What moved it" />
			<Trend p={p} />
			<ChoiceEcho goalId={goal.id} />
			<Adjust goal={goal} />
		</Card>
	);
}

function SaveCard({
	goal,
	p,
	today,
}: {
	goal: Extract<Goal, { type: "save_toward" }>;
	p: Extract<GoalProgress, { type: "save_toward" }>;
	today: string;
}) {
	const t = saveText(goal, p, today);
	return (
		<Card style={styles.card}>
			<Top label={t.label} state={p.state} />
			<Text variant="title">{t.title}</Text>
			<Bar fill={t.fill} tone={STATE_TONE[p.state] ?? "good"} label={t.big} />
			<View>
				<Text variant="title">{t.big}</Text>
				<Text variant="body" tone="muted">
					{t.untracked ?? t.hint}
				</Text>
			</View>
			{t.aside ? (
				<View style={styles.aside}>
					<Icon name="calendar" size={13} color={colors.textMuted} />
					<Text variant="label" style={styles.flex}>
						{t.aside}
					</Text>
				</View>
			) : null}
			<ChoiceEcho goalId={goal.id} />
			<Adjust goal={goal} />
		</Card>
	);
}

function SwapCard({
	goal,
	p,
}: {
	goal: Extract<Goal, { type: "swap" }>;
	p: Extract<GoalProgress, { type: "swap" }>;
}) {
	const t = swapText(goal, p);
	const all = p.avoided + p.preferred;
	return (
		<Card style={styles.card}>
			<Top label={t.label} state={p.state} />
			<View style={styles.head}>
				<Text variant="title">{t.title}</Text>
				<Text variant="body" tone="muted">
					{t.why}
				</Text>
			</View>
			<Bar
				fill={all === 0 ? 0 : p.preferred / all}
				tone={STATE_TONE[p.state] ?? "good"}
				today={t.today}
				days={p.days}
				todayIndex={p.todayIndex}
				label={t.big}
			/>
			<Text variant="title">{t.big}</Text>
			<Movers movers={p.movers} title="This week" />
			<ChoiceEcho goalId={goal.id} />
			<Adjust goal={goal} />
		</Card>
	);
}

const TICK = 3;

const styles = StyleSheet.create({
	card: { gap: space.md },
	flex: { flex: 1 },
	top: { flexDirection: "row", alignItems: "center", gap: space.sm },
	head: { gap: 2 },
	barBlock: { gap: space.xs },
	todayTick: {
		position: "absolute",
		top: -5,
		width: TICK,
		marginLeft: -TICK / 2,
		height: 18,
		borderRadius: TICK / 2,
		backgroundColor: colors.text,
		borderWidth: 1,
		borderColor: colors.surface,
	},
	days: { flexDirection: "row" },
	day: { flex: 1, textAlign: "center" },
	dayToday: { fontWeight: "700" },
	section: { marginBottom: space.xs },
	mover: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		paddingVertical: space.sm,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: colors.line,
	},
	pressed: { opacity: 0.6 },
	trend: {
		flexDirection: "row",
		gap: space.md,
		height: TREND_HEIGHT + 18,
		alignItems: "flex-end",
	},
	capLine: {
		position: "absolute",
		zIndex: 1,
		left: 0,
		right: 0,
		marginBottom: 18,
		borderTopWidth: 1.5,
		borderStyle: "dashed",
		borderColor: colors.violet,
	},
	trendCol: { flex: 1, alignItems: "stretch", gap: 4 },
	trendTrack: { height: TREND_HEIGHT, justifyContent: "flex-end" },
	trendBar: {
		borderRadius: 5,
		backgroundColor: colors.line,
	},
	trendNow: { backgroundColor: colors.violet },
	// The low tier's berry (docs/DESIGN.md), never a traffic-light red.
	trendNowOver: { backgroundColor: "#8A2A66" },
	trendLabel: { textAlign: "center" },
	aside: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.sm,
		backgroundColor: colors.bg,
		borderRadius: radius.sm,
		paddingHorizontal: space.md,
		paddingVertical: space.sm,
	},
	adjust: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: space.sm,
		borderRadius: radius.sm,
		paddingVertical: space.md,
		backgroundColor: colors.text,
	},
});
