import { useRouter } from "expo-router";
import { type ReactNode, useEffect, useReducer, useRef } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { Card, Icon, Logo, PressScale, Text } from "@/components/ui";
import { RevealText } from "@/components/ui/RevealText";
import { formatMoney } from "@/lib/display";
import { relativeTime, useInboxId, useMoosaInbox } from "@/lib/moosa";
import { moosaCardStep, NEW_CARD } from "@/lib/moosa-card";
import { openMoosa } from "@/lib/moosa-context";
import { fadeIn, timing } from "@/lib/motion";
import { colors, radius, space } from "@/lib/theme";
import { isFresh } from "@/lib/today-flow";

function Inbox({ inbox, fallback }: { inbox: string; fallback: ReactNode }) {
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
	// Dismissed: the card leaves, and the next one, if any, comes.
	const closing = !state.open;
	useEffect(() => {
		if (!closing) return;
		const done = setTimeout(
			() => dispatch({ type: "closed", latest: latestRef.current }),
			timing.fade.duration,
		);
		return () => clearTimeout(done);
	}, [closing]);
	const shown = state.shown;
	// An old message is no longer Moosa's word for today: the step is.
	if (!shown || !(shown.live || isFresh(shown.message.createdAt)))
		return <>{fallback}</>;
	const { message, live } = shown;
	const noticed = message.kind === "noticed";
	const option = message.option;
	return (
		<Animated.View
			key={message.id}
			entering={fadeIn}
			style={closing ? styles.gone : null}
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
		</Animated.View>
	);
}

/**
 * Moosa's one line on Today (#237): a fresh message from Moosa (a nudge
 * with its alternative, or something it noticed) when there is one, else
 * the day's step. With neither there is nothing: Moosa never fills the
 * place with a line that would fit anyone.
 */
export function MoosaCard({
	step,
}: {
	step: { label: string; text: string } | null;
}) {
	const inbox = useInboxId().data;
	const fallback = step ? <MoosaStep step={step} /> : null;
	return inbox ? <Inbox inbox={inbox} fallback={fallback} /> : fallback;
}

function MoosaStep({ step }: { step: { label: string; text: string } }) {
	return (
		<Card
			variant="highlight"
			style={styles.card}
			accessible
			accessibilityLabel={`Moosa, ${step.label.toLowerCase()}: ${step.text}`}
		>
			<View style={styles.header}>
				<Logo variant="mark" size={20} />
				<Text variant="label" style={styles.label}>
					Moosa, {step.label.toLowerCase()}
				</Text>
			</View>
			<Text variant="body" style={styles.step}>
				{step.text}
			</Text>
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.sm },
	gone: { opacity: 0 },
	step: { fontSize: 16, lineHeight: 22, fontWeight: "500" },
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
