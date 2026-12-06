import type { NudgeCard } from "@moosa/shared";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { NudgeMap } from "@/components/nudges/NudgeMap";
import { StreakDots } from "@/components/nudges/StreakDots";
import {
	BigNumber,
	Button,
	Empty,
	ErrorState,
	GlassSheet,
	Group,
	GroupRow,
	Icon,
	type IconName,
	Loading,
	PillTabs,
	Text,
} from "@/components/ui";
import { SPARK } from "@/components/ui/glass";
import { formatMoney, splitMoney } from "@/lib/display";
import { settled, tap } from "@/lib/haptics";
import { timing } from "@/lib/motion";
import {
	isNotFound,
	useNudgeCard,
	useNudgeChoice,
	weekdayName,
} from "@/lib/nudges";
import { colors, radius, space } from "@/lib/theme";

type Place = NudgeCard["places"][number];
type Answer = { choice: "going" | "fine"; placeId: string | null };

const OSM_COPYRIGHT = "https://www.openstreetmap.org/copyright";
const fadeIn = FadeIn.duration(timing.fade.duration);

// The design system keeps middle dots out of copy; the server's detail line
// joins its parts with one.
const calm = (text: string) => text.replaceAll(" · ", ", ");
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * What "Show me" opens (#272): the place Moosa found for this pattern's
 * window, on a map beside the usual spot, with what it keeps for the goal.
 * "I'll go here" or "It's fine" answers it. Opened from the notification's
 * "It's fine" (`answered=fine`) it only confirms: that answer is already sent.
 */
export default function NudgePlace() {
	const params = useLocalSearchParams<{
		patternId: string;
		at?: string;
		answered?: string;
	}>();
	const answeredFine = params.answered === "fine";
	// Answered from the notification, the pattern is set aside and its card
	// would not load anyway, so it is not asked for.
	const card = useNudgeCard(answeredFine ? "" : params.patternId, params.at);
	const choose = useNudgeChoice();
	const [picked, setPicked] = useState<string | null>(null);
	const [answered, setAnswered] = useState<Answer | null>(
		answeredFine ? { choice: "fine", placeId: null } : null,
	);

	const data = card.data;
	const answer = answered ?? data?.choice ?? null;
	const place =
		data?.places.find((p) => p.placeId === (answer?.placeId ?? picked)) ??
		data?.places[0];
	const choosing = !!data && !!place && !answer;

	function send(choice: Answer["choice"]) {
		if (!data || !place || choose.isPending) return;
		const placeId = choice === "going" ? place.placeId : null;
		choose.mutate(
			{ patternId: data.pattern.id, placeId, choice, at: data.at },
			{
				onSuccess: () => {
					if (choice === "going") settled();
					else tap();
					setAnswered({ choice, placeId });
				},
			},
		);
	}

	const day = data ? weekdayName(new Date(data.at), true) : "";

	return (
		<GlassSheet
			variant="full"
			footer={
				choosing ? (
					<View style={styles.footer}>
						{choose.isError ? (
							<Text variant="label" tone="danger" style={styles.center}>
								That didn't go through. Try again?
							</Text>
						) : null}
						<Button
							label="I'll go here"
							onPress={() => send("going")}
							loading={choose.isPending && choose.variables?.choice === "going"}
							disabled={choose.isPending}
						/>
						<Button
							variant="ghost"
							label={`It's fine, I like my ${day} ${data?.usual.name ?? "usual"}`}
							onPress={() => send("fine")}
							loading={choose.isPending && choose.variables?.choice === "fine"}
							disabled={choose.isPending}
						/>
					</View>
				) : undefined
			}
		>
			{(close) => {
				if (answer?.choice === "fine")
					return (
						<Settled
							icon="checkmark"
							title="Got it. I won't bring this one up again."
							onDone={() => close()}
						/>
					);
				if (!data || !place) {
					if (card.isError && isNotFound(card.error))
						return (
							<Empty
								title="Moosa has nothing to suggest for this one right now."
								action={{ label: "Close", onPress: () => close() }}
							/>
						);
					if (card.isError)
						return (
							<ErrorState
								message="Moosa couldn't load this place. Try again?"
								onRetry={() => card.refetch()}
								retrying={card.isFetching}
							/>
						);
					return <Loading delay={400} />;
				}
				const walk = () => {
					tap();
					void Linking.openURL(place.routeUrl);
				};
				if (answer?.choice === "going")
					return (
						<Animated.View entering={fadeIn} style={styles.body}>
							<NudgeMap
								usual={data.usual}
								place={place}
								walkMinutes={place.walkMinutes}
							/>
							<Settled
								icon="checkmark"
								spark
								title="Nice. Pay there and Moosa counts it."
								line={`${place.name}, ${place.walkMinutes} min walk.`}
								onWalk={walk}
								onDone={() => close()}
							/>
						</Animated.View>
					);
				return (
					<Chooser
						card={data}
						place={place}
						day={day}
						onPick={(id) => {
							tap();
							setPicked(id);
						}}
						onWalk={walk}
					/>
				);
			}}
		</GlassSheet>
	);
}

function Chooser({
	card,
	place,
	day,
	onPick,
	onWalk,
}: {
	card: NudgeCard;
	place: Place;
	day: string;
	onPick: (placeId: string) => void;
	onWalk: () => void;
}) {
	const kept = splitMoney(place.saves);
	const names = card.places.map((p) => p.name);
	return (
		<View style={styles.body}>
			<View style={styles.head}>
				<Text variant="title" accessibilityRole="header">
					{card.pattern.title}
				</Text>
				<View style={styles.detail}>
					<Text variant="label">{calm(card.pattern.detail)}</Text>
					<StreakDots occasions={card.pattern.occasions} />
				</View>
			</View>

			<NudgeMap
				usual={card.usual}
				place={place}
				walkMinutes={place.walkMinutes}
			/>

			{card.places.length > 1 ? (
				<PillTabs
					options={names}
					value={place.name}
					onChange={(name) => {
						const next = card.places.find((p) => p.name === name);
						if (next && next.placeId !== place.placeId) onPick(next.placeId);
					}}
					onDark
				/>
			) : null}

			<Animated.View key={place.placeId} entering={fadeIn} style={styles.place}>
				<View style={styles.nameRow}>
					<View style={styles.grow}>
						<Text variant="title" numberOfLines={2}>
							{place.name}
						</Text>
						<Text variant="body" tone="muted">
							{`${cap(place.item)}, ${formatMoney(place.price)}`}
						</Text>
					</View>
					<WalkPill minutes={place.walkMinutes} onPress={onWalk} />
				</View>

				<View style={styles.rule} />

				<View
					accessible
					accessibilityLabel={`${kept.value} ${kept.unit} stays with you${card.goal ? `, toward ${card.goal.short}` : ""}`}
				>
					<BigNumber value={kept.value} unit={kept.unit} onDark />
					<Text variant="body">
						{card.goal
							? `Stays with ${card.goal.short} if you go here`
							: `Less than your usual ${card.usual.name}`}
					</Text>
				</View>
				<Text variant="label">
					{`About ${formatMoney(place.monthSaves)} a month if ${day}s go this way.`}
				</Text>
				<Text variant="label" tone="faint">
					{place.why}
				</Text>
			</Animated.View>

			{card.alsoNearby.length > 0 ? (
				<View style={styles.nearby}>
					<Text variant="caption" tone="muted">
						Also nearby
					</Text>
					<Group>
						{card.alsoNearby.slice(0, 3).map((n) => (
							<GroupRow
								key={n.name}
								title={n.name}
								detail={`${n.walkMinutes} min walk, ${n.fit}`}
							/>
						))}
					</Group>
					{card.attribution ? (
						<Pressable
							accessibilityRole="link"
							accessibilityHint="Opens the OpenStreetMap copyright page"
							onPress={() => void Linking.openURL(OSM_COPYRIGHT)}
							hitSlop={12}
							style={({ pressed }) => [
								styles.attribution,
								pressed && styles.pressed,
							]}
						>
							<Text variant="label" tone="faint">
								{card.attribution}
							</Text>
						</Pressable>
					) : null}
				</View>
			) : null}
		</View>
	);
}

/** The walking minutes, and the way into Maps' walking route. */
function WalkPill({
	minutes,
	onPress,
}: {
	minutes: number;
	onPress: () => void;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={`Walk there, ${minutes} minutes`}
			accessibilityHint="Opens the walking route in Maps"
			onPress={onPress}
			style={({ pressed }) => [styles.walk, pressed && styles.pressed]}
		>
			<Icon name="figure.walk" size={15} color={colors.onDark} />
			<Text variant="amount">{`${minutes} min`}</Text>
			<Icon
				name="arrow.up.right"
				size={11}
				weight="semibold"
				color={colors.onDarkFaint}
			/>
		</Pressable>
	);
}

/** After an answer: one mark, one line, and the way out. */
function Settled({
	icon,
	spark = false,
	title,
	line,
	onWalk,
	onDone,
}: {
	icon: IconName;
	spark?: boolean;
	title: string;
	line?: string;
	onWalk?: () => void;
	onDone: () => void;
}) {
	return (
		<Animated.View
			entering={fadeIn}
			style={styles.settled}
			accessibilityLiveRegion="polite"
		>
			<View style={[styles.mark, spark ? styles.markSpark : styles.markQuiet]}>
				<Icon
					name={icon}
					size={26}
					weight="semibold"
					color={spark ? colors.text : colors.onDark}
				/>
			</View>
			<View style={styles.settledText}>
				<Text variant="title" style={styles.center} accessibilityRole="header">
					{title}
				</Text>
				{line ? (
					<Text variant="body" tone="muted" style={styles.center}>
						{line}
					</Text>
				) : null}
			</View>
			<View style={styles.settledActions}>
				{onWalk ? <Button label="Walk there" onPress={onWalk} /> : null}
				<Button
					variant={onWalk ? "ghost" : "primary"}
					label="Done"
					onPress={onDone}
				/>
			</View>
		</Animated.View>
	);
}

const MARK = 64;

const styles = StyleSheet.create({
	body: { gap: space.lg },
	head: { gap: space.xs },
	detail: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.md,
	},
	place: {
		gap: space.md,
		padding: space.lg,
		borderRadius: radius.md,
		backgroundColor: colors.onDarkTrack,
	},
	nameRow: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
	grow: { flex: 1, gap: 2 },
	rule: {
		height: StyleSheet.hairlineWidth,
		backgroundColor: colors.onDarkLine,
	},
	walk: {
		flexDirection: "row",
		alignItems: "center",
		gap: 6,
		minHeight: 44,
		paddingHorizontal: space.md,
		borderRadius: radius.pill,
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	nearby: { gap: space.sm },
	attribution: {
		alignSelf: "flex-start",
		minHeight: 28,
		justifyContent: "center",
	},
	pressed: { opacity: 0.7 },
	footer: { gap: space.xs },
	center: { textAlign: "center" },
	settled: {
		alignItems: "center",
		gap: space.xl,
		paddingTop: space.xxxl,
	},
	settledText: { gap: space.sm, paddingHorizontal: space.lg },
	settledActions: { alignSelf: "stretch", gap: space.xs },
	mark: {
		width: MARK,
		height: MARK,
		borderRadius: MARK / 2,
		alignItems: "center",
		justifyContent: "center",
	},
	markSpark: { backgroundImage: SPARK },
	markQuiet: {
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
});
