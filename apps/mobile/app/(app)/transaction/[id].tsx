import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
	BalanceAfter,
	CategoryEditor,
	MoneyInDetail,
	ThatDay,
} from "@/components/money/feed/DetailParts";
import { PaymentPurpose } from "@/components/money/PaymentPurpose";
import { OfferCard } from "@/components/money/SplitOffer";
import { TeachForm } from "@/components/money/TeachCard";
import { ContextPicker } from "@/components/today/ContextPicker";
import { SavedContext } from "@/components/today/SavedContext";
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
	Tag,
	Text,
} from "@/components/ui";
import {
	categoryLabel,
	formatMoney,
	momentChips,
	momentLine,
	purchaseWhen,
	sourceLabel,
	splitMoney,
} from "@/lib/display";
import { useFeedDetail } from "@/lib/feed";
import { moneyCopy, useCounterpartyOf, useTeach } from "@/lib/money";
import { useMoosaContext } from "@/lib/moosa-context";
import { useDoTap } from "@/lib/moosa-do";
import { sharedLines } from "@/lib/payments";
import { usePayment } from "@/lib/payments-data";
import { contextCopy } from "@/lib/purchase-context-copy";
import { HERO_HEIGHT, space } from "@/lib/theme";
import { isNotFound, usePauseFor, useTransaction } from "@/lib/transactions";

// One purchase and the day behind it: what it was, the moment it happened in,
// and what you told MoosPause if you paused on it.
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
	// #267/#270: the balance after it, its category, the day around it.
	const detail = useFeedDetail(id).data;
	const purchase = query.data;
	const pause = usePauseFor(purchase);
	// #199: who's on the other side of a bank payment, and what Moosa knows.
	const other = useCounterpartyOf(
		purchase?.source === "bank" ? purchase.id : undefined,
	).data?.counterparty;
	// #235: the same card as on Today, to answer or change what it was.
	const teach = useTeach(
		other && (other.unknown || other.label || purchase?.guessed)
			? other.key
			: undefined,
		other?.direction ?? "out",
	).data;
	const [round, setRound] = useState(0);
	const payment = usePayment(purchase?.id).data;
	const tap = useDoTap();
	const shared =
		purchase && payment?.split
			? sharedLines(payment.split, purchase.money)
			: null;
	const group = purchase?.purpose?.group;
	const [changing, setChanging] = useState(false);
	const amount = purchase ? splitMoney(purchase.money) : null;
	const chips = purchase
		? momentChips(purchase.context, purchase.occurredAt)
		: [];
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
					<Text
						variant="title"
						tone="onDark"
						accessibilityRole="header"
						numberOfLines={2}
						style={styles.title}
					>
						{purchase
							? (purchase.merchantName ?? purchase.merchantRaw)
							: "Purchase"}
					</Text>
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
					<BalanceAfter detail={detail} />
				</Hero>
			}
		>
			{purchase ? (
				<>
					<Section title="The moment">
						<Card style={styles.moment}>
							<Text variant="title">{momentLine(purchase.context)}</Text>
							{chips.length > 0 ? (
								<View style={styles.chips}>
									{chips.map((chip) => (
										<Tag key={chip} variant="soft" label={chip} />
									))}
								</View>
							) : (
								<Text variant="body" tone="muted">
									Nothing else stood out about this moment.
								</Text>
							)}
						</Card>
					</Section>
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
					{payment ? (
						<PaymentPurpose
							key={JSON.stringify(payment.purpose)}
							transactionId={purchase.id}
							detail={payment}
						/>
					) : null}
					{group ? (
						<Group>
							<GroupRow
								title={`Part of ${group.name}`}
								chevron
								onPress={() =>
									router.push({
										pathname: "/group/[id]",
										params: { id: group.id },
									})
								}
							/>
						</Group>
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
					{/* #65: only while the purchase can still take context (today
					    or yesterday); hidden while the Today placeholder shows. */}
					{purchase.contextOpen ? (
						<Section title={contextCopy.section}>
							<Card style={styles.context}>
								<ContextPicker
									transactionId={purchase.id}
									saved={purchase.purchaseContext}
									source="transaction"
								/>
							</Card>
						</Section>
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
					{teach &&
					(!purchase.guessed || changing || other?.unknown || other?.label) ? (
						<Section
							title={teach.saved ? moneyCopy.knownTitle : moneyCopy.rowAsk}
						>
							<Card style={styles.context}>
								<TeachForm
									key={round}
									ask={teach}
									canLater={false}
									onEnd={() => setRound((n) => n + 1)}
								/>
							</Card>
						</Section>
					) : null}
					<Section title="Details">
						<Card style={styles.details}>
							{detail ? (
								<CategoryEditor detail={detail} />
							) : (
								<View style={styles.pair}>
									<Text variant="label">Category</Text>
									<Text variant="body">{categoryLabel(purchase.category)}</Text>
								</View>
							)}
							{purchase.guessed ? (
								<Text
									variant="label"
									tone="muted"
									accessibilityRole={teach ? "button" : undefined}
									onPress={teach ? () => setChanging(true) : undefined}
								>
									{teach ? "Moosa's guess, tap to change" : "Moosa's guess"}
								</Text>
							) : null}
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
					{detail ? <ThatDay detail={detail} /> : null}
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
	title: { marginTop: space.xxl, marginBottom: space.sm },
	when: { marginTop: space.sm },
	moment: { gap: space.md },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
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
