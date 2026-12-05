import { StyleSheet, Switch, View } from "react-native";
import { Group, GroupRow, Text } from "@/components/ui";
import { usePrivacySettings, useSavePrivacySettings } from "@/lib/settings";
import { aiSwitchNote, settingsCopy } from "@/lib/settings-copy";
import { colors, space } from "@/lib/theme";

// The privacy switch in Settings: whether the AI may read your purchases.
// It saves at once; the note under it says what the current state means.
export function PrivacyGroup() {
	const query = usePrivacySettings();
	const save = useSavePrivacySettings();
	const on = query.data?.aiUsesPurchaseDetails;

	if (on === undefined) {
		// Nothing is claimed while it loads; a failed load offers a retry.
		if (!query.isError) return null;
		return (
			<Group>
				<GroupRow
					icon="hand.raised"
					title={settingsCopy.privacySection}
					detail={settingsCopy.loadFailed}
					onPress={() => void query.refetch()}
					busy={query.isFetching}
				/>
			</Group>
		);
	}

	return (
		<Group>
			<View style={styles.block}>
				<View style={styles.row}>
					<Text variant="amount" style={styles.label}>
						{settingsCopy.aiSwitch}
					</Text>
					<Switch
						accessibilityLabel={settingsCopy.aiSwitch}
						value={on}
						onValueChange={(next) =>
							save.mutate({ aiUsesPurchaseDetails: next })
						}
						trackColor={{ false: colors.onDarkLine, true: colors.violet }}
						ios_backgroundColor={colors.onDarkLine}
					/>
				</View>
				<Text variant="label">{settingsCopy.aiWhat}</Text>
				<Text variant="label">{aiSwitchNote(on)}</Text>
				{save.isError ? (
					<Text variant="label" tone="danger" accessibilityRole="alert">
						{settingsCopy.saveFailed}
					</Text>
				) : null}
			</View>
		</Group>
	);
}

const styles = StyleSheet.create({
	block: {
		paddingHorizontal: space.lg,
		paddingVertical: space.md,
		gap: space.sm,
	},
	row: { flexDirection: "row", alignItems: "center", gap: space.lg },
	label: { flex: 1 },
});
