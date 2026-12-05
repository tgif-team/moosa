import type { CreateGoal } from "@moosa/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { SheetNote } from "@/components/connections/Sheet";
import { GoalCardEditor } from "@/components/onboarding/GoalCardEditor";
import { Button, ErrorState, GlassSheet, Loading, Text } from "@/components/ui";
import { errorText, LATER } from "@/lib/connections-data";
import { cardErrors, cleanCard, isoToday } from "@/lib/onboarding/goals";
import { patternTitle } from "@/lib/patterns";
import {
	usePatternDraft,
	usePatterns,
	useSavePatternGoal,
} from "@/lib/patterns-data";
import { space } from "@/lib/theme";

// A goal from a pattern, in a glass panel over the Patterns tab: opened by
// "Yes, help me" (the drafted goal closed) or "Tweak it first" (its fields
// open). The server drafts a Swap goal and saves nothing. Save goal saves the
// goal and the answer together, then the panel closes onto the Goals tab;
// closing it without saving leaves the pattern's question open.
export default function PatternGoal() {
	const { id, mode } = useLocalSearchParams<{ id: string; mode?: string }>();
	const verdict = mode === "tweak" ? "tweak" : "yes";
	const router = useRouter();
	const patterns = usePatterns();
	const drafted = usePatternDraft(id);
	const add = useSavePatternGoal();
	const today = isoToday();

	// The drafted goal as the user changed it; until then, the one that came.
	const [edited, setEdited] = useState<CreateGoal | null>(null);
	const draft = edited ?? drafted.data?.draft ?? null;
	const [open, setOpen] = useState(verdict === "tweak");
	// Save was tried with a detail missing: the card says which, and each
	// message clears as it is fixed.
	const [tried, setTried] = useState(false);

	const pattern =
		drafted.data?.pattern ?? patterns.data?.patterns.find((p) => p.id === id);

	function save() {
		if (!draft || add.isPending || add.isSuccess) return;
		if (Object.keys(cardErrors(draft, today)).length > 0) {
			setTried(true);
			setOpen(true);
			return;
		}
		add.mutate(
			{ id, verdict, goal: cleanCard(draft) },
			{
				// One step: pops this panel off the tabs and turns them to Goals.
				onSuccess: () => router.dismissTo("/goals"),
			},
		);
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
			) : drafted.isError ? (
				<ErrorState
					message="Moosa couldn't draft this goal. Try again?"
					onRetry={() => drafted.refetch()}
					retrying={drafted.isFetching}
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
