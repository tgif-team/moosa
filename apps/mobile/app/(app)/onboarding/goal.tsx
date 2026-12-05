import type { CreateGoal } from "@moosa/shared";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { GoalCardEditor } from "@/components/onboarding/GoalCardEditor";
import {
	GOAL_QUESTION,
	GOAL_WHY,
	GoalWords,
} from "@/components/onboarding/GoalWords";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { Button, Card, Loading, Text } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { onboardingApi } from "@/lib/onboarding/api";
import {
	blankCard,
	type CardErrors,
	canDraft,
	cardErrors,
	cleanCard,
	goalPrompt,
	isoToday,
	MANUAL_TYPES,
	MAX_GOAL_CARDS,
} from "@/lib/onboarding/goals";
import { goalStart } from "@/lib/onboarding/pending";
import { clearPendingGoal } from "@/lib/onboarding/pending-store";
import { useOnboarding, useStep } from "@/lib/onboarding/store";
import { space } from "@/lib/theme";

type Phase = "ask" | "drafting" | "failed" | "cards";

const DRAFT_FAILED =
	"Moosa couldn't shape that into a goal just now. You could try again, or set one up yourself.";

export default function GoalStep() {
	const { answers, setAnswers, pendingGoal, clearPending } = useOnboarding();
	const step = useStep("goal");
	const today = isoToday();
	// Words given before sign-up pre-fill the step and start the draft at once.
	const [start] = useState(() => goalStart(answers.draft, pendingGoal));

	const [chips, setChips] = useState(start.chips);
	const [text, setText] = useState(start.text);
	const [cards, setCards] = useState<CreateGoal[]>(answers.draft.goalCards);
	const [phase, setPhase] = useState<Phase>(
		cards.length ? "cards" : start.autoDraft ? "drafting" : "ask",
	);
	const [followUp, setFollowUp] = useState<string | null>(null);
	const [open, setOpen] = useState<number | null>(null);
	const [showErrors, setShowErrors] = useState(false);

	async function draft() {
		setPhase("drafting");
		setFollowUp(null);
		const res = await onboardingApi.draftGoals(goalPrompt(chips, text));
		if (!res.ok) {
			setPhase("failed");
			return;
		}
		if ("followUp" in res.data) {
			// Too vague to draft: show Moosa's follow-up above the text field.
			setFollowUp(res.data.followUp);
			setPhase("ask");
			return;
		}
		setCards(res.data.goals.slice(0, MAX_GOAL_CARDS));
		clearPending();
		setOpen(null);
		setShowErrors(false);
		setPhase("cards");
	}

	const autoDraft = useRef(start.autoDraft);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs once, on open
	useEffect(() => {
		if (!autoDraft.current) return;
		autoDraft.current = false;
		void draft();
	}, []);

	function startByHand(type: CreateGoal["type"]) {
		clearPending();
		const words = goalPrompt(chips, text) || "Set up by hand";
		setCards((list) =>
			[...list, blankCard(type, words, today)].slice(0, MAX_GOAL_CARDS),
		);
		setOpen(cards.length);
		setShowErrors(false);
		setPhase("cards");
	}

	function removeCard(i: number) {
		const next = cards.filter((_, j) => j !== i);
		setCards(next);
		setOpen(null);
		if (next.length === 0) setPhase("ask");
	}

	const errors: CardErrors[] = cards.map((c) => cardErrors(c, today));

	async function keep() {
		const firstBad = errors.findIndex((e) => Object.keys(e).length > 0);
		if (firstBad >= 0) {
			setShowErrors(true);
			setOpen(firstBad);
			return;
		}
		const goalCards = cards.map(cleanCard);
		const draftAnswers = { goalChips: chips, goalText: text, goalCards };
		setAnswers({ draft: draftAnswers });
		await step.goNext({ draft: draftAnswers });
	}

	const signOut = {
		label: "Sign out",
		onPress: () => {
			// Forget words given before sign-up, so they never reach another account.
			void clearPendingGoal().then(() => authClient.signOut().catch(() => {}));
		},
	};

	if (phase === "cards") {
		return (
			<StepScreen
				title="Here's what Moosa heard"
				why="Change anything that isn't quite right. These are your goals, in your words."
				progress={step.progress}
				corner={signOut}
				primary={{
					label: cards.length > 1 ? "Keep these goals" : "Keep this goal",
					onPress: keep,
					loading: step.saving,
				}}
				secondary={{ label: "Start over", onPress: () => setPhase("ask") }}
				error={
					step.error ??
					(showErrors && errors.some((e) => Object.keys(e).length)
						? "One goal needs a detail before you go on."
						: null)
				}
			>
				{cards.map((card, i) => (
					<GoalCardEditor
						// biome-ignore lint/suspicious/noArrayIndexKey: cards have no id until saved
						key={i}
						card={card}
						today={today}
						open={open === i}
						onToggleOpen={() => setOpen(open === i ? null : i)}
						onChange={(c) => setCards(cards.map((x, j) => (j === i ? c : x)))}
						onRemove={() => removeCard(i)}
						errors={showErrors ? errors[i] : undefined}
					/>
				))}
				{cards.length < MAX_GOAL_CARDS ? (
					<View style={styles.more}>
						<Text variant="label">Add another, set up by hand</Text>
						<View style={styles.manual}>
							{MANUAL_TYPES.map((m) => (
								<Button
									key={m.type}
									variant="secondary"
									label={m.label}
									onPress={() => startByHand(m.type)}
								/>
							))}
						</View>
					</View>
				) : null}
			</StepScreen>
		);
	}

	return (
		<StepScreen
			title={GOAL_QUESTION}
			why={GOAL_WHY}
			progress={step.progress}
			corner={signOut}
			primary={{
				label: "Shape my goals",
				onPress: draft,
				disabled: !canDraft(chips, text),
				loading: phase === "drafting",
			}}
		>
			{phase === "drafting" ? (
				<Loading
					label="Moosa is shaping your goals. This takes a few seconds."
					delay={0}
				/>
			) : null}
			{phase === "failed" ? (
				<Card style={styles.failed}>
					<Text variant="body">{DRAFT_FAILED}</Text>
					<Button variant="secondary" label="Try again" onPress={draft} />
					<Text variant="label">Or set it up yourself</Text>
					{MANUAL_TYPES.map((m) => (
						<Button
							key={m.type}
							variant="secondary"
							label={m.label}
							onPress={() => startByHand(m.type)}
						/>
					))}
				</Card>
			) : null}
			{phase !== "drafting" ? (
				<GoalWords
					chips={chips}
					onChipsChange={setChips}
					text={text}
					onTextChange={setText}
					followUp={followUp}
				/>
			) : null}
		</StepScreen>
	);
}

const styles = StyleSheet.create({
	failed: { gap: space.md },
	more: { gap: space.sm, marginTop: space.md },
	manual: { gap: space.sm },
});
