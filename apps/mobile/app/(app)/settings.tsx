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
import { aiSwitchNote, settingsCopy } from "@/lib/settings-copy";
import { colors, HERO_HEIGHT, space } from "@/lib/theme";

// One switch for now: whether the AI may read the user's purchases. It is on
// by default; off, Moosa words habits, insights and Pause questions by rules.
export default function Settings() {
	const query = usePrivacySettings();
	const save = useSavePrivacySettings();
	const on = query.data?.aiUsesPurchaseDetails;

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
			{on !== undefined ? (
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
						{save.isError ? (
							<Text variant="label" tone="danger" accessibilityRole="alert">
								{settingsCopy.saveFailed}
							</Text>
						) : null}
					</Card>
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
