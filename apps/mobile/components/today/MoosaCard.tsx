import { useRouter } from "expo-router";
import { useEffect, useReducer, useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Card, Icon, Logo, PressScale, Text, Unfold } from "@/components/ui";
import { RevealText } from "@/components/ui/RevealText";
import { formatMoney } from "@/lib/display";
import { relativeTime, useInboxId, useMoosaInbox } from "@/lib/moosa";
import { moosaCardStep, NEW_CARD } from "@/lib/moosa-card";
import { openMoosa } from "@/lib/moosa-context";
import { colors, radius, space } from "@/lib/theme";

function Inbox({ inbox }: { inbox: string }) {
	const router = useRouter();
	const latest = useMoosaInbox(inbox);
	const [state, dispatch] = useReducer(moosaCardStep, NEW_CARD);
	const latestRef = useRef(latest);
	latestRef.current = latest;
	const latestId = latest?.message.id ?? null;
	useEffect(() => {
		dispatch({
			type: "latest",
			latest: latestId ? latestRef.current : null,
		});
	}, [latestId]);
	const shown = state.shown;
	if (!shown) return null;
	const { message, live } = shown;
	const noticed = message.kind === "noticed";
	const option = message.option;
	return (
		<Unfold
			key={message.id}
			open={state.open}
			gap={space.rowGap}
			onClosed={() => dispatch({ type: "closed", latest: latestRef.current })}
		>
			<PressScale
				accessibilityRole="button"
				accessibilityLabel={
					noticed ? "Open what Moosa knows about you" : "Open Moosa"
				}
				accessibilityActions={[{ name: "dismiss", label: "Dismiss" }]}
				onAccessibilityAction={(e) => {
					if (e.nativeEvent.actionName === "dismiss")
						dispatch({ type: "dismiss" });
				}}
				onPress={() => (noticed ? router.push("/knows") : openMoosa())}
			>
				<Card variant="highlight" style={styles.card}>
					<View style={styles.header}>
						<Logo variant="mark" size={20} />
						<Text variant="label" style={styles.label}>
							Moosa, {relativeTime(message.createdAt)}
						</Text>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Dismiss"
							hitSlop={12}
							style={styles.dismiss}
							onPress={() => dispatch({ type: "dismiss" })}
						>
							<Icon name="xmark" size={16} />
						</Pressable>
					</View>
					<RevealText text={message.body} reveal={live} />
					{message.goalWords ? (
						<Text variant="caption">“{message.goalWords}”</Text>
					) : null}
					{message.evidence ? (
						<Text variant="caption">{message.evidence}</Text>
					) : null}
					{option ? (
						<View
							accessible
							accessibilityLabel={option.line}
							style={styles.option}
						>
							<View style={styles.optionTop}>
								<Text variant="body" style={styles.label}>
									{option.name}
								</Text>
								<Text variant="body">{formatMoney(option.price)}</Text>
							</View>
							<View style={styles.optionTop}>
								<Text variant="caption" style={styles.label}>
									{option.walkMinutes} min walk
								</Text>
								<Icon name="chevron.right" size={14} />
							</View>
						</View>
					) : null}
				</Card>
			</PressScale>
		</Unfold>
	);
}

export function MoosaCard() {
	const inbox = useInboxId().data;
	return inbox ? <Inbox inbox={inbox} /> : null;
}

const styles = StyleSheet.create({
	card: { gap: space.sm },
	header: { flexDirection: "row", alignItems: "center", gap: space.sm },
	label: { flex: 1 },
	dismiss: {
		alignItems: "center",
		justifyContent: "center",
		padding: space.sm,
	},
	option: {
		backgroundColor: colors.surface,
		borderRadius: radius.sm,
		padding: space.md,
		gap: space.xs,
	},
	optionTop: { flexDirection: "row", alignItems: "center", gap: space.sm },
});
