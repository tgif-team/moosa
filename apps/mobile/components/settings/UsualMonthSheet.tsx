import {
	LEFT_OVER_OPTIONS,
	type OnboardingUpdate,
	TYPICAL_SPENDING_OPTIONS,
} from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { Sheet, SheetNote } from "@/components/connections/Sheet";
import { OptionRow } from "@/components/onboarding/OptionRow";
import { Loading, Text } from "@/components/ui";
import { errorText, LATER } from "@/lib/connections-data";
import { useOnboardingState, useSaveOnboarding } from "@/lib/settings-data";
import { usualMonthDetail } from "@/lib/settings-hub";
import { space } from "@/lib/theme";

// The two answers about a usual month, each saved the moment it is tapped.
// Twelve rows can be taller than the screen: the sheet scrolls its body then.
export function UsualMonthSheet() {
	const state = useOnboardingState();
	const save = useSaveOnboarding();

	// While a tap is saving, show it as chosen straight away.
	const pending: OnboardingUpdate = save.isPending ? save.variables : {};
	const spending =
		pending.typicalSpending ?? state.data?.typicalSpending ?? null;
	const leftOver = pending.leftOver ?? state.data?.leftOver ?? null;

	return (
		<Sheet
			icon="calendar.badge.clock"
			title="Your usual month"
			status={usualMonthDetail(spending, leftOver)}
			on={spending !== null || leftOver !== null}
			about="Ranges only, never exact numbers. Moosa uses them to tell a usual day from a heavier one."
		>
			{state.data === undefined ? (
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
								onPress={() => save.mutate({ typicalSpending: o.key })}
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
								onPress={() => save.mutate({ leftOver: o.key })}
							/>
						))}
					</View>
				</View>
			)}
			<SheetNote
				text={save.isError ? errorText(save.error, LATER) : null}
				error
			/>
		</Sheet>
	);
}

const styles = StyleSheet.create({
	lists: { gap: space.xl },
	list: { gap: space.sm },
});
