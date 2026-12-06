import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeIn, LinearTransition } from "react-native-reanimated";
import { BigNumber, Icon, OnDark, PressScale, Text } from "@/components/ui";
import {
	amountOf,
	captionOf,
	type DeckChoice,
	type DeckItem,
	deckCopy,
	nameOf,
	PAYMENTS_SHOWN,
	paymentLines,
	questionOf,
	singleWhen,
} from "@/lib/deck";
import { splitMoney } from "@/lib/display";
import { tap } from "@/lib/haptics";
import { timing, useReduceMotion } from "@/lib/motion";
import { lineChoices, sortCopy } from "@/lib/sort-core";
import { colors, radius, space, type } from "@/lib/theme";
import { askReasonLine, askReasonsOf } from "@/lib/today-copy";
import { EachPayment, type EachPaymentProps } from "./EachPayment";

export type QuestionCardProps = {
	item: DeckItem;
	/** The answers first offered and the rest ("Something else"). */
	choices: { shown: DeckChoice[]; more: DeckChoice[] };
	guess: DeckChoice | null;
	guessWhy: string | null;
	/** The answers are open (a tap on the card opened them). */
	open: boolean;
	onOpen: () => void;
	onPick: (choice: DeckChoice) => void;
	onWords: (words: string) => void;
	/** Typing: the deck stops taking swipes. */
	onTyping: (typing: boolean) => void;
	/** Under the top card: drawn, never touched. */
	top: boolean;
	/**
	 * #317: answer each payment of a merged "Who's this?" card on its own.
	 * Without it the card works as before (one answer for all).
	 */
	each?: Pick<EachPaymentProps, "onLine" | "onSplit" | "onDone">;
};

const grow = LinearTransition.duration(timing.enter.duration).easing(
	timing.enter.easing,
);

/**
 * One question in the deck (#265): who or what, how much, when (every
 * payment of a merged card), and Moosa's guess, which a right swipe
 * accepts. A tap opens the answers in place; picking one throws the card.
 */
export function QuestionCard({
	item,
	choices,
	guess,
	guessWhy,
	open,
	onOpen,
	onPick,
	onWords,
	onTyping,
	top,
	each,
}: QuestionCardProps) {
	const reduced = useReduceMotion();
	const [more, setMore] = useState(false);
	const [eachMode, setEachMode] = useState(false);
	const [allPayments, setAllPayments] = useState(false);
	const [words, setWords] = useState("");
	const money = splitMoney(amountOf(item));
	const payments = paymentLines(item);
	const shownPayments = allPayments
		? payments
		: payments.slice(0, PAYMENTS_SHOWN);
	const hidden = payments.length - shownPayments.length;
	const when = singleWhen(item);
	const question = questionOf(item);
	const caption = captionOf(item);
	const layout = reduced ? undefined : grow;
	const list = more ? [...choices.shown, ...choices.more] : choices.shown;
	const canEach =
		each !== undefined &&
		item.kind === "who" &&
		item.ask.direction === "out" &&
		payments.length > 1 &&
		payments.every((p) => p.txId);
	const splitting = canEach && eachMode && open;
	const person = item.kind === "who" && item.ask.subject === "person";

	// A white card on dark glass: its text draws in ink (see OnDark).
	return (
		<OnDark.Provider value={false}>
			<Animated.View layout={layout} style={styles.card}>
				<Pressable
					disabled={!top || open}
					onPress={() => {
						tap();
						onOpen();
					}}
					accessibilityRole="button"
					accessibilityHint={open ? undefined : deckCopy.tapToAnswer}
					style={styles.head}
				>
					<View style={styles.row}>
						<Text variant="caption" tone="muted" style={styles.flex}>
							{caption}
						</Text>
						{when ? (
							<Text variant="label" tone="faint">
								{when}
							</Text>
						) : null}
					</View>
					<View style={styles.what}>
						<Text variant="title" numberOfLines={2} style={styles.name}>
							{nameOf(item)}
						</Text>
						<BigNumber value={money.value} unit={money.unit} size="figure" />
					</View>
					{question !== caption ? (
						<Text variant="body" style={styles.question}>
							{question}
						</Text>
					) : null}
					{item.kind === "day" ? (
						<Text variant="label">{askReasonLine(askReasonsOf(item.ask))}</Text>
					) : null}
					{item.kind === "older" && item.purchase.reason ? (
						<Text variant="label">{item.purchase.reason}</Text>
					) : null}
					{payments.length > 0 && !splitting ? (
						<View style={styles.payments}>
							{shownPayments.map((p) => (
								<View key={p.id} style={styles.payment}>
									<Text variant="label" tone="muted" style={styles.flex}>
										{p.when}
									</Text>
									<Text variant="label" tone="default" style={styles.tabular}>
										{p.amount}
									</Text>
								</View>
							))}
							{hidden > 0 ? (
								<Pressable
									hitSlop={8}
									onPress={() => setAllPayments(true)}
									accessibilityRole="button"
								>
									<Text variant="label" style={styles.link}>
										{deckCopy.paymentsMore(hidden)}
									</Text>
								</Pressable>
							) : null}
						</View>
					) : null}
					{guess && !open ? (
						<View style={styles.guess}>
							<Icon name="sparkles" size={13} color={colors.violet} />
							<Text variant="amount" style={styles.guessLabel}>
								{guess.label}
							</Text>
							{guessWhy ? (
								<Text
									variant="label"
									tone="muted"
									numberOfLines={1}
									style={styles.flex}
								>
									{guessWhy}
								</Text>
							) : null}
						</View>
					) : null}
					{!open && top ? (
						<Text variant="label" tone="faint" style={styles.hint}>
							{deckCopy.tapToAnswer}
						</Text>
					) : null}
				</Pressable>
				{open ? (
					<Animated.View
						entering={
							reduced ? undefined : FadeIn.duration(timing.fade.duration)
						}
						style={styles.answers}
					>
						{canEach ? (
							<Pressable
								hitSlop={8}
								accessibilityRole="button"
								onPress={() => {
									tap();
									setEachMode((x) => !x);
								}}
								style={styles.toggle}
							>
								<Icon
									name={eachMode ? "square.stack" : "list.bullet"}
									size={13}
									color={colors.violet}
								/>
								<Text variant="label" style={styles.link}>
									{eachMode ? sortCopy.sameForAll : sortCopy.differentEach}
								</Text>
							</Pressable>
						) : null}
						{splitting && each ? (
							<EachPayment
								lines={payments}
								choices={lineChoices(
									[...choices.shown, ...choices.more],
									person,
								)}
								onLine={each.onLine}
								onSplit={each.onSplit}
								onDone={each.onDone}
								onTyping={onTyping}
							/>
						) : (
							<>
								<View style={styles.chips}>
									{list.map((c) => {
										const isGuess = guess?.id === c.id;
										return (
											<PressScale
												key={c.id}
												accessibilityRole="button"
												accessibilityLabel={c.label}
												onPress={() => onPick(c)}
												style={[styles.chip, isGuess && styles.chipGuess]}
											>
												<Text
													variant="amount"
													tone={isGuess ? "onDark" : "default"}
												>
													{c.label}
												</Text>
											</PressScale>
										);
									})}
									{choices.more.length > 0 && !more ? (
										<PressScale
											accessibilityRole="button"
											onPress={() => setMore(true)}
											style={[styles.chip, styles.chipQuiet]}
										>
											<Text variant="amount" tone="muted">
												{deckCopy.somethingElse}
											</Text>
										</PressScale>
									) : null}
								</View>
								<View style={styles.words}>
									<TextInput
										value={words}
										onChangeText={setWords}
										placeholder={deckCopy.wordsPlaceholder}
										placeholderTextColor={colors.textFaint}
										maxLength={280}
										returnKeyType="done"
										onFocus={() => onTyping(true)}
										onBlur={() => onTyping(false)}
										onSubmitEditing={() => {
											if (words.trim()) onWords(words.trim());
										}}
										style={styles.input}
									/>
									{words.trim() ? (
										<PressScale
											accessibilityRole="button"
											accessibilityLabel={deckCopy.send}
											onPress={() => onWords(words.trim())}
											style={styles.send}
										>
											<Icon
												name="arrow.up"
												size={16}
												weight="bold"
												color={colors.onDark}
											/>
										</PressScale>
									) : null}
								</View>
							</>
						)}
					</Animated.View>
				) : null}
			</Animated.View>
		</OnDark.Provider>
	);
}

const styles = StyleSheet.create({
	card: {
		backgroundColor: colors.surface,
		borderRadius: radius.lg,
		padding: space.xl,
		gap: space.lg,
		shadowColor: colors.ink,
		shadowOpacity: 0.12,
		shadowRadius: 24,
		shadowOffset: { width: 0, height: 10 },
	},
	head: { gap: space.md },
	row: { flexDirection: "row", alignItems: "center", gap: space.sm },
	flex: { flex: 1 },
	what: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "baseline",
		gap: space.md,
	},
	name: { flexShrink: 1, fontSize: 22, letterSpacing: -0.4 },
	question: { color: colors.text },
	payments: {
		gap: space.xs,
		paddingTop: space.sm,
		borderTopWidth: StyleSheet.hairlineWidth,
		borderTopColor: colors.line,
	},
	payment: { flexDirection: "row", alignItems: "center", gap: space.sm },
	tabular: { fontVariant: ["tabular-nums"] },
	link: { color: colors.violet },
	toggle: {
		flexDirection: "row",
		alignItems: "center",
		gap: 6,
		alignSelf: "flex-start",
		minHeight: 32,
	},
	guess: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.sm,
		alignSelf: "flex-start",
		maxWidth: "100%",
		paddingHorizontal: space.md,
		paddingVertical: space.sm,
		borderRadius: radius.pill,
		backgroundColor: "rgba(110, 91, 255, 0.08)",
	},
	guessLabel: { color: colors.violetDeep },
	hint: { textAlign: "center", paddingTop: space.xs },
	answers: { gap: space.md },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	chip: {
		minHeight: 44,
		justifyContent: "center",
		paddingHorizontal: space.lg,
		borderRadius: radius.pill,
		backgroundColor: colors.surfaceAlt,
	},
	chipGuess: { backgroundColor: colors.text },
	chipQuiet: {
		backgroundColor: "transparent",
		borderWidth: 1,
		borderColor: colors.line,
	},
	words: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.sm,
		borderRadius: radius.pill,
		backgroundColor: colors.bg,
		paddingLeft: space.lg,
		paddingRight: space.xs,
		minHeight: 44,
	},
	input: {
		flex: 1,
		...type.body,
		color: colors.text,
		paddingVertical: space.sm,
	},
	send: {
		width: 36,
		height: 36,
		borderRadius: 18,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.violet,
	},
});
