import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import {
	BackButton,
	ErrorState,
	Group,
	GroupRow,
	Loading,
	Screen,
	Section,
	Text,
} from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import {
	bankDetail,
	calendarDetail,
	historyLine,
	showBank,
} from "@/lib/connections";
import {
	useBankConnections,
	useCalendarSources,
	useHistory,
} from "@/lib/connections-data";
import { space } from "@/lib/theme";

// Settings: what Moosa is connected to (#53) and the account. A plain light
// page, like the phone's own Settings, with no hero. Each connection row
// opens its own sheet with the details and actions.
export default function Settings() {
	const router = useRouter();
	const { data: session } = authClient.useSession();
	const bank = useBankConnections();
	const calendar = useCalendarSources();
	const history = useHistory();

	// The spinner belongs to the pull only. Opening a sheet refetches these
	// same queries, and a spinner shown for that would scroll the list.
	const [pulled, setPulled] = useState(false);
	const reload = () =>
		Promise.all([bank.refetch(), calendar.refetch(), history.refetch()]);

	// The bank is optional: if it fails to load, its row is left out rather
	// than blocking the rest.
	const bankShown = bank.data && showBank(bank.data) ? bank.data : null;
	const sources = calendar.data?.sources ?? [];
	const ready = calendar.data !== undefined && !bank.isPending;
	const have = history.data ? historyLine(history.data) : null;
	const open = (source: string) =>
		router.push({ pathname: "/connection/[source]", params: { source } });

	return (
		<Screen
			tabBar={false}
			refresh={{
				refreshing: pulled,
				onRefresh: () => {
					setPulled(true);
					reload().finally(() => setPulled(false));
				},
			}}
		>
			<View style={styles.top}>
				<BackButton />
				<Text variant="figure" accessibilityRole="header">
					Settings
				</Text>
			</View>

			<Section title="Connections">
				{calendar.isError && !calendar.data ? (
					<ErrorState
						message="Your connections didn't load. Check your connection and try again."
						onRetry={() => void reload()}
						retrying={calendar.isFetching}
					/>
				) : !ready ? (
					<Loading delay={400} />
				) : (
					<Group>
						{bankShown ? (
							<GroupRow
								tile={{
									name: "building.columns",
									on: bankShown.connections.some((c) => c.status === "active"),
								}}
								title="Bank"
								detail={bankDetail(bankShown.connections)}
								chevron
								onPress={() => open("bank")}
							/>
						) : null}
						<GroupRow
							tile={{ name: "calendar", on: sources.length > 0 }}
							title="Calendar"
							detail={calendarDetail(sources)}
							chevron
							onPress={() => open("calendar")}
						/>
						<GroupRow
							tile={{ name: "doc.text", on: have !== null }}
							title="Bank statement"
							detail={have ? "Has history" : "Import a CSV file"}
							chevron
							onPress={() => open("statement")}
						/>
						<GroupRow
							tile={{ name: "pause.circle" }}
							title="MoosPause"
							detail="Not connected yet"
							chevron
							onPress={() => open("moospause")}
						/>
					</Group>
				)}
			</Section>

			<Section title="Account">
				<Group>
					<GroupRow
						tile={{ name: "person.crop.circle" }}
						title={session?.user.name || "Your account"}
						detail={session?.user.email}
					/>
					<GroupRow
						icon="rectangle.portrait.and.arrow.right"
						title="Log out"
						onPress={() => authClient.signOut().catch(() => {})}
					/>
				</Group>
			</Section>
		</Screen>
	);
}

const styles = StyleSheet.create({
	top: { gap: space.lg, marginTop: space.sm },
});
