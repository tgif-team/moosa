import type { SplitOffer as Offer } from "@moosa/shared";
import { Pressable, StyleSheet, View } from "react-native";
import { Button, Card, Text } from "@/components/ui";
import { useDoTap } from "@/lib/moosa-do";
import { offerLines } from "@/lib/payments";
import { useSplitOffers } from "@/lib/payments-data";
import { space } from "@/lib/theme";

export function OfferCard({ offer }: { offer: Offer }) {
	const tap = useDoTap();
	const l = offerLines(offer);
	return (
		<Card style={styles.card}>
			<View style={styles.top}>
				<Text variant="title" style={styles.shrink}>
					{l.title}
				</Text>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Not a split"
					accessibilityState={{ disabled: tap.busy !== null }}
					disabled={tap.busy !== null}
					hitSlop={8}
					onPress={() =>
						tap.run("no", {
							type: "payment_set",
							side: "in",
							id: offer.moneyInId,
							noSplit: true,
						})
					}
					style={({ pressed }) => [styles.corner, pressed && styles.pressed]}
				>
					<Text variant="amount" tone="muted">
						Not a split
					</Text>
				</Pressable>
			</View>
			<Text variant="body">{l.line}</Text>
			{l.hint ? (
				<Text variant="label" tone="muted">
					{l.hint}
				</Text>
			) : null}
			{tap.failed ? (
				<Text variant="label" tone="danger">
					{tap.failed}
				</Text>
			) : null}
			<Button
				label={l.button}
				loading={tap.busy === "split"}
				disabled={tap.busy !== null}
				onPress={() =>
					tap.run("split", {
						type: "split",
						transactionId: offer.transactionId,
						moneyInId: offer.moneyInId,
						amount: null,
					})
				}
			/>
		</Card>
	);
}

export function SplitOffer() {
	const offer = useSplitOffers().data?.[0];
	if (!offer) return null;
	return <OfferCard key={offer.moneyInId} offer={offer} />;
}

const styles = StyleSheet.create({
	card: { gap: space.md },
	top: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
		gap: space.md,
	},
	shrink: { flexShrink: 1 },
	corner: { minHeight: 44, justifyContent: "center" },
	pressed: { opacity: 0.6 },
});
