import type { NotificationPrefs } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { SwitchBlock } from "@/components/settings/PrivacyGroup";
import { Group, GroupRow, Text } from "@/components/ui";
import {
	useNotificationPrefs,
	useSaveNotificationPrefs,
} from "@/lib/notification-prefs";
import { settingsCopy } from "@/lib/settings-copy";
import { space } from "@/lib/theme";

const SWITCHES: {
	key: keyof NotificationPrefs;
	label: string;
	what: string;
}[] = [
	{
		key: "purchases",
		label: "Notify me about new purchases",
		what: "A short question after you buy something, so you can say what it was.",
	},
	{
		key: "headsUps",
		label: "Notify me with heads-ups",
		what: "A word from Moosa around the times you usually buy something.",
	},
	{
		key: "gym",
		label: "Notify me with the weekly gym question",
		what: "One question on Sunday evening about your week at the gym.",
	},
];

// Which pushes Moosa sends. All on until switched off; each saves at once.
export function NotificationsGroup() {
	const query = useNotificationPrefs();
	const save = useSaveNotificationPrefs();
	const prefs = query.data;

	if (prefs === undefined) {
		// Nothing is claimed while it loads; a failed load offers a retry.
		if (!query.isError) return null;
		return (
			<Group>
				<GroupRow
					icon="bell"
					title="Notifications"
					detail={settingsCopy.loadFailed}
					onPress={() => void query.refetch()}
					busy={query.isFetching}
				/>
			</Group>
		);
	}

	return (
		<Group>
			{SWITCHES.map(({ key, label, what }) => (
				<SwitchBlock
					key={key}
					label={label}
					value={prefs[key]}
					onChange={(next) => save.mutate({ ...prefs, [key]: next })}
					what={what}
				/>
			))}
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

const styles = StyleSheet.create({
	block: { paddingHorizontal: space.lg, paddingVertical: space.md },
});
