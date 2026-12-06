import type { SortChoice, SplitResult } from "@moosa/shared";
import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { Icon, PressScale, Text } from "@/components/ui";
import type { PaymentLine } from "@/lib/deck";
import { settled, tap } from "@/lib/haptics";
import { timing, useReduceMotion } from "@/lib/motion";
import { everyLineAnswered, nextOpen, sortCopy } from "@/lib/sort-core";
import { colors, radius, space, type } from "@/lib/theme";

export type EachPaymentProps = {
	lines: PaymentLine[];
	choices: SortChoice[];
	/** Saves one payment's answer; false when it didn't save. */
	onLine: (txId: string, choice: SortChoice) => Promise<boolean>;
	/** Reads words about the payments; saves nothing. */
	onSplit: (txIds: string[], words: string) => Promise<SplitResult | null>;
	/** Every payment has its answer: the card can go. */
	onDone: () => void;
	onTyping: (typing: boolean) => void;
};

/**
 * "Different for each?" on a merged "Who's this?" card (#317): pick a payment,
 * then what it was; the next open one is picked for you, and the card leaves
 * when every payment has its answer. Words about several of them ("the first
 * was a ride, the 1 Ft ones were testing") are read and shown back before
 * anything is saved.
 */
export function EachPayment({
	lines,
	choices,
	onLine,
	onSplit,
	onDone,
	onTyping,
}: EachPaymentProps) {
	const reduced = useReduceMotion();
	const ids = lines.flatMap((l) => (l.txId ? [l.txId] : []));
	const [answers, setAnswers] = useState<Map<string, SortChoice>>(new Map());
	const [at, setAt] = useState<string | null>(ids[0] ?? null);
	const [busy, setBusy] = useState(false);
	const [words, setWords] = useState("");
	const [reading, setReading] = useState(false);
	const [proposal, setProposal] = useState<SplitResult | null>(null);
	const [note, setNote] = useState<string | null>(null);

	const answer = async (pairs: [string, SortChoice][]) => {
		setBusy(true);
		const next = new Map(answers);
		for (const [id, c] of pairs) if (await onLine(id, c)) next.set(id, c);
		setBusy(false);
		setAnswers(next);
		if (everyLineAnswered(ids, next)) {
			settled();
			onDone();
			return;
		}
		tap();
		setAt(nextOpen(ids, next, pairs[pairs.length - 1]?.[0] ?? null));
	};

	const read = async () => {
		const text = words.trim();
		if (!text) return;
		setReading(true);
		setNote(null);
		const out = await onSplit(ids, text).catch(() => null);
		setReading(false);
		if (out?.ai) setProposal(out);
		else setNote(sortCopy.wordsNone);
	};

	if (proposal) {
		const picked = proposal.lines.filter(
			(l): l is { id: string; choice: SortChoice } => l.choice !== null,
		);
		return (
			<Animated.View
				entering={reduced ? undefined : FadeIn.duration(timing.fade.duration)}
				style={styles.wrap}
			>
				<Text variant="caption" tone="muted">
					{sortCopy.wordsSplit}
				</Text>
				<View style={styles.lines}>
					{lines.map((l) => {
						const c = proposal.lines.find((p) => p.id === l.txId)?.choice;
						return (
							<View key={l.id} style={styles.line}>
								<View style={styles.flex}>
									<Text variant="label" tone="muted">
										{l.when}
									</Text>
									<Text variant="amount" tone={c ? "default" : "faint"}>
										{c ? c.label : "Not sure: pick it after"}
									</Text>
								</View>
								<Text variant="label" tone="default" style={styles.tabular}>
									{l.amount}
								</Text>
							</View>
						);
					})}
				</View>
				<View style={styles.row}>
					<Pressable
						accessibilityRole="button"
						onPress={() => setProposal(null)}
						style={styles.ghost}
					>
						<Text variant="amount" tone="muted">
							Change
						</Text>
					</Pressable>
					<PressScale
						accessibilityRole="button"
						disabled={busy || picked.length === 0}
						onPress={async () => {
							setProposal(null);
							await answer(picked.map((p) => [p.id, p.choice]));
						}}
						style={[styles.primary, styles.flex]}
					>
						<Text variant="amount" tone="onDark">
							{sortCopy.wordsSave}
						</Text>
					</PressScale>
				</View>
			</Animated.View>
		);
	}

	return (
		<View style={styles.wrap}>
			<Text variant="label" tone="muted">
				{sortCopy.pickLine}
			</Text>
			<View style={styles.lines}>
				{lines.map((l) => {
					const id = l.txId ?? "";
					const done = answers.get(id);
					const on = at === id;
					return (
						<Pressable
							key={l.id}
							accessibilityRole="radio"
							accessibilityState={{ checked: on }}
							accessibilityLabel={`${l.when}, ${l.amount}${done ? `, ${done.label}` : ""}`}
							onPress={() => setAt(id)}
							style={[styles.line, styles.pick, on && styles.pickOn]}
						>
							<View style={styles.flex}>
								<Text variant="label" tone={on ? "default" : "muted"}>
									{l.when}
								</Text>
								{done ? (
									<View style={styles.doneRow}>
										<Icon
											name="checkmark"
											size={11}
											weight="bold"
											color={colors.violet}
										/>
										<Text variant="amount" style={styles.doneText}>
											{done.label}
										</Text>
									</View>
								) : null}
							</View>
							<Text variant="amount" style={styles.tabular}>
								{l.amount}
							</Text>
						</Pressable>
					);
				})}
			</View>
			<View style={styles.chips}>
				{choices.map((c) => {
					const on = at !== null && answers.get(at)?.id === c.id;
					return (
						<PressScale
							key={c.id}
							accessibilityRole="button"
							accessibilityLabel={c.label}
							disabled={busy || at === null}
							onPress={() => at && answer([[at, c]])}
							style={[styles.chip, on && styles.chipOn]}
						>
							<Text variant="amount" tone={on ? "onDark" : "default"}>
								{c.label}
							</Text>
						</PressScale>
					);
				})}
			</View>
			<View style={styles.words}>
				<TextInput
					value={words}
					onChangeText={setWords}
					placeholder="Or say which was which"
					placeholderTextColor={colors.textFaint}
					maxLength={280}
					returnKeyType="send"
					onFocus={() => onTyping(true)}
					onBlur={() => onTyping(false)}
					onSubmitEditing={read}
					style={styles.input}
				/>
				{words.trim() ? (
					<PressScale
						accessibilityRole="button"
						accessibilityLabel="Read my words"
						disabled={reading}
						onPress={read}
						style={[styles.send, reading && styles.off]}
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
			{reading ? (
				<Text variant="label" tone="muted">
					Moosa is reading it…
				</Text>
			) : note ? (
				<Text variant="label" tone="muted">
					{note}
				</Text>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: space.md },
	lines: { gap: space.xs },
	line: { flexDirection: "row", alignItems: "center", gap: space.sm },
	pick: {
		minHeight: 48,
		paddingHorizontal: space.md,
		paddingVertical: space.xs,
		borderRadius: radius.md,
		borderWidth: 1,
		borderColor: colors.line,
	},
	pickOn: {
		borderColor: colors.violet,
		backgroundColor: "rgba(110, 91, 255, 0.06)",
	},
	doneRow: { flexDirection: "row", alignItems: "center", gap: 4 },
	doneText: { color: colors.violetDeep },
	flex: { flex: 1 },
	tabular: { fontVariant: ["tabular-nums"] },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	chip: {
		minHeight: 44,
		justifyContent: "center",
		paddingHorizontal: space.lg,
		borderRadius: radius.pill,
		backgroundColor: colors.surfaceAlt,
	},
	chipOn: { backgroundColor: colors.text },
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
	off: { opacity: 0.5 },
	row: { flexDirection: "row", alignItems: "center", gap: space.md },
	ghost: {
		minHeight: 44,
		justifyContent: "center",
		paddingHorizontal: space.sm,
	},
	primary: {
		minHeight: 44,
		alignItems: "center",
		justifyContent: "center",
		borderRadius: radius.pill,
		backgroundColor: colors.text,
	},
});
