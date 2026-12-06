import { NOTE_MAX, type TeachAsk } from "@moosa/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import { Chip } from "@/components/onboarding/Chip";
import { BigNumber, Button, Card, Text, useOnDark } from "@/components/ui";
import { splitMoney } from "@/lib/display";
import { tap } from "@/lib/haptics";
import {
	aidLines,
	moneyCopy,
	teachCopy,
	useAids,
	useAnswer,
	useForget,
	useSnooze,
} from "@/lib/money";
import { firstChoice, RECEIPT_MS, savedId } from "@/lib/teach";
import { space } from "@/lib/theme";
import { Actions, Choices, Receipt, Words } from "./TeachParts";

export type TeachEnd = "answered" | "later";

type Props = {
	ask: TeachAsk;
	/** "1 of 3" while more wait; null on its own. */
	step?: { at: number; of: number } | null;
	/** The card is done (answered and its receipt shown, or "Not now"). */
	onEnd?: (end: TeachEnd) => void;
	/** "Not now" is offered (not when changing an answer). */
	canLater?: boolean;
};

/**
 * "What was this?" / "Who's this?" (#235): one shop, person or payment in,
 * with Moosa's guess already chosen. One tap on Done confirms it; another
 * chip, the user's own words or both work too. The card then says what it
 * was filed as, with Undo, and after a few seconds ends.
 */
export function TeachForm({ ask, step, onEnd, canLater = true }: Props) {
	const dark = useOnDark();
	const answer = useAnswer();
	const forget = useForget();
	const snooze = useSnooze();
	const [picked, setPicked] = useState<string | null>(() => firstChoice(ask));
	const [note, setNote] = useState(ask.saved?.note ?? "");
	const [filed, setFiled] = useState<{
		label: string;
		byMoosa: boolean;
	} | null>(null);
	const [wordsKept, setWordsKept] = useState(false);
	const [aidsOpen, setAidsOpen] = useState(false);
	const canAids = ask.direction === "out" && !ask.saved;
	const aids = useAids(aidsOpen && canAids ? ask.key : null);
	const ended = useRef(false);
	const onEndRef = useRef(onEnd);
	onEndRef.current = onEnd;
	const end = useCallback((how: TeachEnd) => {
		if (ended.current) return;
		ended.current = true;
		onEndRef.current?.(how);
	}, []);

	// The receipt stays a few seconds, long enough to read and undo.
	useEffect(() => {
		if (!filed) return;
		AccessibilityInfo.announceForAccessibility(
			teachCopy.filed(filed.label, filed.byMoosa),
		);
		const hold = setTimeout(() => end("answered"), RECEIPT_MS);
		return () => clearTimeout(hold);
	}, [filed, end]);

	const words = note.trim();
	const unchanged =
		ask.saved !== null &&
		picked === savedId(ask.saved) &&
		words === (ask.saved.note ?? "");
	const canDone = (picked !== null || words.length > 0) && !unchanged;

	const save = (category: string | null) => {
		tap();
		setWordsKept(false);
		answer.mutate(
			{
				key: ask.key,
				direction: ask.direction,
				...(category ? { category } : {}),
				note: words || null,
			},
			{
				onSuccess: (saved) => {
					if (saved.filed)
						setFiled({
							label: saved.filed.label,
							byMoosa: saved.filed.by === "moosa",
						});
					else setWordsKept(true);
				},
			},
		);
	};
	const done = () => {
		if (!canDone || answer.isPending) return;
		save(picked);
	};
	const undo = () =>
		forget.mutate(
			{ key: ask.key, direction: ask.direction },
			{ onSuccess: () => setFiled(null) },
		);
	const later = () =>
		snooze.mutate(
			{ key: ask.key, direction: ask.direction },
			{ onSuccess: () => end("later") },
		);

	const money = splitMoney(ask.total);
	const caption =
		ask.subject === "person" ? teachCopy.captionPerson : teachCopy.captionShop;

	return (
		<View style={styles.form}>
			<View style={styles.top}>
				<Text variant="caption" tone="muted" accessibilityRole="header">
					{caption}
				</Text>
				{step && step.of > 1 ? (
					<Text variant="label" tone="muted">
						{teachCopy.step(step.at, step.of)}
					</Text>
				) : null}
			</View>
			<View style={styles.what}>
				<View style={styles.head}>
					<Text variant="title" numberOfLines={2} style={styles.shrink}>
						{ask.name}
					</Text>
					<BigNumber
						value={money.value}
						unit={money.unit}
						size="figure"
						onDark={dark}
					/>
				</View>
				<Text variant="label" tone="muted">
					{teachCopy.payments(ask.count, ask.direction)}
				</Text>
				{ask.question ? <Text variant="body">{ask.question}</Text> : null}
				{ask.hint ? <Text variant="body">{ask.hint}</Text> : null}
			</View>
			{filed ? (
				<Receipt
					line={teachCopy.filed(filed.label, filed.byMoosa)}
					detail={teachCopy.remember(ask.name, ask.subject)}
					undo={teachCopy.undo}
					onUndo={undo}
					undoing={forget.isPending}
					onPress={() => end("answered")}
				/>
			) : (
				<>
					<View style={styles.answers}>
						{ask.guess && picked === ask.guess.id ? (
							<Text variant="label" tone="muted">
								{teachCopy.guess(ask.guess.reason)}
							</Text>
						) : null}
						<Choices
							label={caption}
							shown={ask.options}
							more={ask.more}
							picked={picked}
							onPick={setPicked}
							moreLabel={teachCopy.somethingElse}
						/>
						{canAids ? (
							<View style={styles.chips}>
								<Chip
									label={moneyCopy.notSure}
									selected={aidsOpen}
									onPress={() => setAidsOpen(!aidsOpen)}
								/>
							</View>
						) : null}
						{aidsOpen && canAids ? (
							<View style={styles.answers}>
								{aids.data?.purchases.map((aid) => {
									const l = aidLines(aid);
									return (
										<View key={aid.id} style={styles.aid}>
											<Text variant="body">{l.when}</Text>
											{l.calendar ? (
												<Text variant="label" tone="muted">
													{l.calendar}
												</Text>
											) : null}
											{l.thatDay ? (
												<Text variant="label" tone="muted">
													{l.thatDay}
												</Text>
											) : null}
										</View>
									);
								})}
								{aids.isError ? (
									<Text variant="label" tone="muted">
										{moneyCopy.aidsFailed}
									</Text>
								) : null}
								<Button
									label={moneyCopy.dontRemember}
									variant="secondary"
									loading={answer.isPending}
									onPress={() => save("dont_remember")}
								/>
							</View>
						) : null}
					</View>
					<Words
						label={teachCopy.wordsLabel}
						placeholder={teachCopy.wordsPlaceholder(ask.subject, ask.direction)}
						value={note}
						onChange={setNote}
						max={NOTE_MAX}
						countLine={teachCopy.charsLeft}
						done={{
							label: teachCopy.done,
							onPress: done,
							enabled: canDone,
							saving: answer.isPending,
						}}
					/>
					{wordsKept ? (
						<Text variant="label" tone="muted">
							{teachCopy.wordsKept}
						</Text>
					) : null}
					{answer.isError || snooze.isError ? (
						<Text variant="label" tone="danger">
							{teachCopy.saveFailed}
						</Text>
					) : null}
					<Actions
						done={teachCopy.done}
						onDone={done}
						canDone={canDone}
						saving={answer.isPending}
						later={canLater ? teachCopy.notNow : undefined}
						onLater={later}
						laterBusy={snooze.isPending}
					/>
				</>
			)}
			{forget.isError ? (
				<Text variant="label" tone="danger">
					{teachCopy.undoFailed}
				</Text>
			) : null}
		</View>
	);
}

/** The card on a light page. */
export function TeachCard(props: Props) {
	return (
		<Card>
			<TeachForm {...props} />
		</Card>
	);
}

const styles = StyleSheet.create({
	form: { gap: space.lg },
	top: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
	},
	what: { gap: space.xs },
	head: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "baseline",
		gap: space.md,
	},
	shrink: { flexShrink: 1 },
	answers: { gap: space.sm },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	aid: { gap: space.xs },
});
