import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { Gift } from "@/components/connections/Gift";
import {
	ErrorState,
	GlassSheet,
	Group,
	GroupRow,
	Loading,
	Section,
	Text,
} from "@/components/ui";
import {
	bankDetail,
	calendarDetail,
	historyLine,
	pauseDetail,
	showBank,
} from "@/lib/connections";
import {
	useBankConnections,
	useCalendarSources,
	useHistory,
	useMoosPause,
} from "@/lib/connections-data";
import { useSourceGifts } from "@/lib/days-data";
import { space } from "@/lib/theme";

// Connections (#53), a full glass page over Settings: what Moosa is connected to.
// Each row opens its own layer with the details and actions.
export default function Connections() {
	const router = useRouter();
	const bank = useBankConnections();
	const calendar = useCalendarSources();
	const history = useHistory();
	const pause = useMoosPause();
	const gifts = useSourceGifts();

	const reload = () =>
		Promise.all([
			bank.refetch(),
			calendar.refetch(),
			history.refetch(),
			gifts.refetch(),
		]);

	// The bank is optional: if it fails to load, its row is left out rather
	// than blocking the rest.
	const bankShown = bank.data && showBank(bank.data) ? bank.data : null;
	const sources = calendar.data?.sources ?? [];
	const ready = calendar.data !== undefined && !bank.isPending;
	const have = history.data ? historyLine(history.data) : null;
	const open = (source: string) =>
		router.push({ pathname: "/connection/[source]", params: { source } });

	return (
		<GlassSheet variant="full" title="Connections">
			<Text variant="body" tone="onDarkMuted">
				What Moosa can see of your day.
			</Text>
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
						tile={{ name: "pause.circle", on: pause.data?.signedIn ?? false }}
						title="MoosPause"
						detail={pauseDetail(pause.data) ?? undefined}
						chevron
						onPress={() => open("moospause")}
					/>
				</Group>
			)}
			{/* #239: what each connection gave, so none feels taken for nothing.
			    The bank shows only where its row does. */}
			{ready && gifts.data ? (
				<Section title="What they gave you">
					<View style={styles.gifts}>
						{gifts.data.sources
							.filter((g) => g.source !== "bank" || bankShown)
							.map((g) => (
								<Gift key={g.source} gift={g} />
							))}
					</View>
				</Section>
			) : null}
		</GlassSheet>
	);
}

const styles = StyleSheet.create({
	gifts: { gap: space.lg },
});
