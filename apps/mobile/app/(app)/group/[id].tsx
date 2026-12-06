import { useLocalSearchParams, useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import {
	BackButton,
	BigNumber,
	Card,
	Empty,
	ErrorState,
	Group,
	GroupRow,
	Hero,
	Screen,
	Section,
	Text,
} from "@/components/ui";
import { formatDate, formatMoney, localDate, splitMoney } from "@/lib/display";
import { useMoosaContext } from "@/lib/moosa-context";
import { useGroup } from "@/lib/payments-data";
import { HERO_HEIGHT, space } from "@/lib/theme";
import { isNotFound } from "@/lib/transactions";

const day = (iso: string) => formatDate(localDate(new Date(iso)));

export default function GroupDetail() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const query = useGroup(id);
	const group = query.data;
	const total = group?.totals[0];
	const amount = total ? splitMoney(total) : null;
	const payments = [...(group?.payments ?? [])].sort((a, b) =>
		b.occurredAt.localeCompare(a.occurredAt),
	);
	const failed = !group && query.isError;
	useMoosaContext(group ? { screen: "money", label: group.name } : null);

	return (
		<Screen
			tabBar={false}
			hero={
				<Hero height={HERO_HEIGHT * (failed ? 0.3 : 0.6)}>
					<BackButton onDark />
					<Text
						variant="title"
						tone="onDark"
						accessibilityRole="header"
						numberOfLines={2}
						style={styles.title}
					>
						{group?.name ?? "Trip or event"}
					</Text>
					{amount ? (
						<BigNumber value={amount.value} unit={amount.unit} onDark />
					) : query.isPending ? (
						<BigNumber value="" onDark loading />
					) : null}
					{group?.totals.slice(1).map((m) => (
						<Text key={m.currency} variant="body" tone="onDarkMuted">
							{formatMoney(m)}
						</Text>
					))}
					{group ? (
						<Text variant="body" tone="onDarkMuted" style={styles.count}>
							{`${group.count} ${group.count === 1 ? "payment" : "payments"}`}
						</Text>
					) : null}
				</Hero>
			}
		>
			{group ? (
				<>
					{payments.length > 0 ? (
						<Section title="Payments">
							<Group>
								{payments.map((p) => (
									<GroupRow
										key={p.transactionId}
										title={p.name}
										detail={day(p.occurredAt)}
										trailing={
											<Text variant="amount">{formatMoney(p.money)}</Text>
										}
										chevron
										onPress={() =>
											router.push({
												pathname: "/transaction/[id]",
												params: { id: p.transactionId },
											})
										}
									/>
								))}
							</Group>
						</Section>
					) : null}
					{group.moneyIn.length > 0 ? (
						<Section title="Money in">
							<Group>
								{group.moneyIn.map((m) => (
									<GroupRow
										key={m.id}
										title={m.name}
										detail={day(m.occurredAt)}
										trailing={
											<Text variant="amount">{formatMoney(m.money)}</Text>
										}
									/>
								))}
							</Group>
						</Section>
					) : null}
				</>
			) : query.isError ? (
				isNotFound(query.error) ? (
					<Empty
						title="This trip or event isn't here any more."
						action={{
							label: "Back",
							onPress: () =>
								router.canGoBack() ? router.back() : router.replace("/"),
						}}
					/>
				) : (
					<ErrorState
						message="Moosa couldn't load this. Check your connection and try again."
						onRetry={() => query.refetch()}
						retrying={query.isFetching}
					/>
				)
			) : (
				<View style={styles.placeholders}>
					<Card variant="alt" style={styles.placeholder} />
					<Card variant="alt" style={styles.placeholder} />
				</View>
			)}
		</Screen>
	);
}

const styles = StyleSheet.create({
	title: { marginTop: space.xxl, marginBottom: space.sm },
	count: { marginTop: space.sm },
	placeholders: { marginTop: space.xl, gap: space.rowGap },
	placeholder: { height: 56 },
});
