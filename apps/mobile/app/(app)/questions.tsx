import type { PurchaseContextKind } from "@moosa/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, View } from "react-native";
import Animated, {
	FadeIn,
	FadeOut,
	useAnimatedStyle,
	withTiming,
} from "react-native-reanimated";
import { QuestionCard } from "@/components/deck/QuestionCard";
import {
	Deck,
	ErrorState,
	GlassSheet,
	Icon,
	Loading,
	PressScale,
	type SwipeCardHandle,
	type SwipeSide,
	Text,
} from "@/components/ui";
import {
	answered,
	choicesOf,
	type DeckChoice,
	type DeckItem,
	type DeckScope,
	deckCopy,
	EMPTY_RING,
	guessOf,
	guessWhy,
	later,
	position,
	type Ring,
	remember,
	restore,
	shownOrder,
	syncRing,
} from "@/lib/deck";
import { deckKey, useDeckItems } from "@/lib/deck-data";
import { localDate } from "@/lib/display";
import { settled, tap } from "@/lib/haptics";
import { moneyKey, useAnswer, useAnswerQuestion, useForget } from "@/lib/money";
import { timing } from "@/lib/motion";
import { useRemoveContext, useSaveContext } from "@/lib/purchase-context";
import { CONTEXT_CHOICES } from "@/lib/purchase-context-copy";
import { dayFrom, useReviewToday } from "@/lib/review";
import { useSaveSort, useSplitWords } from "@/lib/sort";
import { colors, radius, space } from "@/lib/theme";
import { dateOf } from "@/lib/week";

/** How long the receipt ("Filed as Software. Undo") stays, in ms. */
const TOAST_MS = 4000;

type Answer = {
	choice: DeckChoice | null;
	words: string | null;
	/** #317: every payment was answered on its own (already saved). */
	each?: boolean;
};
type Toast = { id: number; line: string; undo?: () => void; error?: boolean };

/**
 * The question deck (#265): every question Moosa has, one swipeable stack.
 * Right accepts Moosa's guess, left is "later" (the card goes to the back),
 * a tap opens the answers. Answers are optimistic: the card is gone the
 * moment it flies, the save runs behind, and the receipt offers Undo.
 * Params: `scope=today` holds only what still moves today's or yesterday's
 * score (Today's row).
 */
export default function Questions() {
	const params = useLocalSearchParams<{ scope?: string }>();
	const [scope, setScope] = useState<DeckScope>(
		params.scope === "today" ? "today" : "all",
	);
	const { items, pending, error, retry } = useDeckItems(scope);
	const all = useDeckItems("all");
	const client = useQueryClient();
	const answer = useAnswer();
	const answerQuestion = useAnswerQuestion();
	const forget = useForget();
	const saveContext = useSaveContext();
	const saveSort = useSaveSort();
	const splitWords = useSplitWords();
	const removeContext = useRemoveContext();

	const [ring, setRing] = useState<Ring>(EMPTY_RING);
	const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
	const [sorted, setSorted] = useState(0);
	const [open, setOpen] = useState<string | null>(null);
	// Every item ever seen, so a card stays drawable after a refetch drops it;
	// the open card keeps its copy from when it opened (#317).
	const known = useRef(new Map<string, DeckItem>());
	remember(known.current, items, open);
	const [typing, setTyping] = useState(false);
	const [returning, setReturning] = useState<{
		key: string;
		side: SwipeSide;
	} | null>(null);
	const [toast, setToast] = useState<Toast | null>(null);
	const picked = useRef(new Map<string, Answer>());
	const topRef = useRef<RefObject<SwipeCardHandle | null> | null>(null);

	const ids = useMemo(() => items.map((i) => i.id), [items]);
	useEffect(() => {
		setRing((r) => syncRing(r, ids, gone));
	}, [ids, gone]);

	useEffect(() => {
		if (!toast) return;
		const t = setTimeout(() => setToast(null), TOAST_MS);
		return () => clearTimeout(t);
	}, [toast]);

	const order = shownOrder(ring)
		.map((id) => known.current.get(id))
		.filter((x): x is DeckItem => x !== undefined);
	const at = position(ring);

	const say = (t: Omit<Toast, "id">) => {
		AccessibilityInfo.announceForAccessibility(t.line);
		setToast({ ...t, id: Date.now() });
	};

	const bringBack = (item: DeckItem) => {
		setGone((g) => {
			const next = new Set(g);
			next.delete(item.id);
			return next;
		});
		setRing((r) => restore(r, item.id));
		setReturning({ key: item.id, side: "right" });
		setSorted((n) => Math.max(0, n - 1));
	};

	const failed = (item: DeckItem) => {
		bringBack(item);
		say({ line: deckCopy.saveFailed, error: true });
	};

	const commit = (item: DeckItem, a: Answer) => {
		const label = a.choice?.label ?? null;
		const late = item.kind === "older";
		if (a.each) {
			// #317: each payment was saved on its own as it was answered.
			say({ line: "Each payment filed" });
			return;
		}
		if (item.kind === "meaning") {
			// #264: "accept" takes Moosa's offer, "fine" says it's fine. No undo.
			answerQuestion.mutate(
				{
					id: item.question.id,
					answer: a.choice?.id === "accept" ? "accept" : "fine",
				},
				{ onError: () => failed(item) },
			);
			if (label) say({ line: deckCopy.filed(label) });
			return;
		}
		if (item.kind === "who") {
			answer.mutate(
				{
					key: item.ask.key,
					direction: item.ask.direction,
					...(a.choice ? { category: a.choice.id } : {}),
					note: a.words,
				},
				{
					onSuccess: (saved) => {
						if (!label && saved.filed)
							say({
								line: deckCopy.filed(saved.filed.label),
								undo: () => undo(item),
							});
					},
					onError: () => failed(item),
				},
			);
		} else {
			saveContext.mutate(
				{
					id:
						item.kind === "day"
							? item.ask.transactionId
							: item.purchase.transactionId,
					...(a.choice ? { kind: a.choice.id as PurchaseContextKind } : {}),
					note: a.words,
					source: late ? "later" : "card",
				},
				{
					onSuccess: () => {
						if (late)
							client.invalidateQueries({ queryKey: [...moneyKey, "period"] });
					},
					onError: () => failed(item),
				},
			);
		}
		if (label)
			say({
				line: late ? deckCopy.filedLate(label) : deckCopy.filed(label),
				undo: () => undo(item),
			});
	};

	const undo = (item: DeckItem) => {
		setToast(null);
		bringBack(item);
		const onError = () => say({ line: deckCopy.undoFailed, error: true });
		if (item.kind === "who")
			forget.mutate(
				{ key: item.ask.key, direction: item.ask.direction },
				{ onError },
			);
		else if (item.kind !== "meaning")
			removeContext.mutate(
				item.kind === "day"
					? item.ask.transactionId
					: { id: item.purchase.transactionId, source: "later" },
				{
					onSuccess: () => client.invalidateQueries({ queryKey: deckKey }),
					onError,
				},
			);
	};

	const onSwipe = (item: DeckItem, side: SwipeSide) => {
		setOpen(null);
		setTyping(false);
		setReturning(null);
		if (side === "left") {
			setRing(later);
			return;
		}
		const a = picked.current.get(item.id) ?? {
			choice: guessOf(item, CONTEXT_CHOICES),
			words: null,
		};
		picked.current.delete(item.id);
		setGone((g) => new Set(g).add(item.id));
		setRing(answered);
		setSorted((n) => n + 1);
		if (ring.ids.length === 1) settled();
		else tap();
		commit(item, a);
	};

	const throwRight = (item: DeckItem, a: Answer) => {
		picked.current.set(item.id, a);
		topRef.current?.current?.fling("right");
	};

	const doneAll = ring.ids.length === 0 && !pending;
	const moreInMoney =
		scope === "today"
			? all.items.filter((i) => !gone.has(i.id) && !ids.includes(i.id)).length
			: 0;

	return (
		<GlassSheet
			variant="full"
			title={deckCopy.title}
			footer={
				<View style={styles.footer}>
					{toast ? (
						<Animated.View
							key={toast.id}
							entering={FadeIn.duration(timing.fade.duration)}
							exiting={FadeOut.duration(timing.leave.duration)}
							style={styles.toast}
						>
							<Text
								variant="body"
								tone={toast.error ? "danger" : "onDark"}
								style={styles.flex}
							>
								{toast.line}
							</Text>
							{toast.undo ? (
								<Pressable
									hitSlop={12}
									accessibilityRole="button"
									onPress={toast.undo}
								>
									<Text variant="amount" style={styles.undo}>
										{deckCopy.undo}
									</Text>
								</Pressable>
							) : null}
						</Animated.View>
					) : null}
				</View>
			}
		>
			{(close) => (
				<View style={styles.body}>
					{error && order.length === 0 ? (
						<ErrorState message={deckCopy.loadFailed} onRetry={retry} />
					) : pending && order.length === 0 ? (
						<Loading />
					) : doneAll ? (
						<Done
							scope={scope}
							sorted={sorted}
							more={moreInMoney}
							onMore={() => setScope("all")}
							onClose={() => close()}
						/>
					) : (
						<>
							<Progress at={at} sorted={sorted} scope={scope} />
							<Deck
								items={order}
								keyOf={(i) => i.id}
								enabled={!typing}
								returning={returning}
								canRight={(i) =>
									picked.current.has(i.id) ||
									guessOf(i, CONTEXT_CHOICES) !== null
								}
								onBlocked={(i) => setOpen(i.id)}
								leftLabel={() => deckCopy.later}
								rightLabel={(i) => {
									const g = guessOf(i, CONTEXT_CHOICES);
									return g ? deckCopy.yes(g.label) : undefined;
								}}
								onSwipe={onSwipe}
								renderCard={(item, card) => {
									if (card.top) topRef.current = card.ref;
									return (
										<QuestionCard
											item={item}
											top={card.top}
											choices={choicesOf(item, CONTEXT_CHOICES)}
											guess={guessOf(item, CONTEXT_CHOICES)}
											guessWhy={guessWhy(item)}
											open={open === item.id}
											onOpen={() => setOpen(item.id)}
											onTyping={setTyping}
											onPick={(choice) =>
												throwRight(item, { choice, words: null })
											}
											onWords={(words) =>
												throwRight(item, { choice: null, words })
											}
											each={{
												onLine: (id, choice) =>
													saveSort
														.mutateAsync({ id, category: choice.id })
														.then(() => true)
														.catch(() => false),
												onSplit: async (ids, words) => {
													const out = await splitWords.mutateAsync({
														ids,
														words,
													});
													// Moosa couldn't tell: the words are kept as each one's note.
													if (!out.ai)
														await Promise.all(
															ids.map((id) =>
																saveSort.mutateAsync({ id, note: words }),
															),
														).catch(() => {});
													return out;
												},
												onDone: () =>
													throwRight(item, {
														choice: null,
														words: null,
														each: true,
													}),
											}}
										/>
									);
								}}
							/>
							<Buttons
								canYes={
									order[0] ? guessOf(order[0], CONTEXT_CHOICES) !== null : false
								}
								onLater={() => topRef.current?.current?.fling("left")}
								onYes={() => {
									const top = order[0];
									if (!top) return;
									if (guessOf(top, CONTEXT_CHOICES))
										topRef.current?.current?.fling("right");
									else setOpen(top.id);
								}}
							/>
						</>
					)}
				</View>
			)}
		</GlassSheet>
	);
}

/** "2 of 7", a bar of what is sorted, and the score while it can move. */
function Progress({
	at,
	sorted,
	scope,
}: {
	at: { at: number; of: number } | null;
	sorted: number;
	scope: DeckScope;
}) {
	const left = at?.of ?? 0;
	const share = sorted + left === 0 ? 0 : sorted / (sorted + left);
	const fill = useAnimatedStyle(() => ({
		transform: [{ scaleX: withTiming(share, timing.roll) }],
	}));
	return (
		<View style={styles.progress}>
			<View style={styles.progressRow}>
				<Text variant="amount" tone="onDark" accessibilityLiveRegion="polite">
					{at ? deckCopy.step(at.at, at.of) : ""}
				</Text>
				{scope === "today" ? <DayScore /> : null}
			</View>
			<View style={styles.track}>
				<Animated.View style={[styles.fill, fill]} />
			</View>
		</View>
	);
}

/** Yesterday's (or today's) score, moving with each answer while it can. */
function DayScore() {
	const review = useReviewToday();
	const today = localDate(new Date());
	const days = (["Yesterday", "Today"] as const)
		.map((name) => ({ name, d: dayFrom(review.data, dateOf(name, today)) }))
		.filter((x) => x.d?.provisional && x.d.score !== null);
	const shown = days[0];
	if (!shown?.d || shown.d.score === null) return null;
	return (
		<View style={styles.score}>
			<Text variant="label" tone="onDarkMuted">
				{deckCopy.scoreLine(shown.name)}
			</Text>
			<Animated.Text
				key={shown.d.score}
				entering={FadeIn.duration(timing.fade.duration)}
				style={styles.scoreNumber}
			>
				{shown.d.score}
			</Animated.Text>
		</View>
	);
}

function Buttons({
	canYes,
	onLater,
	onYes,
}: {
	canYes: boolean;
	onLater: () => void;
	onYes: () => void;
}) {
	return (
		<View style={styles.buttons}>
			<View style={styles.button}>
				<PressScale
					accessibilityRole="button"
					accessibilityLabel={deckCopy.later}
					onPress={onLater}
					style={[styles.round, styles.roundLater]}
				>
					<Icon
						name="arrow.left"
						size={20}
						weight="semibold"
						color={colors.onDark}
					/>
				</PressScale>
				<Text variant="label" tone="onDarkMuted" importantForAccessibility="no">
					{deckCopy.later}
				</Text>
			</View>
			<View style={styles.button}>
				<PressScale
					accessibilityRole="button"
					accessibilityLabel={canYes ? deckCopy.accept : deckCopy.pickOne}
					onPress={onYes}
					style={[styles.round, styles.roundYes]}
				>
					<Icon
						name={canYes ? "checkmark" : "hand.tap"}
						size={22}
						weight="bold"
						color={colors.ink}
					/>
				</PressScale>
				<Text variant="label" tone="onDarkMuted" importantForAccessibility="no">
					{canYes ? deckCopy.accept : deckCopy.pickOne}
				</Text>
			</View>
		</View>
	);
}

function Done({
	scope,
	sorted,
	more,
	onMore,
	onClose,
}: {
	scope: DeckScope;
	sorted: number;
	more: number;
	onMore: () => void;
	onClose: () => void;
}) {
	return (
		<Animated.View
			entering={FadeIn.duration(timing.enter.duration)}
			style={styles.done}
		>
			<View style={styles.doneMark}>
				<Icon name="checkmark" size={28} weight="bold" color={colors.ink} />
			</View>
			<Text variant="title" tone="onDark" style={styles.center}>
				{sorted > 0 ? deckCopy.doneTitle : deckCopy.empty}
			</Text>
			{sorted > 0 ? (
				<Text variant="body" tone="onDarkMuted" style={styles.center}>
					{scope === "today" ? deckCopy.doneToday : deckCopy.doneBody}
				</Text>
			) : null}
			{more > 0 ? (
				<PressScale
					accessibilityRole="button"
					onPress={onMore}
					style={styles.more}
				>
					<Text variant="amount" tone="default">
						{deckCopy.moreInMoney(more)}
					</Text>
					<Icon
						name="chevron.right"
						size={13}
						weight="semibold"
						color={colors.text}
					/>
				</PressScale>
			) : null}
			<Pressable
				accessibilityRole="button"
				onPress={onClose}
				hitSlop={12}
				style={styles.close}
			>
				<Text variant="amount" tone="onDarkMuted">
					{deckCopy.close}
				</Text>
			</Pressable>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	body: { gap: space.xl, paddingTop: space.sm },
	flex: { flex: 1 },
	center: { textAlign: "center" },
	progress: { gap: space.sm },
	progressRow: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
	},
	track: {
		height: 4,
		borderRadius: 2,
		backgroundColor: colors.onDarkTrack,
		overflow: "hidden",
	},
	fill: {
		height: 4,
		width: "100%",
		borderRadius: 2,
		backgroundColor: colors.lilac,
		transformOrigin: "left",
	},
	score: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
	scoreNumber: {
		fontSize: 19,
		fontWeight: "600",
		color: colors.onDark,
		fontVariant: ["tabular-nums"],
	},
	buttons: {
		flexDirection: "row",
		justifyContent: "center",
		gap: space.huge,
		paddingTop: space.lg,
	},
	button: { alignItems: "center", gap: space.sm },
	round: {
		width: 60,
		height: 60,
		borderRadius: 30,
		alignItems: "center",
		justifyContent: "center",
	},
	roundLater: {
		backgroundColor: "rgba(255,255,255,0.12)",
		borderWidth: 1,
		borderColor: colors.onDarkLine,
	},
	roundYes: { backgroundColor: colors.onDark },
	footer: { minHeight: 52, justifyContent: "flex-end" },
	toast: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		paddingHorizontal: space.lg,
		paddingVertical: space.md,
		borderRadius: radius.md,
		backgroundColor: "rgba(255,255,255,0.14)",
	},
	undo: { color: colors.lilac },
	done: { alignItems: "center", gap: space.md, paddingTop: space.huge },
	doneMark: {
		width: 64,
		height: 64,
		borderRadius: 32,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.lilac,
		marginBottom: space.sm,
	},
	more: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.sm,
		marginTop: space.lg,
		paddingHorizontal: space.xl,
		minHeight: 48,
		borderRadius: radius.pill,
		backgroundColor: colors.onDark,
	},
	close: { paddingTop: space.lg },
});
