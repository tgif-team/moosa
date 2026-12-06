import type { FeedFilter, FeedItem } from "@moosa/shared";
import { type Href, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type FlatList, StyleSheet, View } from "react-native";
import { BalanceHold } from "@/components/money/BalanceHold";
import { DayHeader } from "@/components/money/feed/DayHeader";
import { FeedBar } from "@/components/money/feed/FeedBar";
import { FeedRow } from "@/components/money/feed/FeedRow";
import {
	feedRows,
	monthLabel,
	type FeedRow as Row,
} from "@/components/money/feed/rows";
import {
	BalanceCheck,
	InsightCard,
	type Panel,
	Panels,
} from "@/components/money/MoneyCards";
import { MoneyHero, type UnitLabel } from "@/components/money/MoneyHero";
import { TeachEntry } from "@/components/money/TeachEntry";
import { RangePicker } from "@/components/period/RangePicker";
import { Empty, ErrorState, ListScreen, Loading, Text } from "@/components/ui";
import { useBalance } from "@/lib/balance";
import { localDate } from "@/lib/display";
import { useFeed, useFeedSearch } from "@/lib/feed";
import { useBudget } from "@/lib/money";
import { cycleOf, isCycle, shiftCycle } from "@/lib/money-period";
import { useMoosaContext } from "@/lib/moosa-context";
import { usePeriod, usePeriodStory } from "@/lib/period";
import {
	canShift,
	moneyParams,
	type Period,
	periodDates,
	periodFromParams,
	periodOf,
	periodTitle,
	shiftPeriod,
} from "@/lib/period-dates";
import { colors, radius, space } from "@/lib/theme";

// Money (#267): what came in, what's left, where it went, and what to do
// about it, in one screen. The hero holds the live balance (#270) and the
// period; under it one insight with a real action and three panels; then
// every transaction as one continuous thread, newest first.

const unitOf = (l: UnitLabel) => l.toLowerCase() as Period["unit"];
const labelOf = (u: Period["unit"]): UnitLabel =>
	u === "day"
		? "Day"
		: u === "week"
			? "Week"
			: u === "month"
				? "Month"
				: "Custom";

export default function MoneyScreen() {
	const router = useRouter();
	const params = useLocalSearchParams<{
		unit?: string;
		from?: string;
		to?: string;
	}>();
	const today = localDate(new Date());
	const linked = Boolean(params.unit || params.from);
	const [period, setPeriod] = useState<Period>(() =>
		linked ? periodFromParams(params, today) : periodOf("month", today),
	);
	const [picking, setPicking] = useState(false);
	const [ranging, setRanging] = useState(false);
	const budget = useBudget().data;
	// D6: the pay cycle by default, once Moosa knows the payday.
	const cycle = useMemo(
		() => (budget?.payday ? cycleOf(budget.payday, today) : null),
		[budget?.payday, today],
	);
	const chosen = useRef(linked);
	useEffect(() => {
		if (cycle && !chosen.current) {
			chosen.current = true;
			setPeriod(cycle);
		}
	}, [cycle]);
	const inCycle = cycle !== null && isCycle(period, cycle, budget?.payday);

	const query = usePeriod(period);
	const s = query.data;
	const story = usePeriodStory(period, s !== undefined && s.purchases > 0);
	const stale = query.isPlaceholderData;
	const balance = useBalance();

	useEffect(() => {
		router.setParams(moneyParams(period));
	}, [period, router]);

	const title = inCycle ? "This pay cycle" : periodTitle(period, today);
	const dates = periodDates(period, today);
	const shift = (dir: -1 | 1) => {
		chosen.current = true;
		setPeriod((p) =>
			budget?.payday && isCycle(p, cycle, budget.payday)
				? shiftCycle(p, dir, today)
				: shiftPeriod(p, dir),
		);
	};
	const back = canShift(period, -1, today);
	const forward = period.to < today && canShift(period, 1, today);

	useMoosaContext({
		screen: "money",
		label: title,
		...(period.unit === "day" && { date: period.from }),
	});

	// The feed starts at the period's month (D5) and runs back from there.
	const [start, setStart] = useState(
		period.to.slice(0, 7) > today.slice(0, 7)
			? today.slice(0, 7)
			: period.to.slice(0, 7),
	);
	useEffect(() => {
		const m = period.to.slice(0, 7);
		setStart(m > today.slice(0, 7) ? today.slice(0, 7) : m);
	}, [period.to, today]);
	const feed = useFeed(start);
	const [query_, setQuery] = useState("");
	const [filter, setFilter] = useState<FeedFilter | null>(null);
	const search = useFeedSearch({ q: query_, filter, month: start });
	const searching = query_.trim().length > 0 || filter !== null;
	const [visibleMonth, setVisibleMonth] = useState(start);
	useEffect(() => setVisibleMonth(start), [start]);
	const months = feed.data?.pages[0]?.months ?? [start];

	const rows = useMemo(() => {
		if (searching) {
			const r = search.data;
			return feedRows(
				[{ month: null, days: r?.days ?? [] }],
				search.isFetching ? "Looking…" : "Nothing matches.",
			);
		}
		const pages = feed.data?.pages ?? [];
		return feedRows(
			pages.map((p) => ({ month: p.month, days: p.days })),
			feed.isPending ? "" : "Nothing went out or came in yet.",
		);
	}, [searching, search.data, search.isFetching, feed.data, feed.isPending]);

	const listRef = useRef<FlatList<Row>>(null);
	const [held, setHeld] = useState<FeedItem | null>(null);
	const openItem = useCallback(
		(item: FeedItem) => router.push(`/transaction/${item.id}`),
		[router],
	);
	const release = useCallback(() => setHeld(null), []);

	const toBar = () =>
		listRef.current?.scrollToIndex({
			index: 0,
			viewPosition: 0,
			animated: true,
		});
	const applyFilter = (f: FeedFilter) => {
		setFilter(f);
		setTimeout(toBar, 50);
	};
	const openPanel = (p: Panel, category: string | null = null) =>
		router.push({
			pathname: "/money-panel" as Href as never,
			params: {
				panel: p,
				...moneyParams(period),
				title,
				...(category ? { category } : {}),
			},
		});
	const pickMonth = (m: string) => {
		const i = rows.findIndex(
			(r) =>
				(r.type === "month" && r.month === m) ||
				(r.type === "day" && r.day.date.slice(0, 7) === m),
		);
		if (i > 0)
			listRef.current?.scrollToIndex({
				index: i,
				viewPosition: 0,
				viewOffset: 120,
			});
		else setStart(m);
	};

	const pick = (label: UnitLabel) => {
		chosen.current = true;
		const unit = unitOf(label);
		if (unit === "custom") {
			setRanging(true);
			setPicking(false);
			return;
		}
		setPicking(false);
		const anchor = [period.to, today].sort()[0] as string;
		setPeriod(periodOf(unit, unit === period.unit ? today : anchor));
	};

	const empty =
		s !== undefined && s.purchases === 0 && Number(s.in.amount) === 0;
	const insight = story.data;

	const header = (
		<>
			{ranging ? (
				<RangePicker
					initial={period}
					today={today}
					onCancel={() => setRanging(false)}
					onPick={(p) => {
						setRanging(false);
						setPeriod(p);
					}}
				/>
			) : null}
			<TeachEntry />
			{balance.data ? (
				<BalanceCheck
					balance={balance.data}
					onFix={() => router.push("/balance" as Href)}
				/>
			) : null}
			{query.isError && !s ? (
				<ErrorState
					message="This period didn't load. Try again?"
					onRetry={() => query.refetch()}
					retrying={query.isRefetching}
				/>
			) : !s ? (
				<Loading label="Adding up your money…" />
			) : empty ? null : (
				<View style={[styles.cards, stale && styles.stale]}>
					<InsightCard
						key={`${period.from}-${period.to}`}
						text={insight?.text ?? s.why.headline}
						action={insight?.action ?? null}
						onFilter={applyFilter}
						onPanel={openPanel}
					/>
					<Panels summary={s} onOpen={(p) => openPanel(p)} />
				</View>
			)}
		</>
	);

	const renderItem = ({ item: row }: { item: Row }) => {
		switch (row.type) {
			case "bar":
				return (
					<FeedBar
						months={months}
						month={visibleMonth}
						today={today}
						onMonth={pickMonth}
						query={query_}
						onQuery={setQuery}
						filter={filter}
						onFilter={setFilter}
					/>
				);
			case "month":
				return (
					<Text variant="title" style={styles.month} accessibilityRole="header">
						{monthLabel(row.month, today)}
					</Text>
				);
			case "day":
				return <DayHeader day={row.day} today={today} />;
			case "item":
				return (
					<FeedRow
						item={row.item}
						first={row.first}
						last={row.last}
						onOpen={openItem}
						onHold={setHeld}
						onRelease={release}
					/>
				);
			case "empty":
				return row.text ? (
					<View style={styles.empty}>
						<Empty title={row.text} />
					</View>
				) : (
					<Loading label="Loading your transactions…" />
				);
		}
	};

	return (
		<View style={styles.fill}>
			<ListScreen
				listRef={listRef}
				hero={
					<MoneyHero
						balance={balance.data}
						held={held}
						summary={s}
						title={title}
						dates={dates}
						unit={labelOf(period.unit)}
						picking={picking}
						onTogglePicker={() => setPicking((x) => !x)}
						onPickUnit={pick}
						back={back}
						forward={forward}
						onShift={shift}
						onBar={(b) => {
							chosen.current = true;
							setPeriod(
								b.from === b.to
									? periodOf("day", b.from)
									: periodOf("week", b.from),
							);
						}}
						stale={stale}
						today={today}
					/>
				}
				header={header}
				data={rows}
				renderItem={renderItem}
				keyExtractor={(r) => r.key}
				stickyIndices={[0]}
				onEndReached={() => {
					if (!searching && feed.hasNextPage && !feed.isFetchingNextPage)
						void feed.fetchNextPage();
				}}
				footer={
					!searching && feed.isFetchingNextPage ? (
						<Loading label="Earlier months…" />
					) : searching && search.data && search.data.count > 0 ? (
						<Text variant="label" style={styles.count}>
							{search.data.count === 1
								? "1 transaction"
								: `${search.data.count} transactions`}
						</Text>
					) : null
				}
				refresh={{
					refreshing: query.isRefetching && !stale,
					onRefresh: () => {
						void query.refetch();
						void story.refetch();
						void balance.refetch();
						void feed.refetch();
					},
				}}
				onViewable={(items) => {
					const first = items.find((v) => v.item.type === "day");
					if (first?.item.type === "day")
						setVisibleMonth(first.item.day.date.slice(0, 7));
				}}
			/>
			<BalanceHold item={held} today={today} />
		</View>
	);
}

const styles = StyleSheet.create({
	fill: { flex: 1, backgroundColor: colors.bg },
	cards: { gap: space.sm },
	stale: { opacity: 0.55 },
	month: {
		paddingHorizontal: space.screen + 4,
		paddingTop: space.xxxl,
	},
	empty: {
		marginHorizontal: space.screen,
		marginTop: space.md,
		backgroundColor: colors.surface,
		borderRadius: radius.md,
	},
	count: {
		textAlign: "center",
		paddingTop: space.lg,
	},
});
