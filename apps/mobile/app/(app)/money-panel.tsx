import type { FeedItem, PeriodSummary } from "@moosa/shared";
import { useQueries } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { parseResponse } from "hono/client";
import { useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { FeedRow } from "@/components/money/feed/FeedRow";
import { ToSortCard } from "@/components/money/sort/ToSortCard";
import { ToSortList } from "@/components/money/sort/ToSortList";
import {
	CategoryIcon,
	Empty,
	GlassSheet,
	Icon,
	Loading,
	OnDark,
	Text,
} from "@/components/ui";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { formatSigned } from "@/lib/balance";
import { categoryLook, wash } from "@/lib/categories";
import { formatMoney, localDate } from "@/lib/display";
import { useFeedSearch } from "@/lib/feed";
import { moneyKey } from "@/lib/money";
import { openMoosa, useMoosaContext } from "@/lib/moosa-context";
import { usePeriod } from "@/lib/period";
import {
	type Period,
	periodFromParams,
	periodTitle,
	shiftPeriod,
} from "@/lib/period-dates";
import { useToSort } from "@/lib/sort";
import { inTile, sortCopy, tileBadges } from "@/lib/sort-core";
import { useReceipts } from "@/lib/sort-receipts";
import { colors, radius, space } from "@/lib/theme";

type PanelKey = "where" | "in" | "friends";
const TITLES: Record<PanelKey, string> = {
	where: "Where it went",
	in: "Money in",
	friends: "With friends",
};
const TREND = 6;

/** The same category over the last six periods of this length. */
function useTrend(period: Period, category: string | null) {
	const userId = authClient.useSession().data?.user.id;
	const periods: Period[] = [];
	let p = period;
	for (let i = 0; i < TREND; i++) {
		periods.unshift(p);
		p = shiftPeriod(p, -1);
	}
	return useQueries({
		queries: periods.map((x) => ({
			queryKey: [...moneyKey, "period", userId, x.unit, x.from, x.to],
			queryFn: () =>
				parseResponse(
					api.api.period.$get({
						query: { from: x.from, to: x.to, unit: x.unit },
					}),
				),
			enabled: userId !== undefined && category !== null,
			staleTime: 5 * 60_000,
		})),
		combine: (results) =>
			results.map((r, i) => ({
				period: periods[i] as Period,
				spent: Number(
					r.data?.categories.find((c) => c.category === category)?.spent
						.amount ?? 0,
				),
				ready: r.data !== undefined,
			})),
	});
}

function Trend({
	period,
	category,
	today,
}: {
	period: Period;
	category: string;
	today: string;
}) {
	const bars = useTrend(period, category);
	const max = Math.max(1, ...bars.map((b) => b.spent));
	const color = categoryLook(category).color;
	return (
		<View style={styles.trend} accessibilityRole="summary">
			{bars.map((b, i) => (
				<View key={b.period.from} style={styles.trendCell}>
					<View style={styles.trendTrack}>
						<View
							style={[
								styles.trendBar,
								{
									height: `${Math.max(3, (b.spent / max) * 100)}%`,
									backgroundColor:
										i === bars.length - 1 ? color : wash(color, 0.45),
								},
							]}
						/>
					</View>
					<Text variant="tag" tone="onDarkMuted" numberOfLines={1}>
						{periodTitle(b.period, today).slice(0, 3)}
					</Text>
				</View>
			))}
		</View>
	);
}

function Rows({ items }: { items: FeedItem[] }) {
	const router = useRouter();
	if (items.length === 0) return null;
	return (
		<View style={styles.rows}>
			{items.map((item, i) => (
				<FeedRow
					key={item.id}
					item={item}
					first={i === 0}
					last={i === items.length - 1}
					inset={false}
					onOpen={(x) => router.push(`/transaction/${x.id}`)}
					onHold={() => {}}
					onRelease={() => {}}
				/>
			))}
		</View>
	);
}

const SORT = "__sort";

function Where({
	s,
	period,
	picked,
	onPick,
	today,
}: {
	s: PeriodSummary;
	period: Period;
	picked: string | null;
	onPick: (c: string | null) => void;
	today: string;
}) {
	const tile = picked === SORT ? null : picked;
	const search = useFeedSearch({
		q: "",
		filter: null,
		month: period.to.slice(0, 7),
		category: tile,
		from: period.from,
		to: period.to,
	});
	// #317: what is still to sort, and how many were filed in this visit.
	const toSort = useToSort(period).data;
	const waiting = toSort?.items ?? [];
	const done = useReceipts().done;
	const badges = tileBadges(waiting);
	const firstHere = tile ? inTile(waiting, tile) : [];
	const waitingIds = new Set(waiting.map((i) => i.id));
	const items = (search.data?.days.flatMap((d) => d.items) ?? []).filter(
		(i) => !waitingIds.has(i.id),
	);
	// A tile emptied by sorting (Other, once all of it is filed) stays open
	// with its receipts, so Undo is still in reach.
	const seen = useRef<PeriodSummary["categories"][number] | null>(null);
	const found = s.categories.find((c) => c.category === tile) ?? null;
	if (found) seen.current = found;
	const cat = found ?? (seen.current?.category === tile ? seen.current : null);
	const emptied = cat !== null && found === null;
	return (
		<>
			<ToSortCard
				count={waiting.length}
				done={done}
				total={toSort?.total ?? null}
				people={toSort?.people ?? 0}
				open={picked === SORT}
				onPress={() => onPick(picked === SORT ? null : SORT)}
			/>
			<OnDark.Provider value={false}>
				<View style={styles.grid}>
					{s.categories.map((c) => {
						const on = c.category === picked;
						const badge = badges.get(c.category) ?? 0;
						return (
							<Pressable
								key={c.category}
								onPress={() => onPick(on ? null : c.category)}
								accessibilityRole="button"
								accessibilityState={{ selected: on }}
								accessibilityLabel={`${c.label}, ${formatMoney(c.spent)}, ${Math.round(c.share * 100)} percent${badge ? `, ${sortCopy.badge(badge)}` : ""}`}
								style={({ pressed }) => [
									styles.tile,
									on && styles.tileOn,
									pressed && styles.pressed,
								]}
							>
								<View style={styles.tileTop}>
									<CategoryIcon category={c.category} size={34} />
									{badge > 0 ? (
										<View style={styles.badge}>
											<Text variant="tag" tone="onDark">
												{sortCopy.badge(badge)}
											</Text>
										</View>
									) : null}
								</View>
								<Text variant="label" tone="default" numberOfLines={1}>
									{c.label}
								</Text>
								<Text variant="amount" style={styles.tabular}>
									{formatMoney(c.spent)}
								</Text>
								<Text variant="label">
									{c.status === "above"
										? "Above your usual"
										: c.status === "below"
											? "Below your usual"
											: c.status === "new"
												? "New this time"
												: `${Math.round(c.share * 100)} %`}
								</Text>
							</Pressable>
						);
					})}
				</View>
			</OnDark.Provider>
			{picked === SORT ? (
				<View style={styles.detail}>
					<Text variant="title" tone="onDark">
						{sortCopy.section}
					</Text>
					<ToSortList items={waiting} today={today} />
				</View>
			) : cat ? (
				<View style={styles.detail}>
					<Text variant="title" tone="onDark">
						{cat.label}
					</Text>
					<Text variant="body" tone="onDarkMuted">
						{emptied
							? sortCopy.tileEmptied(cat.label)
							: cat.usual
								? `Usually ${formatMoney(cat.usual.low)} to ${formatMoney(cat.usual.high)}; ${cat.count} ${cat.count === 1 ? "purchase" : "purchases"} this time.`
								: `${cat.count} ${cat.count === 1 ? "purchase" : "purchases"} this time.`}
					</Text>
					{firstHere.length > 0 ? (
						<Text variant="caption" tone="onDarkMuted">
							{sortCopy.badge(firstHere.length)}
						</Text>
					) : null}
					<ToSortList items={firstHere} today={today} />
					<Trend period={period} category={cat.category} today={today} />
					{items.length > 0 && firstHere.length > 0 ? (
						<Text variant="caption" tone="onDarkMuted">
							{sortCopy.sorted}
						</Text>
					) : null}
					{search.isPending ? <Loading delay={300} /> : <Rows items={items} />}
				</View>
			) : (
				// Nothing open (a tile emptied by sorting closes): the last
				// receipts, with their Undo, stay in sight here.
				<View style={styles.detail}>
					<ToSortList items={[]} today={today} />
				</View>
			)}
		</>
	);
}

function MoneyIn({ s, period }: { s: PeriodSummary; period: Period }) {
	const search = useFeedSearch({
		q: "",
		filter: "in",
		month: period.to.slice(0, 7),
		from: period.from,
		to: period.to,
	});
	const items = search.data?.days.flatMap((d) => d.items) ?? [];
	if (s.moneyIn.rows.length === 0)
		return <Empty title="Nothing came in this time." />;
	return (
		<>
			<OnDark.Provider value={false}>
				<View style={styles.card}>
					{s.moneyIn.bySource.map((x) => (
						<View key={x.label} style={styles.line}>
							<Text variant="body" style={styles.flex}>
								{x.label}
							</Text>
							<Text variant="amount">{formatMoney(x.money)}</Text>
						</View>
					))}
				</View>
			</OnDark.Provider>
			<Rows items={items} />
		</>
	);
}

function Friends({ s, period }: { s: PeriodSummary; period: Period }) {
	const search = useFeedSearch({
		q: "",
		filter: "friends",
		month: period.to.slice(0, 7),
		from: period.from,
		to: period.to,
	});
	const items = search.data?.days.flatMap((d) => d.items) ?? [];
	const f = s.friends;
	if (f.people.length === 0)
		return <Empty title="No money to or from friends this time." />;
	return (
		<>
			<OnDark.Provider value={false}>
				<View style={styles.card}>
					{f.people.map((p) => {
						const net = Number(p.back.amount) - Number(p.sent.amount);
						return (
							<View key={p.key} style={styles.line}>
								<Text variant="body" style={styles.flex} numberOfLines={1}>
									{p.name}
								</Text>
								<Text variant="label">
									{`sent ${formatMoney(p.sent)}, back ${formatMoney(p.back)}`}
								</Text>
								<Text variant="amount" style={styles.net}>
									{formatSigned(
										{ amount: net.toFixed(2), currency: p.sent.currency },
										{ plus: true },
									)}
								</Text>
							</View>
						);
					})}
				</View>
			</OnDark.Provider>
			<Rows items={items} />
		</>
	);
}

// A panel off Money (#267): "Where it went", "Money in" or "With friends",
// with depth inside. Moosa, from the sparkle at the top, knows which one.
export default function MoneyPanel() {
	const params = useLocalSearchParams<{
		panel?: string;
		unit?: string;
		from?: string;
		to?: string;
		title?: string;
		category?: string;
	}>();
	const today = localDate(new Date());
	const panel: PanelKey =
		params.panel === "in" || params.panel === "friends"
			? params.panel
			: "where";
	const period = periodFromParams(params, today);
	const s = usePeriod(period).data;
	const [picked, setPicked] = useState<string | null>(params.category ?? null);
	const name = params.title ?? periodTitle(period, today);
	const pickedLabel =
		picked === SORT
			? sortCopy.section
			: s?.categories.find((c) => c.category === picked)?.label;
	const viewing = {
		screen: "money" as const,
		label: `${pickedLabel ?? TITLES[panel]}, ${name}`,
	};
	useMoosaContext(viewing);

	return (
		<GlassSheet
			variant="full"
			title={TITLES[panel]}
			barEnd={
				<Pressable
					onPress={() => openMoosa(viewing)}
					accessibilityRole="button"
					accessibilityLabel={`Ask Moosa about ${viewing.label}`}
					style={({ pressed }) => [styles.moosa, pressed && styles.pressed]}
				>
					<Icon name="sparkles" size={18} color={colors.ink} />
				</Pressable>
			}
		>
			<Text variant="body" tone="onDarkMuted">
				{name}
				{s ? `, ${formatMoney(panel === "in" ? s.in : s.spent)}` : ""}
			</Text>
			{!s ? (
				<Loading delay={300} />
			) : panel === "where" ? (
				<Where
					s={s}
					period={period}
					picked={picked}
					onPick={setPicked}
					today={today}
				/>
			) : panel === "in" ? (
				<MoneyIn s={s} period={period} />
			) : (
				<Friends s={s} period={period} />
			)}
		</GlassSheet>
	);
}

const styles = StyleSheet.create({
	grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	tile: {
		width: "48.5%",
		backgroundColor: colors.surface,
		borderRadius: radius.md,
		padding: space.md,
		gap: 3,
	},
	tileOn: { borderWidth: 2, borderColor: colors.lilac },
	tileTop: {
		flexDirection: "row",
		alignItems: "flex-start",
		justifyContent: "space-between",
	},
	badge: {
		paddingHorizontal: 8,
		paddingVertical: 3,
		borderRadius: radius.pill,
		backgroundColor: colors.violet,
	},
	pressed: { opacity: 0.7 },
	tabular: { fontVariant: ["tabular-nums"] },
	detail: { gap: space.md, marginTop: space.lg },
	trend: {
		flexDirection: "row",
		gap: space.sm,
		height: 92,
		alignItems: "flex-end",
	},
	trendCell: { flex: 1, alignItems: "center", gap: space.xs },
	trendTrack: { height: 70, width: "100%", justifyContent: "flex-end" },
	trendBar: { width: "100%", borderRadius: 6 },
	rows: {},
	card: {
		backgroundColor: colors.surface,
		borderRadius: radius.md,
		padding: space.lg,
		gap: space.md,
	},
	line: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
	flex: { flex: 1 },
	net: { minWidth: 86, textAlign: "right", fontVariant: ["tabular-nums"] },
	moosa: {
		width: 44,
		height: 44,
		borderRadius: 22,
		backgroundColor: colors.lilac,
		alignItems: "center",
		justifyContent: "center",
	},
});
