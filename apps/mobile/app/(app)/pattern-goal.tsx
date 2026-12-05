import type { CreateGoal } from "@moosa/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SheetNote } from "@/components/connections/Sheet";
import { GoalCardEditor } from "@/components/onboarding/GoalCardEditor";
import { Button, ErrorState, GlassSheet, Loading, Text } from "@/components/ui";
import { errorText, LATER } from "@/lib/connections-data";
import { cardErrors, cleanCard, isoToday } from "@/lib/onboarding/goals";
import { patternTitle, readableDraft } from "@/lib/patterns";
import {
	patternsKey,
	usePatterns,
	usePatternVerdict,
} from "@/lib/patterns-data";
import { useAddGoal } from "@/lib/settings-data";
import { space } from "@/lib/theme";

// A goal from a pattern, in a glass panel over the Patterns tab: opened by
// "Yes, help me" (the drafted goal closed) or "Tweak it first" (its fields
// open). The answer is posted as the panel opens, before any goal exists:
// the server saves the answer and sends back a drafted Swap goal. Nothing is
// a goal until Save goal posts it; then the panel closes onto the Goals tab.
export default function PatternGoal() {
	const { id, mode } = useLocalSearchParams<{ id: string; mode?: string }>();
	const verdict = mode === "tweak" ? "tweak" : "yes";
	const router = useRouter();
	const queryClient = useQueryClient();
	const patterns = usePatterns();
	const answer = usePatternVerdict();
	const add = useAddGoal();
	const today = isoToday();

	// The drafted goal as the user changed it; until then, the one that came.
	const [edited, setEdited] = useState<CreateGoal | null>(null);
	// It arrives with the category's key in it ("fast_food"); shown in words.
	const drafted = answer.data?.draft;
	const fromServer = useMemo(
		() => (drafted ? readableDraft(drafted) : null),
		[drafted],
	);
	const draft = edited ?? fromServer;
	const [open, setOpen] = useState(verdict === "tweak");
	// Save was tried with a detail missing: the card says which, and each
	// message clears as it is fixed.
	const [tried, setTried] = useState(false);

	// Posts the answer once, as the panel opens. A re-render never posts it
	// again; "Try again" does.
	const posted = useRef(false);
	const post = answer.mutate;
	useEffect(() => {
		if (posted.current) return;
		posted.current = true;
		post({ id, verdict });
	}, [post, id, verdict]);

	// A retry puts the mutation back to pending, so remember that it failed:
	// the message stays put and the button shows the wait. An answer that
	// came back with no draft counts as failed too.
	const [failed, setFailed] = useState(false);
	const noDraft =
		answer.isError || (answer.isSuccess && answer.data.draft === null);
	if (noDraft && !failed) setFailed(true);

	const pattern =
		answer.data?.pattern ?? patterns.data?.patterns.find((p) => p.id === id);

	function save() {
		if (!draft || add.isPending || add.isSuccess) return;
		if (Object.keys(cardErrors(draft, today)).length > 0) {
			setTried(true);
			setOpen(true);
			return;
		}
		add.mutate(cleanCard(draft), {
			onSuccess: () => {
				void queryClient.invalidateQueries({ queryKey: patternsKey });
				// One step: pops this panel off the tabs and turns them to Goals.
				router.dismissTo("/goals");
			},
		});
	}

	return (
		<GlassSheet
			header={
				<View style={styles.head}>
					<Text variant="title" accessibilityRole="header">
						A goal from this pattern
					</Text>
					{pattern ? (
						<Text variant="label">{patternTitle(pattern)}</Text>
					) : null}
				</View>
			}
			footer={
				draft ? (
					<>
						<SheetNote
							text={add.isError ? errorText(add.error, LATER) : null}
							error
						/>
						<Button label="Save goal" onPress={save} loading={add.isPending} />
					</>
				) : undefined
			}
		>
			{draft ? (
				<>
					<Text variant="body" tone="muted">
						Moosa drafted this from the pattern. Nothing is saved until you save
						it.
					</Text>
					<GoalCardEditor
						card={draft}
						onChange={setEdited}
						open={open}
						onToggleOpen={() => setOpen((o) => !o)}
						today={today}
						errors={tried ? cardErrors(draft, today) : undefined}
					/>
				</>
			) : failed ? (
				<ErrorState
					message="Moosa couldn't draft this goal. Try again?"
					onRetry={() => post({ id, verdict })}
					retrying={answer.isPending}
				/>
			) : (
				<Loading delay={400} />
			)}
		</GlassSheet>
	);
}

const styles = StyleSheet.create({
	head: { gap: space.xs },
});
