import type { MoneyQuestion, TeachAsk } from "@moosa/shared";
import { useEffect, useRef, useState } from "react";
import { StyleSheet } from "react-native";
import Animated, {
	FadeIn,
	ReduceMotion,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { useAsks, useMoneyQuestions } from "@/lib/money";
import { timing, useReduceMotion } from "@/lib/motion";
import { askId, currentAsk } from "@/lib/teach";
import { space } from "@/lib/theme";
import { QuestionCard } from "./QuestionCard";
import { TeachCard } from "./TeachCard";

// The gap under the card in the page, which closes with the card.
const ROW_GAP = space.rowGap;

/**
 * Today's "what was this?" (#199, #235): the shops, people and payments in
 * Moosa can't place yet, one card at a time, at most three. The card on
 * screen stays until its receipt is done, then folds away (its height and
 * the gap under it close, so the page moves up with it) and the next one
 * fades in.
 */
export function WhoIsThis({
	onIdle,
}: {
	/**
	 * #237: called once nothing is on screen: nothing to ask once loaded, or
	 * the last card has folded away (after its receipt or "Not now").
	 */
	onIdle?: () => void;
}) {
	const reduced = useReduceMotion();
	const query = useAsks();
	const asks = query.data ?? [];
	const questionsQuery = useMoneyQuestions();
	const questions = questionsQuery.data ?? [];
	// The card on screen, kept while its answer is saved and the list refetches.
	const [held, setHeld] = useState<TeachAsk | null>(null);
	const [heldQuestion, setHeldQuestion] = useState<MoneyQuestion | null>(null);
	const [done, setDone] = useState<string[]>([]);
	const [leaving, setLeaving] = useState(false);
	const question =
		heldQuestion ??
		(held ? null : (questions.find((q) => !done.includes(q.id)) ?? null));
	const ask = question ? null : currentAsk(asks, held, done);
	// Whatever is on screen is held from the first moment, so the refetch
	// after an answer never swaps it out under the receipt.
	useEffect(() => {
		if (question && !heldQuestion) setHeldQuestion(question);
		else if (ask && !held) setHeld(ask);
	}, [question, heldQuestion, ask, held]);

	// Folding away: the measured height closes with the opacity. With Reduce
	// Motion on it fades where it stands.
	const open = useSharedValue(1);
	const full = useSharedValue(0);
	const closing = useAnimatedStyle(() => {
		const at = open.get();
		return {
			opacity: at,
			height: reduced ? full.get() : full.get() * at,
			marginBottom: reduced ? 0 : -ROW_GAP * (1 - at),
		};
	});
	const id = question ? question.id : ask ? askId(ask) : null;
	useEffect(() => {
		if (!leaving || id === null) return;
		const config = reduced ? timing.fade : timing.easeOut;
		open.set(withTiming(0, config));
		const end = setTimeout(() => {
			setDone((d) => [...d, id]);
			setHeld(null);
			setHeldQuestion(null);
			setLeaving(false);
			open.set(1);
		}, config.duration + 50);
		return () => clearTimeout(end);
	}, [leaving, id, reduced, open]);

	const idle =
		!question && !ask && !query.isPending && !questionsQuery.isPending;
	const idleRef = useRef(onIdle);
	idleRef.current = onIdle;
	useEffect(() => {
		if (idle) idleRef.current?.();
	}, [idle]);

	if (id === null) return null;
	const all = [...new Set([...done, ...asks.map(askId)])];
	const at = done.length + 1;
	return (
		<Animated.View
			key={id}
			// The first card is simply there; one after an answer fades in.
			entering={
				done.length > 0
					? FadeIn.duration(timing.fade.duration).reduceMotion(
							ReduceMotion.Never,
						)
					: undefined
			}
			onLayout={
				leaving ? undefined : (e) => full.set(e.nativeEvent.layout.height)
			}
			style={leaving ? [styles.leaving, closing] : undefined}
		>
			{question ? (
				<QuestionCard question={question} onEnd={() => setLeaving(true)} />
			) : ask ? (
				<TeachCard
					ask={ask}
					step={{ at, of: Math.max(all.length, at) }}
					onEnd={() => setLeaving(true)}
				/>
			) : null}
		</Animated.View>
	);
}

// Clipped while its height closes.
const styles = StyleSheet.create({ leaving: { overflow: "hidden" } });
