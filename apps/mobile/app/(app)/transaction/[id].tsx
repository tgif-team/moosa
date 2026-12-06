import { useLocalSearchParams, useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import {
	BalanceAfter,
	HeroTitle,
	MoneyInDetail,
} from "@/components/money/feed/DetailParts";
import { OfferCard } from "@/components/money/SplitOffer";
import { GoingOn } from "@/components/money/sort/GoingOn";
import { HistoryCard } from "@/components/money/sort/HistoryCard";
import { WhatWasIt } from "@/components/money/sort/WhatWasIt";
import { SavedContext } from "@/components/today/SavedContext";
import {
	BackButton,
	BigNumber,
	Card,
	Empty,
	ErrorState,
	Hero,
	Screen,
	Section,
	Text,
} from "@/components/ui";
import {
	formatMoney,
	purchaseWhen,
	sourceLabel,
	splitMoney,
} from "@/lib/display";
import { useFeedDetail, useSeenItem } from "@/lib/feed";
import { useMoosaContext } from "@/lib/moosa-context";
import { useDoTap } from "@/lib/moosa-do";
import { sharedLines } from "@/lib/payments";
import { usePayment } from "@/lib/payments-data";
import { contextCopy } from "@/lib/purchase-context-copy";
import { HERO_HEIGHT, space } from "@/lib/theme";
import { isNotFound, usePauseFor, useTransaction } from "@/lib/transactions";

// One purchase (#317): what it was (one card, every tap saved), what was
// going on, and everything with that shop or person, all time.
export default function TransactionOrMoneyIn() {
	const { id } = useLocalSearchParams<{ id: string }>();
	// #267: the feed opens money in here too; it has no purchase behind it.
	const detail = useFeedDetail(id).data;
	if (detail?.item.kind === "in") return <MoneyInDetail id={id} />;
	return <TransactionDetail id={id} />;
}

function TransactionDetail({ id }: { id: string }) {
	const router = useRouter();
	const query = useTransaction(id);
	const detail = useFeedDetail(id).data;
	const seen = useSeenItem(id);
	const item = detail?.item ?? seen;
	const purchase = query.data;
	const pause = usePauseFor(purchase);
	const payment = usePayment(purchase?.id).data;
	const tap = useDoTap();
	const shared =
		purchase && payment?.split
			? sharedLines(payment.split, purchase.money)
			: null;
	const amount = purchase ? splitMoney(purchase.money) : null;
	const source = purchase ? sourceLabel(purchase.source) : null;
	// With nothing to show, a tall hero would look like a loaded screen.
	const failed = !purchase && query.isError;
	// Moosa, opened from here, is about this purchase (#236).
	useMoosaContext(
		purchase
			? {
					screen: "purchase",
					label: `${purchase.merchantName ?? purchase.merchantRaw}, ${formatMoney(purchase.money)}`,
					transactionId: purchase.id,
				}
			: null,
	);

	return (
		<Screen
			keyboard
			tabBar={false}
			hero={
				<Hero height={HERO_HEIGHT * (failed ? 0.3 : 0.6)}>
					<BackButton onDark />
					<HeroTitle item={item}>
						{purchase
							? (purchase.merchantName ?? purchase.merchantRaw)
							: "Purchase"}
					</HeroTitle>
					{amount ? (
						<BigNumber value={amount.value} unit={amount.unit} onDark />
					) : query.isPending ? (
						<BigNumber value="" onDark loading />
					) : null}
					{purchase?.paid ? (
						<Text variant="body" tone="onDarkMuted">
							{`of ${formatMoney(purchase.paid)}`}
						</Text>
					) : null}
					{purchase ? (
						<Text variant="body" tone="onDarkMuted" style={styles.when}>
							{purchaseWhen(purchase.occurredAt, purchase.context)}
						</Text>
					) : null}
					{/* The day around it, small: the history below is the main list. */}
					{detail?.dayLine ? (
						<Text variant="label" tone="onDarkMuted" numberOfLines={2}>
							{detail.dayLine}
						</Text>
					) : null}
					<BalanceAfter detail={detail} />
				</Hero>
			}
		>
			{purchase ? (
				<>
					{payment && detail ? (
						<WhatWasIt
							key={purchase.id}
							transactionId={purchase.id}
							title={detail.item.title}
							person={detail.item.person}
							category={detail.item.category}
							guessed={purchase.guessed ?? false}
							payment={payment}
						/>
					) : (
						<Card variant="alt" style={styles.placeholderTall} />
					)}
					{payment?.split && shared ? (
						<Section title="Shared">
							<Card style={styles.context}>
								<Text variant="title">{shared.head}</Text>
								{payment.split.others.map((o, i) => (
									<View key={o.splitId} style={styles.row}>
										<Text variant="body" style={styles.flex}>
											{shared.rows[i]}
										</Text>
										<Pressable
											accessibilityRole="button"
											accessibilityLabel={`Undo: ${shared.rows[i]}`}
											accessibilityState={{ disabled: tap.busy !== null }}
											disabled={tap.busy !== null}
											hitSlop={12}
											onPress={() =>
												tap.run(o.splitId, {
													type: "split_remove",
													splitId: o.splitId,
												})
											}
											style={({ pressed }) => [
												styles.undo,
												pressed && styles.pressed,
											]}
										>
											<Text
												variant="amount"
												tone={tap.busy === o.splitId ? "muted" : undefined}
												style={styles.undoText}
											>
												Undo
											</Text>
										</Pressable>
									</View>
								))}
								{tap.failed ? (
									<Text variant="label" tone="danger">
										{tap.failed}
									</Text>
								) : null}
							</Card>
						</Section>
					) : null}
					{payment?.offer ? (
						<OfferCard key={payment.offer.moneyInId} offer={payment.offer} />
					) : null}
					{/* #65: only while the purchase can still take context (today
					    or yesterday). */}
					{purchase.contextOpen ? (
						<GoingOn
							transactionId={purchase.id}
							saved={purchase.purchaseContext}
						/>
					) : purchase.contextRemovable && purchase.purchaseContext ? (
						<Section title={contextCopy.section}>
							<Card style={styles.context}>
								<SavedContext
									transactionId={purchase.id}
									saved={purchase.purchaseContext}
								/>
							</Card>
						</Section>
					) : null}
					{pause?.reflection ? (
						<Section title="Your pause">
							<Card variant="highlight" style={styles.pause}>
								<View style={styles.pair}>
									<Text variant="caption" tone="default">
										MoosPause asked
									</Text>
									<Text variant="body">{pause.question}</Text>
								</View>
								<View style={styles.pair}>
									<Text variant="caption" tone="default">
										You wrote
									</Text>
									<Text variant="title">{pause.reflection.reason}</Text>
								</View>
								<Text variant="body">
									{`You paused on ${pause.site}, then went ahead.`}
								</Text>
							</Card>
						</Section>
					) : null}
					<HistoryCard counterparty={item?.key ?? null} current={purchase.id} />
					{source ||
					(purchase.merchantName &&
						purchase.merchantName !== purchase.merchantRaw) ? (
						<Section title="Details">
							<Card style={styles.details}>
								{source ? (
									<View style={styles.pair}>
										<Text variant="label">Added from</Text>
										<Text variant="body">{source}</Text>
									</View>
								) : null}
								{purchase.merchantName &&
								purchase.merchantName !== purchase.merchantRaw ? (
									<View style={styles.pair}>
										<Text variant="label">On the statement</Text>
										<Text variant="body">{purchase.merchantRaw}</Text>
									</View>
								) : null}
							</Card>
						</Section>
					) : null}
				</>
			) : query.isError ? (
				isNotFound(query.error) ? (
					<Empty
						title="This purchase isn't here any more."
						action={{
							label: "Back to Today",
							onPress: () => router.replace("/"),
						}}
					/>
				) : (
					<ErrorState
						message="Moosa couldn't load this purchase. Check your connection and try again."
						onRetry={() => query.refetch()}
						retrying={query.isFetching}
					/>
				)
			) : (
				<>
					<Card variant="alt" style={styles.placeholderTall} />
					<Card variant="alt" style={styles.placeholderShort} />
					<Card variant="alt" style={styles.placeholderShort} />
				</>
			)}
		</Screen>
	);
}

const styles = StyleSheet.create({
	when: { marginTop: space.sm },
	pause: { gap: space.lg },
	context: { gap: space.md },
	details: { gap: space.lg },
	pair: { gap: space.xs },
	row: { flexDirection: "row", alignItems: "center", gap: space.md },
	flex: { flex: 1 },
	undo: { minHeight: 44, justifyContent: "center" },
	undoText: { textDecorationLine: "underline" },
	pressed: { opacity: 0.6 },
	placeholderTall: { height: 120, marginTop: space.xl },
	placeholderShort: { height: 56 },
});
