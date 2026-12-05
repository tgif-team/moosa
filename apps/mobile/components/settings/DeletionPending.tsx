import { Alert, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, Hero, Logo, Text } from "@/components/ui";
import { useKeepAccount } from "@/lib/account-deletion";
import { authClient } from "@/lib/auth-client";
import {
	deleteAccountCopy as copy,
	keptMessage,
	pendingScreen,
} from "@/lib/delete-account-copy";
import { base, HERO_HEIGHT, space } from "@/lib/theme";

// Shown instead of the app while "Delete my data" (#120) waits: the date it
// happens, Keep my account (undo) and Sign out. Laid out like Welcome.
export function DeletionPending({
	deletion,
}: {
	deletion: { deleteAt: string; banksEnded: number };
}) {
	const insets = useSafeAreaInsets();
	const keep = useKeepAccount();
	const text = pendingScreen(deletion);

	return (
		<View style={base.screen}>
			<Hero height={HERO_HEIGHT}>
				<View style={styles.hero}>
					<Logo variant="wordmark" onDark size={40} />
					<Text variant="stat" tone="onDark" accessibilityRole="header">
						{text.title}
					</Text>
				</View>
			</Hero>
			<View style={styles.middle}>
				<Text variant="body">{text.body}</Text>
				{text.bank ? (
					<Text variant="body" tone="muted">
						{text.bank}
					</Text>
				) : null}
				{keep.isError ? (
					<Text variant="label" tone="danger" accessibilityRole="alert">
						{copy.keepFailed}
					</Text>
				) : null}
			</View>
			<View style={[styles.body, { paddingBottom: insets.bottom + space.xxl }]}>
				<Button
					label={copy.keep}
					loading={keep.isPending}
					onPress={() =>
						keep.mutate(undefined, {
							onSuccess: () =>
								Alert.alert(copy.keptTitle, keptMessage(deletion.banksEnded)),
						})
					}
				/>
				<Button
					variant="ghost"
					label={copy.signOut}
					disabled={keep.isPending}
					onPress={() => authClient.signOut().catch(() => {})}
				/>
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	hero: { flex: 1, justifyContent: "flex-end", gap: space.lg },
	middle: {
		flex: 1,
		paddingHorizontal: space.screen,
		paddingTop: space.xl,
		gap: space.md,
	},
	body: { paddingHorizontal: space.screen, gap: space.sm },
});
