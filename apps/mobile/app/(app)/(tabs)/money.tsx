import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { parseResponse } from "hono/client";
import { StyleSheet, View } from "react-native";
import { ProfileButton } from "@/components/settings/ProfileButton";
import {
	BigNumber,
	Empty,
	ErrorState,
	Hero,
	ListRow,
	Logo,
	Screen,
	Section,
	Text,
} from "@/components/ui";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import {
	categoryLabel,
	formatDate,
	formatTime,
	localDate,
	previousDate,
	splitMoney,
	sumMoney,
} from "@/lib/display";
import { HERO_HEIGHT, space } from "@/lib/theme";
import { transactionsKey } from "@/lib/transactions";

// The Money tab (#236 shell). A plain list of the last two weeks of
// purchases, newest first, grouped by day; #238 replaces the body with the
// real history (any period, a month view). The header is the tabs' own.

const DAYS = 14;

export default function Money() {
	const router = useRouter();
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	const query = useQuery({
		queryKey: [...transactionsKey, userId, "list"],
		queryFn: () => parseResponse(api.api.transactions.$get({ query: {} })),
		enabled: userId !== undefined,
	});
	const today = localDate(new Date());
	let from = today;
	for (let i = 1; i < DAYS; i++) from = previousDate(from);
	let weekFrom = today;
	for (let i = 1; i < 7; i++) weekFrom = previousDate(weekFrom);

	const recent = (query.data ?? [])
		.filter((t) => localDate(new Date(t.occurredAt)) >= from)
		.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
	const week = sumMoney(
		recent
			.filter((t) => localDate(new Date(t.occurredAt)) >= weekFrom)
			.map((t) => t.money),
	);
	const days = new Map<string, typeof recent>();
	for (const t of recent) {
		const d = localDate(new Date(t.occurredAt));
		days.set(d, [...(days.get(d) ?? []), t]);
	}
	const total = week ? splitMoney(week) : null;

	return (
		<Screen
			refresh={{
				refreshing: query.isRefetching,
				onRefresh: () => query.refetch(),
			}}
			hero={
				<Hero height={HERO_HEIGHT / 2}>
					<View style={styles.top}>
						<Logo onDark size={28} />
						<ProfileButton />
					</View>
					<View style={styles.count}>
						<BigNumber
							value={total?.value ?? (query.isPending ? "" : "0")}
							unit={total?.unit}
							onDark
							loading={query.isPending}
						/>
					</View>
					<Text variant="body" tone="onDarkMuted">
						Spent in the last 7 days.
					</Text>
				</Hero>
			}
		>
			{query.isError ? (
				<ErrorState
					message="Your purchases couldn't load. Check your connection and try again."
					onRetry={() => query.refetch()}
					retrying={query.isFetching}
				/>
			) : null}
			{query.isSuccess && recent.length === 0 ? (
				<Empty title="No purchases in the last two weeks." />
			) : null}
			{[...days].map(([date, list]) => (
				<Section
					key={date}
					title={
						date === today
							? "Today"
							: date === previousDate(today)
								? "Yesterday"
								: formatDate(date)
					}
				>
					{list.map((t) => (
						<ListRow
							key={t.id}
							title={t.merchantName ?? t.merchantRaw}
							subtitle={`${categoryLabel(t.category)} · ${formatTime(t.occurredAt)}`}
							money={t.money}
							onPress={() =>
								router.push({
									pathname: "/transaction/[id]",
									params: { id: t.id },
								})
							}
						/>
					))}
				</Section>
			))}
		</Screen>
	);
}

const styles = StyleSheet.create({
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
	},
	count: { marginTop: space.xxl, marginBottom: space.xs },
});
