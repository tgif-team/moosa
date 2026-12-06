import { StyleSheet, Switch, View } from "react-native";
import { Group, GroupRow, Text } from "@/components/ui";
import { KEPT_LINE } from "@/lib/conversation-list";
import { useLocationSwitch } from "@/lib/location";
import { locationCopy, locationSwitchNote } from "@/lib/location-core";
import { usePrivacySettings, useSavePrivacySettings } from "@/lib/settings";
import {
	aiSwitchNote,
	calendarSwitchNote,
	settingsCopy,
} from "@/lib/settings-copy";
import { colors, space } from "@/lib/theme";

// The privacy switches in Settings. Two are on by default: whether the AI may
// read your purchases (off: habits, insights, Pause questions and goal
// matching by rules) and your calendar titles (off: special days from a word
// list). The third, location, is off by default and stays on this phone.
// Each saves at once; the note under it says what its state means.
export function PrivacyGroup() {
	const query = usePrivacySettings();
	const save = useSavePrivacySettings();
	const on = query.data?.aiUsesPurchaseDetails;
	const calendarOn = query.data?.aiUsesCalendar;

	if (on === undefined || calendarOn === undefined) {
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
			<SwitchBlock
				label={settingsCopy.aiSwitch}
				value={on}
				onChange={(next) => save.mutate({ aiUsesPurchaseDetails: next })}
				what={settingsCopy.aiWhat}
				note={aiSwitchNote(on)}
			/>
			<SwitchBlock
				label={settingsCopy.calendarSwitch}
				value={calendarOn}
				onChange={(next) => save.mutate({ aiUsesCalendar: next })}
				what={settingsCopy.calendarWhat}
				note={calendarSwitchNote(calendarOn)}
			/>
			<LocationBlock />
			<View style={styles.block}>
				<Text variant="amount" style={styles.label}>
					Moosa conversations
				</Text>
				<Text variant="label">
					{KEPT_LINE} Older ones are deleted on their own; you can also swipe
					one away in Moosa's list.
				</Text>
			</View>
			{save.isError ? (
				<View style={styles.block}>
					<Text variant="label" tone="danger" accessibilityRole="alert">
						{settingsCopy.saveFailed}
					</Text>
				</View>
			) : null}
		</Group>
	);
}

// The location switch (#147), kept on this phone only, off by default.
function LocationBlock() {
	const { on, setOn, denied } = useLocationSwitch();
	if (on === undefined) return null;
	return (
		<>
			<SwitchBlock
				label={locationCopy.label}
				value={on}
				onChange={(next) => void setOn(next)}
				what={locationCopy.what}
				note={locationSwitchNote(on)}
			/>
			{denied ? (
				<View style={styles.block}>
					<Text variant="label" accessibilityRole="alert">
						{locationCopy.denied}
					</Text>
				</View>
			) : null}
		</>
	);
}

export function SwitchBlock({
	label,
	value,
	onChange,
	what,
	note,
}: {
	label: string;
	value: boolean;
	onChange: (next: boolean) => void;
	what: string;
	note?: string;
}) {
	return (
		<View style={styles.block}>
			<View style={styles.row}>
				<Text variant="amount" style={styles.label}>
					{label}
				</Text>
				<Switch
					accessibilityLabel={label}
					value={value}
					onValueChange={onChange}
					trackColor={{ false: colors.onDarkLine, true: colors.violet }}
					ios_backgroundColor={colors.onDarkLine}
				/>
			</View>
			<Text variant="label">{what}</Text>
			{note ? <Text variant="label">{note}</Text> : null}
		</View>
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
