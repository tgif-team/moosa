import { StyleSheet, Switch, View } from "react-native";
import {
	BackButton,
	Card,
	ErrorState,
	Hero,
	Loading,
	Screen,
	Section,
	Text,
} from "@/components/ui";
import { usePrivacySettings, useSavePrivacySettings } from "@/lib/settings";
import {
	aiSwitchNote,
	calendarSwitchNote,
	settingsCopy,
} from "@/lib/settings-copy";
import { colors, HERO_HEIGHT, space } from "@/lib/theme";

// Two switches, both on by default: whether the AI may read the user's
// purchases (off: habits, insights, Pause questions and goal matching by
// rules) and their calendar titles (off: special days from a word list).
export default function Settings() {
	const query = usePrivacySettings();
	const save = useSavePrivacySettings();
	const on = query.data?.aiUsesPurchaseDetails;
	const calendarOn = query.data?.aiUsesCalendar;

	return (
		<Screen
			tabBar={false}
			hero={
				<Hero height={HERO_HEIGHT * 0.3}>
					<BackButton onDark />
					<Text
						variant="title"
						tone="onDark"
						accessibilityRole="header"
						style={styles.title}
					>
						{settingsCopy.title}
					</Text>
				</Hero>
			}
		>
			{on !== undefined && calendarOn !== undefined ? (
				<Section title={settingsCopy.privacySection}>
					<Card style={styles.card}>
						<View style={styles.row}>
							<Text variant="title" style={styles.label}>
								{settingsCopy.aiSwitch}
							</Text>
							<Switch
								accessibilityLabel={settingsCopy.aiSwitch}
								value={on}
								onValueChange={(next) =>
									save.mutate({ aiUsesPurchaseDetails: next })
								}
								trackColor={{ false: colors.line, true: colors.violet }}
								ios_backgroundColor={colors.line}
							/>
						</View>
						<Text variant="body">{settingsCopy.aiWhat}</Text>
						<Text variant="body" tone="muted">
							{aiSwitchNote(on)}
						</Text>
					</Card>
					<Card style={styles.card}>
						<View style={styles.row}>
							<Text variant="title" style={styles.label}>
								{settingsCopy.calendarSwitch}
							</Text>
							<Switch
								accessibilityLabel={settingsCopy.calendarSwitch}
								value={calendarOn}
								onValueChange={(next) => save.mutate({ aiUsesCalendar: next })}
								trackColor={{ false: colors.line, true: colors.violet }}
								ios_backgroundColor={colors.line}
							/>
						</View>
						<Text variant="body">{settingsCopy.calendarWhat}</Text>
						<Text variant="body" tone="muted">
							{calendarSwitchNote(calendarOn)}
						</Text>
					</Card>
					{save.isError ? (
						<Text variant="label" tone="danger" accessibilityRole="alert">
							{settingsCopy.saveFailed}
						</Text>
					) : null}
				</Section>
			) : query.isError ? (
				<ErrorState
					message={settingsCopy.loadFailed}
					onRetry={() => query.refetch()}
					retrying={query.isFetching}
				/>
			) : (
				<Loading delay={400} />
			)}
		</Screen>
	);
}

const styles = StyleSheet.create({
	title: { marginTop: space.xl },
	card: { gap: space.md },
	row: { flexDirection: "row", alignItems: "center", gap: space.lg },
	label: { flex: 1 },
});
