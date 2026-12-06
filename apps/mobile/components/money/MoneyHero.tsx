import type { Balance, FeedItem, PeriodSummary } from "@moosa/shared";
import { type Href, useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { HeroBars } from "@/components/period/HeroBars";
import { ProfileButton } from "@/components/settings/ProfileButton";
import {
	BigNumber,
	Button,
	Hero,
	Icon,
	PillTabs,
	Stat,
	Text,
} from "@/components/ui";
import { splitSigned } from "@/lib/balance";
import { splitMoney } from "@/lib/display";
import { useReduceMotion } from "@/lib/motion";
import { dayTitle } from "@/lib/period-dates";
import { colors, space } from "@/lib/theme";

export const UNITS = ["Day", "Week", "Month", "Custom"] as const;
export type UnitLabel = (typeof UNITS)[number];

type Bar = PeriodSummary["bars"][number];

const TIME = new Intl.DateTimeFormat("en-GB", {
	hour: "2-digit",
	minute: "2-digit",
	timeZone: "Europe/Budapest",
});
const DAY = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "Europe/Budapest",
});

/** Where the balance comes from, in a few words. */
export function sourceLine(b: Balance, now = new Date()): string {
	if (!b.asOf) return "";
	const at = new Date(b.asOf);
	const sameDay = DAY.format(at) === DAY.format(now);
	const when = sameDay ? TIME.format(at) : DAY.format(at);
	return b.source === "bank"
		? `From your bank, ${when}`
		: `Counted from what you told Moosa, ${when}`;
}

// The top of Money (#267): the big title, the live balance (#270) as the one
// dominant number, then this period: ‹ › to step, in and out, and its days.
// Holding a transaction in the feed puts the balance right after it here.
export function MoneyHero({
	balance,
	held,
	summary,
	title,
	dates,
	unit,
	picking,
	onPickUnit,
	onTogglePicker,
	back,
	forward,
	onShift,
	onBar,
	stale,
	today,
}: {
	balance: Balance | undefined;
	held: FeedItem | null;
	summary: PeriodSummary | undefined;
	title: string;
	dates: string;
	unit: UnitLabel;
	picking: boolean;
	onPickUnit: (u: UnitLabel) => void;
	onTogglePicker: () => void;
	back: boolean;
	forward: boolean;
	onShift: (dir: -1 | 1) => void;
	onBar: (bar: Bar) => void;
	stale: boolean;
	today: string;
}) {
	const router = useRouter();
	const reduced = useReduceMotion();
	const shown = held?.balanceAfter ?? balance?.money ?? null;
	const figure = shown ? splitSigned(shown) : null;
	const caption = held
		? `After ${held.title}, ${dayTitle(held.date, today)}${held.time ? ` ${held.time}` : ""}`
		: balance?.money
			? sourceLine(balance)
			: null;
	const out = summary
		? Number(summary.spent.amount) + Number(summary.fixed.amount)
		: null;

	return (
		<Hero height={summary && summary.bars.length > 1 ? 392 : 340}>
			<View style={styles.top}>
				<Text variant="display" tone="onDark" accessibilityRole="header">
					Money
				</Text>
				<ProfileButton />
			</View>

			<Pressable
				onPress={() => router.push("/balance" as Href)}
				accessibilityRole="button"
				accessibilityLabel={
					figure
						? `Balance ${figure.value} ${figure.unit}. ${caption ?? ""}`
						: "Add your balance"
				}
				accessibilityHint="Opens your balance"
				style={styles.balance}
			>
				<Text variant="label" tone="onDarkMuted">
					{held ? "Balance then" : "Balance"}
				</Text>
				{figure ? (
					<Animated.View
						key={held?.id ?? "now"}
						entering={reduced ? FadeIn.duration(200) : FadeIn.duration(140)}
					>
						<BigNumber value={figure.value} unit={figure.unit} onDark />
					</Animated.View>
				) : balance === undefined ? (
					<BigNumber value="" onDark loading />
				) : (
					<View style={styles.add}>
						<Text variant="body" tone="onDarkMuted" style={styles.addText}>
							Tell Moosa what's in your account once. It keeps it live from
							every payment.
						</Text>
						<Button
							label="Add your balance"
							onPress={() => router.push("/balance" as Href)}
							variant="secondary"
						/>
					</View>
				)}
				{caption ? (
					<View style={styles.caption}>
						<Text variant="label" tone="onDarkMuted" numberOfLines={1}>
							{caption}
						</Text>
						{!held ? (
							<Icon name="chevron.right" size={10} color={colors.onDarkFaint} />
						) : null}
					</View>
				) : null}
			</Pressable>

			<View style={styles.period}>
				<Pressable
					onPress={() => onShift(-1)}
					disabled={!back}
					hitSlop={14}
					accessibilityRole="button"
					accessibilityLabel="Earlier"
					style={[styles.arrow, !back && styles.off]}
				>
					<Icon name="chevron.left" size={15} color={colors.onDark} />
				</Pressable>
				<Pressable
					onPress={onTogglePicker}
					accessibilityRole="button"
					accessibilityLabel={`${title}, ${dates}. Change the period`}
					style={styles.name}
				>
					<Text variant="amount" tone="onDark">
						{title}
					</Text>
					<Text variant="label" tone="onDarkMuted">
						{dates}
					</Text>
				</Pressable>
				<Pressable
					onPress={() => onShift(1)}
					disabled={!forward}
					hitSlop={14}
					accessibilityRole="button"
					accessibilityLabel="Later"
					style={[styles.arrow, !forward && styles.off]}
				>
					<Icon name="chevron.right" size={15} color={colors.onDark} />
				</Pressable>
			</View>
			{picking ? (
				<View style={styles.picker}>
					<PillTabs options={UNITS} value={unit} onChange={onPickUnit} onDark />
				</View>
			) : null}

			{summary ? (
				<View style={[styles.stats, stale && styles.stale]}>
					<Stat label="In" {...splitMoney(summary.in)} onDark />
					<Stat
						label="Out"
						{...splitMoney({
							amount: (out ?? 0).toFixed(2),
							currency: summary.currency,
						})}
						onDark
					/>
				</View>
			) : null}
			{summary && summary.bars.length > 1 ? (
				<View style={stale && styles.stale}>
					<HeroBars bars={summary.bars} onOpen={onBar} />
				</View>
			) : null}
		</Hero>
	);
}

const styles = StyleSheet.create({
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.sm,
	},
	balance: { marginTop: space.xl, gap: 2 },
	caption: { flexDirection: "row", alignItems: "center", gap: space.xs },
	add: { gap: space.md, marginTop: space.sm, alignItems: "flex-start" },
	addText: { maxWidth: 300 },
	period: {
		flexDirection: "row",
		alignItems: "center",
		marginTop: space.xl,
		gap: space.sm,
	},
	arrow: {
		width: 32,
		height: 32,
		borderRadius: 16,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.onDarkTrack,
	},
	off: { opacity: 0.35 },
	name: { flex: 1, alignItems: "center", gap: 1 },
	picker: { marginTop: space.md },
	stats: { flexDirection: "row", gap: space.lg, marginTop: space.lg },
	stale: { opacity: 0.55 },
});
