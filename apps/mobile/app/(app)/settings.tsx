import type { Href } from "expo-router";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { DeleteDataGroup } from "@/components/settings/DeleteDataGroup";
import { Avatar, GlassSheet, Group, GroupRow, Text } from "@/components/ui";
import { authClient } from "@/lib/auth-client";
import { formatSigned, useBalance } from "@/lib/balance";
import { showBank } from "@/lib/connections";
import {
	useBankConnections,
	useCalendarSources,
	useMoosPause,
} from "@/lib/connections-data";
import { formatMoney } from "@/lib/display";
import { knowsDetail } from "@/lib/knows";
import { useKnows } from "@/lib/knows-data";
import { useBudget } from "@/lib/money";
import { useActivities, useOnboardingState } from "@/lib/settings-data";
import {
	activitiesDetail,
	connectionsDetail,
	initials,
	usualMonthDetail,
} from "@/lib/settings-hub";
import { signOut } from "@/lib/sign-out";
import { space } from "@/lib/theme";

// Settings (#73), a full-height dark glass page like a Revolut profile: a
// large centered avatar, name and email, then translucent groups of bare white
// icon rows, and a Privacy row that opens the switches. Rows fill in as data arrives (each query refetches when the
// page opens), so there is no page-wide spinner.
export default function Settings() {
	const router = useRouter();
	const { data: session } = authClient.useSession();
	const onboarding = useOnboardingState();
	const activities = useActivities();
	const knows = useKnows();
	const bank = useBankConnections();
	const calendar = useCalendarSources();
	const pause = useMoosPause();
	const budget = useBudget();
	const balance = useBalance();

	const spending = onboarding.data?.typicalSpending ?? null;
	const leftOver = onboarding.data?.leftOver ?? null;
	const chips = activities.data?.chips ?? [];
	const note = activities.data?.note ?? "";
	const bankShown = bank.data && showBank(bank.data) ? bank.data : null;
	const connection = {
		bank: bankShown?.connections ?? null,
		calendars: calendar.data?.sources.length ?? 0,
		pause: pause.data?.signedIn ?? false,
	};

	// Nothing is claimed while a row loads; a failed load says so.
	const failed = "Didn't load. Close and open Settings to try again.";
	const detailFor = (
		q: { isPending: boolean; isError: boolean },
		text: () => string,
	) => (q.isError ? failed : q.isPending ? undefined : text());
	// Connections wait for the calendar; the bank only adds to it.
	const connectionsDetailText = detailFor(calendar, () =>
		connectionsDetail(connection),
	);

	// #270: the live balance, set or changed from here as well as from Money.
	const balanceDetailText = detailFor(balance, () =>
		balance.data?.money ? formatSigned(balance.data.money) : "Not set yet",
	);
	const budgetDetailText = detailFor(budget, () =>
		budget.data?.monthly ? formatMoney(budget.data.monthly) : "Not set yet",
	);

	const name = session?.user.name;
	const email = session?.user.email;

	return (
		<GlassSheet
			variant="full"
			header={
				<View style={styles.profile}>
					<Avatar initials={initials(name, email)} size={88} />
					<Text
						variant="figure"
						tone="onDark"
						style={styles.center}
						accessibilityRole="header"
					>
						{name || "Your account"}
					</Text>
					{email ? (
						<Text variant="body" tone="onDarkMuted" style={styles.center}>
							{email}
						</Text>
					) : null}
				</View>
			}
		>
			<Group>
				<GroupRow
					icon="calendar.badge.clock"
					title="Your usual month"
					detail={detailFor(onboarding, () =>
						usualMonthDetail(spending, leftOver),
					)}
					chevron
					onPress={() =>
						router.push({
							pathname: "/profile/[section]",
							params: { section: "month" },
						})
					}
				/>
				<GroupRow
					icon="creditcard"
					title="Your balance"
					detail={balanceDetailText}
					chevron
					onPress={() => router.push("/balance" as Href)}
				/>
				<GroupRow
					icon="banknote"
					title="Your monthly budget"
					detail={budgetDetailText}
					chevron
					onPress={() => router.push("/budget")}
				/>
				<GroupRow
					icon="figure.walk"
					title="What you do"
					detail={detailFor(activities, () => activitiesDetail(chips, note))}
					chevron
					onPress={() =>
						router.push({
							pathname: "/profile/[section]",
							params: { section: "activities" },
						})
					}
				/>
				<GroupRow
					icon="sparkles"
					title="What Moosa knows about you"
					detail={knowsDetail(knows.data)}
					chevron
					onPress={() => router.push("/knows")}
				/>
				<GroupRow
					tile={{ name: "pause.circle", on: true }}
					title="MoosPause"
					detail="What you told it before a purchase"
					chevron
					onPress={() => router.push("/pauses")}
				/>
			</Group>

			<Group>
				<GroupRow
					icon="link"
					title="Connections"
					detail={connectionsDetailText}
					chevron
					onPress={() => router.push("/connections")}
				/>
			</Group>

			<Group>
				<GroupRow
					icon="bell"
					title="Notifications"
					detail="Purchases, heads-ups and the gym question"
					chevron
					onPress={() => router.push("/notifications" as Href)}
				/>
			</Group>

			<Group>
				<GroupRow
					icon="hand.raised"
					title="Privacy"
					detail="AI, calendar and location"
					chevron
					onPress={() => router.push("/privacy" as Href)}
				/>
			</Group>

			<Group>
				<GroupRow
					icon="rectangle.portrait.and.arrow.right"
					title="Log out"
					onPress={() => void signOut()}
				/>
			</Group>

			<DeleteDataGroup />
		</GlassSheet>
	);
}

const styles = StyleSheet.create({
	profile: {
		alignItems: "center",
		gap: space.sm,
		marginBottom: space.sm,
	},
	center: { textAlign: "center" },
});
