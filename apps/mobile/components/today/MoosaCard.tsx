import { useRouter } from "expo-router";
import {
	type ReactNode,
	useCallback,
	useEffect,
	useReducer,
	useRef,
	useState,
} from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { Card, Icon, Logo, PressScale, Text } from "@/components/ui";
import { RevealText } from "@/components/ui/RevealText";
import {
	useAnswerStep,
	useCommitmentState,
	useFollowupActions,
} from "@/lib/commitments";
import { formatMoney } from "@/lib/display";
import { relativeTime, useInboxId, useMoosaInbox } from "@/lib/moosa";
import { moosaCardStep, NEW_CARD } from "@/lib/moosa-card";
import { openMoosa } from "@/lib/moosa-context";
import { fadeIn, timing } from "@/lib/motion";
import { colors, radius, space } from "@/lib/theme";
import { isFresh } from "@/lib/today-flow";
import {
	CommittedLine,
	FollowupCard,
	StepCard,
	type StepPhase,
} from "./StepCard";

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
 * Moosa's one line on Today (#237, #266). First the follow-up on a step
 * the user ticked for this day; then a fresh message from Moosa (a nudge
 * with its alternative, or something it noticed); else the day's step, to
 * answer with "I'll try it" or "Not for me". With none there is nothing:
 * Moosa never fills the place with a line that would fit anyone.
 */
export function MoosaCard({
	step,
	date,
	dayWord,
}: {
	step: { label: string; text: string } | null;
	/** The reviewed day on screen; null for an older day (no step, no loop). */
	date: string | null;
	/** "Yesterday", "Today", or the day's name. */
	dayWord: string;
}) {
	const inbox = useInboxId().data;
	const state = useCommitmentState(date ?? undefined);
	const answer = useAnswerStep(date ?? undefined);
	const { said, close } = useFollowupActions(date ?? undefined);
	// The card plays its answer out before what replaces it comes. The run
	// lives here: the card remounts when it moves out of the inbox fallback.
	const [phase, setPhase] = useState<StepPhase>("ask");
	const acting = phase !== "ask";
	const done = useCallback(() => setPhase("ask"), []);
	const followup = state.data?.followup ?? null;
	if (followup)
		return (
			<FollowupCard
				key={followup.id}
				followup={followup}
				dayWord={dayWord}
				onSaid={(v) => said.mutate({ id: followup.id, said: v })}
				onClose={() => close.mutate(followup.id)}
			/>
		);
	let own: ReactNode = null;
	if (step && date && (state.isSuccess || state.isError)) {
		const answered = state.data?.answer ?? null;
		if (acting || (answered === null && !state.data?.skip))
			own = (
				<StepCard
					label={step.label}
					text={step.text}
					phase={phase}
					onPhase={setPhase}
					onTry={() => {
						answer.mutate({ answer: "try", sourceDate: date, text: step.text });
					}}
					onDecline={(reason) => {
						answer.mutate({
							answer: "not_for_me",
							sourceDate: date,
							text: step.text,
							...(reason && { reason }),
						});
					}}
					onDone={done}
				/>
			);
		else if (answered === "try")
			own = (
				<CommittedLine
					when={step.label
						.replace(/^For /, "")
						.replace(/^./, (c) => c.toUpperCase())}
					text={step.text}
				/>
			);
	}
	if (acting) return own;
	return inbox ? <Inbox inbox={inbox} fallback={own} /> : own;
}

const styles = StyleSheet.create({
	card: { gap: space.sm },
	gone: { opacity: 0 },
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
