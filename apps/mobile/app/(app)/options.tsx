import { categoryWords, type MoosaOption } from "@moosa/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Alert, Linking, Platform, StyleSheet, View } from "react-native";
import {
	BackButton,
	Button,
	Card,
	Empty,
	ErrorState,
	Hero,
	Loading,
	Screen,
	Text,
} from "@/components/ui";
import { formatMoney, keepAmountsTogether } from "@/lib/display";
import { useLocationSwitch } from "@/lib/location";
import { usePlaceOptions } from "@/lib/options";
import { campusNote, fromCampus, mapsUrl, walkLabel } from "@/lib/options-core";
import { HERO_HEIGHT, space } from "@/lib/theme";

// Places for one category, opened by a tap on a heads-up or a nudge push. The
// push cannot say where you are; this screen reads the position when it opens.
export default function Options() {
	const params = useLocalSearchParams<{
		category?: string;
		messageId?: string;
	}>();
	const category = params.category ?? "";
	const router = useRouter();
	const query = usePlaceOptions(category, params.messageId);
	const { on } = useLocationSwitch();
	const data = query.data;
	const campus = data ? fromCampus(data.options, data.located) : false;
	const note = data ? campusNote(campus, data.located, on) : null;
	// Nothing is claimed about where until there is a place to show or the
	// position is known to be missing.
	const title =
		data && (campus || data.options.length > 0)
			? campus
				? "Places near campus"
				: "Places near you"
			: "Places for you";

	return (
		<Screen
			tabBar={false}
			hero={
				<Hero height={HERO_HEIGHT * 0.5}>
					<BackButton onDark />
					<Text
						variant="title"
						tone="onDark"
						accessibilityRole="header"
						style={styles.title}
					>
						{title}
					</Text>
					{category ? (
						<Text variant="body" tone="onDarkMuted">
							{`For ${categoryWords(category)}.`}
						</Text>
					) : null}
				</Hero>
			}
		>
			{note ? (
				<Text variant="body" tone="muted">
					{note}
				</Text>
			) : null}
			{data ? (
				data.options.length > 0 ? (
					data.options.map((option) => (
						<Place key={option.placeId} option={option} campus={campus} />
					))
				) : (
					<Empty title="No place on Moosa's list fits right now." />
				)
			) : query.isError ? (
				<ErrorState
					message="Moosa couldn't load places. Check your connection and try again."
					onRetry={() => query.refetch()}
					retrying={query.isFetching}
				/>
			) : category ? (
				<Loading label="Looking for places…" />
			) : (
				<Empty title="No place on Moosa's list fits right now." />
			)}
			<View style={styles.ask}>
				<Button
					variant="secondary"
					label="Ask Moosa"
					onPress={() => router.push("/moosa")}
				/>
			</View>
		</Screen>
	);
}

function Place({ option, campus }: { option: MoosaOption; campus: boolean }) {
	function openMaps() {
		Linking.openURL(mapsUrl(option.name, Platform.OS)).catch(() =>
			Alert.alert("Couldn't open Maps", `Search for ${option.name} there.`),
		);
	}
	return (
		<Card style={styles.place}>
			<Text variant="title">{option.name}</Text>
			<Text variant="body">{keepAmountsTogether(option.line)}</Text>
			<Text variant="label">
				{`${formatMoney(option.price)} · ${walkLabel(option.walkMinutes, campus)}`}
			</Text>
			<Button label="Open in Maps" onPress={openMaps} />
		</Card>
	);
}

const styles = StyleSheet.create({
	title: { marginTop: space.xxl, marginBottom: space.sm },
	place: { gap: space.sm },
	ask: { marginTop: space.xl },
});
