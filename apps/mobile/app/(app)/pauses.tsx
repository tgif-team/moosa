import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { PauseCard } from "@/components/pauses/PauseCard";
import {
	BackButton,
	BigNumber,
	Card,
	Empty,
	ErrorState,
	Hero,
	Screen,
	Section,
	Text,
} from "@/components/ui";
import { useMoosaContext } from "@/lib/moosa-context";
import { groupByDay, pauseCount } from "@/lib/pause-history";
import { usePauses } from "@/lib/pauses";
import { HERO_HEIGHT, space } from "@/lib/theme";

// Your saved pauses (issue #51): what MoosPause asked, the reason you wrote
// and what you did next, newest first, grouped by day. Opened from the
// "Your pauses" row on Today.
//
// Pauses closed without an answer (`reflection: null`) are left out: they
// hold no reason, and reloaded tabs and rehearsals would fill the list with
// them.
export default function Pauses() {
	const query = usePauses();
	const data = query.data;
	// The spinner belongs to the pull only; a background refetch stays quiet.
	const [pulled, setPulled] = useState(false);
	const refresh = {
		refreshing: pulled,
		onRefresh: () => {
			setPulled(true);
			query.refetch().finally(() => setPulled(false));
		},
	};
	const now = new Date();
	const days = data ? groupByDay(data.pauses, now) : [];
	const count =
		data && data.pauses.length > 0
			? pauseCount(data.pauses.length, data.more)
			: null;
	// With nothing to show, a tall hero would look like a loaded screen.
	const short = !count && !query.isPending;
	useMoosaContext({ screen: "pauses", label: "Your pauses" });

	return (
		<Screen
			tabBar={false}
			refresh={refresh}
			hero={
				<Hero height={HERO_HEIGHT * (short ? 0.35 : 0.6)}>
					<BackButton onDark />
					<Text
						variant="title"
						tone="onDark"
						accessibilityRole="header"
						style={styles.title}
					>
						Your pauses
					</Text>
					{count ? (
						<BigNumber value={count.value} unit={count.unit} onDark />
					) : query.isPending ? (
						<BigNumber value="" onDark loading />
					) : null}
					<Text variant="body" tone="onDarkMuted" style={styles.lead}>
						What you told MoosPause, and what you did next.
					</Text>
				</Hero>
			}
		>
			{query.isError ? (
				<ErrorState
					message={
						data
							? "Your pauses couldn't refresh. You're looking at the last version Moosa has."
							: "Moosa couldn't load your pauses. Check your connection and try again."
					}
					onRetry={() => query.refetch()}
					retrying={query.isFetching}
				/>
			) : null}
			{data ? (
				days.length > 0 ? (
					days.map((day) => (
						<Section key={day.date} title={day.label}>
							<View style={styles.list}>
								{day.pauses.map((pause) => (
									<PauseCard key={pause.checkId} pause={pause} now={now} />
								))}
							</View>
						</Section>
					))
				) : (
					<Empty title="MoosPause is Moosa's Chrome extension. It pauses you at checkout and asks one question about your goals. The reasons you write there show up here." />
				)
			) : query.isPending ? (
				<>
					<Card variant="alt" style={styles.placeholder} />
					<Card variant="alt" style={styles.placeholder} />
				</>
			) : null}
		</Screen>
	);
}

const styles = StyleSheet.create({
	title: { marginTop: space.xxl, marginBottom: space.sm },
	lead: { marginTop: space.sm },
	list: { gap: space.rowGap },
	placeholder: { height: 160, marginTop: space.md },
});
