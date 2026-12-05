import {
	LEFT_OVER_OPTIONS,
	type LeftOver,
	type OnboardingUpdate,
	TYPICAL_SPENDING_OPTIONS,
	type TypicalSpending,
} from "@moosa/shared";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Sheet, SheetNote, SheetSave } from "@/components/connections/Sheet";
import { OptionRow } from "@/components/onboarding/OptionRow";
import { Loading, Text } from "@/components/ui";
import { errorText, LATER } from "@/lib/connections-data";
import { useOnboardingState, useSaveOnboarding } from "@/lib/settings-data";
import { usualMonthDetail } from "@/lib/settings-hub";
import { space } from "@/lib/theme";

// The two answers about a usual month, picked here and saved together with
// the Save pinned under them, like "What you do".
// Twelve rows can be taller than the screen: the sheet scrolls its body then.
export function UsualMonthSheet() {
	const state = useOnboardingState();
	const save = useSaveOnboarding();
	const saved = state.data;
	const [spending, setSpending] = useState<TypicalSpending | null>(null);
	const [leftOver, setLeftOver] = useState<LeftOver | null>(null);
	const [loaded, setLoaded] = useState(false);
	const [done, setDone] = useState(false);

	// Take the saved answers once, so a refetch never overwrites a new pick.
	useEffect(() => {
		if (saved && !loaded) {
			setSpending(saved.typicalSpending);
			setLeftOver(saved.leftOver);
			setLoaded(true);
		}
	}, [saved, loaded]);

	// Only what differs from the saved answers is sent.
	const update: OnboardingUpdate = {};
	if (loaded && saved) {
		if (spending !== saved.typicalSpending) update.typicalSpending = spending;
		if (leftOver !== saved.leftOver) update.leftOver = leftOver;
	}
	const changed = Object.keys(update).length > 0;

	function submit() {
		setDone(false);
		save.mutate(update, { onSuccess: () => setDone(true) });
	}

	const savedSpending = saved?.typicalSpending ?? null;
	const savedLeftOver = saved?.leftOver ?? null;

	return (
		<Sheet
			icon="calendar.badge.clock"
			title="Your usual month"
			status={usualMonthDetail(savedSpending, savedLeftOver)}
			on={savedSpending !== null || savedLeftOver !== null}
			about="Ranges only, never exact numbers. Moosa uses them to tell a usual day from a heavier one."
			footer={
				<SheetSave
					changed={changed}
					saving={save.isPending}
					saved={done}
					error={save.isError ? errorText(save.error, LATER) : null}
					onPress={submit}
				/>
			}
		>
			{!loaded ? (
				state.isError ? (
					<SheetNote text={LATER} error />
				) : (
					<Loading delay={400} />
				)
			) : (
				<View style={styles.lists}>
					<View style={styles.list}>
						<Text variant="label">
							Your everyday spending in a month, rent left out
						</Text>
						{TYPICAL_SPENDING_OPTIONS.map((o) => (
							<OptionRow
								key={o.key}
								label={o.label}
								selected={spending === o.key}
								onPress={() => {
									setDone(false);
									setSpending(o.key);
								}}
							/>
						))}
					</View>
					<View style={styles.list}>
						<Text variant="label">At the end of a usual month, you're…</Text>
						{LEFT_OVER_OPTIONS.map((o) => (
							<OptionRow
								key={o.key}
								label={o.label}
								selected={leftOver === o.key}
								onPress={() => {
									setDone(false);
									setLeftOver(o.key);
								}}
							/>
						))}
					</View>
				</View>
			)}
		</Sheet>
	);
}

const styles = StyleSheet.create({
	lists: { gap: space.xl },
	list: { gap: space.sm },
});
