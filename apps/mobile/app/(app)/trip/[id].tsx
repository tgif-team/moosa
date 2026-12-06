import type { Trip, TripLine, TripPurchase } from "@moosa/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { BucketCard } from "@/components/trips/BucketCard";
import {
	BackButton,
	BigNumber,
	Button,
	Card,
	Empty,
	ErrorState,
	Group,
	GroupRow,
	Hero,
	Icon,
	ScoreBar,
	Screen,
	Section,
	Text,
} from "@/components/ui";
import { unitsShown, wholeUnits } from "@/lib/days-plan";
import { localDate, splitMoney } from "@/lib/display";
import { settled, tap } from "@/lib/haptics";
import { shortDay } from "@/lib/patterns";
import { base, colors, HERO_HEIGHT, space } from "@/lib/theme";
import { isNotFound } from "@/lib/transactions";
import {
	tripError,
	useAnswerTripMatch,
	useRemoveTrip,
	useSetTripLine,
	useStartBucket,
	useTrip,
} from "@/lib/trips";
import {
	biggestGap,
	costLabel,
	goalEffect,
	KIND_ICON,
	monthLine,
	nightCount,
	offerLine,
	offerTooBig,
	share,
	spentLine,
	totalLine,
	tripCopy,
	tripMoney,
	tripSpan,
	tripWhen,
} from "@/lib/trips-copy";

/** How long "Taken out of the trip" offers its undo. */
const UNDO_MS = 5000;

const purchaseDay = (iso: string) => shortDay(localDate(new Date(iso)));

/**
 * One trip (#269): what it could cost, what it does to the month, a bucket
 * for it, then on and after the trip what it really cost. Each part shows
 * only when it applies.
 */
export default function TripScreen() {
	const { id } = useLocalSearchParams<{ id: string }>();
	const router = useRouter();
	const query = useTrip(id);
	const trip = query.data;
	const today = localDate(new Date());
	const failed = !trip && query.isError;
	const back = () => (router.canGoBack() ? router.back() : router.replace("/"));
	const figure = trip
		? splitMoney({
				amount: String(trip.phase === "ahead" ? trip.forecast : trip.spent),
				currency: trip.currency,
			})
		: null;

	return (
		<Screen
			tabBar={false}
			refresh={trip ? () => query.refetch() : undefined}
			hero={
				<Hero height={HERO_HEIGHT * (failed ? 0.3 : 0.66)}>
					<BackButton onDark />
					{trip ? (
						<>
							<View style={styles.heroTop}>
								<Icon
									name={KIND_ICON[trip.kind]}
									size={18}
									color={colors.onDarkMuted}
								/>
								<Text variant="label" tone="onDarkMuted">
									{tripWhen(trip, today)}
								</Text>
							</View>
							<Text
								variant="title"
								tone="onDark"
								accessibilityRole="header"
								numberOfLines={2}
							>
								{trip.title}
							</Text>
							<Text variant="body" tone="onDarkMuted">
								{trip.nights > 0
									? `${tripSpan(trip)}, ${nightCount(trip.nights)}`
									: tripSpan(trip)}
							</Text>
							{figure ? (
								<View style={styles.heroFigure}>
									<Text variant="label" tone="onDarkMuted">
										{costLabel(trip.phase)}
									</Text>
									<BigNumber value={figure.value} unit={figure.unit} onDark />
									{trip.phase === "after" ? (
										<Text variant="label" tone="onDarkMuted">
											{`Forecast ${tripMoney(trip.forecast, trip.currency)}`}
										</Text>
									) : null}
								</View>
							) : null}
						</>
					) : query.isPending ? (
						<View style={styles.heroFigure}>
							<BigNumber value="" onDark loading />
						</View>
					) : null}
				</Hero>
			}
		>
			{trip ? (
				<TripBody trip={trip} onRemoved={back} />
			) : query.isError ? (
				isNotFound(query.error) ? (
					<Empty
						title={tripCopy.gone}
						action={{ label: "Back", onPress: back }}
					/>
				) : (
					<ErrorState
						message={tripCopy.loadFailed}
						onRetry={() => query.refetch()}
						retrying={query.isFetching}
					/>
				)
			) : (
				<View style={styles.placeholders}>
					<Card variant="alt" style={styles.placeholder} />
					<Card variant="alt" style={styles.placeholder} />
				</View>
			)}
		</Screen>
	);
}

function TripBody({ trip, onRemoved }: { trip: Trip; onRemoved: () => void }) {
	const setLine = useSetTripLine(trip.id);
	const start = useStartBucket(trip.id);
	const match = useAnswerTripMatch(trip.id);
	const remove = useRemoveTrip(trip.id);
	const money = (n: number) => tripMoney(n, trip.currency);
	const after = trip.phase === "after";

	function edit(line: TripLine) {
		tap();
		Alert.prompt(
			tripCopy.editTitle,
			`${line.label}. ${tripCopy.editBody}`,
			(text) => {
				const n = wholeUnits(text ?? "");
				if (n !== null) setLine.mutate({ key: line.key, amount: n });
			},
			"plain-text",
			unitsShown(line.amount),
			"number-pad",
		);
	}

	function answer(p: TripPurchase, a: "in" | "out") {
		tap();
		match.mutate({ transactionId: p.id, answer: a });
	}

	// "Not the trip" can be taken back for a few seconds.
	const [undo, setUndo] = useState<TripPurchase | null>(null);
	const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
	useEffect(
		() => () => void (undoTimer.current && clearTimeout(undoTimer.current)),
		[],
	);
	function takeOut(p: TripPurchase) {
		answer(p, "out");
		setUndo(p);
		if (undoTimer.current) clearTimeout(undoTimer.current);
		undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
	}
	function putBack(p: TripPurchase) {
		if (undoTimer.current) clearTimeout(undoTimer.current);
		setUndo(null);
		answer(p, "in");
	}

	function confirmRemove() {
		tap();
		Alert.alert(tripCopy.removeTitle, tripCopy.removeBody, [
			{ text: tripCopy.cancel, style: "cancel" },
			{
				text: tripCopy.remove,
				style: "destructive",
				onPress: () => remove.mutate(undefined, { onSuccess: onRemoved }),
			},
		]);
	}

	const gap = trip.actual ? biggestGap(trip.actual) : null;
	// A purchase just taken out keeps its place while its undo lasts, so
	// nothing shifts under the finger and the undo is where the tap was.
	const shown =
		undo && !trip.purchases.some((p) => p.id === undo.id)
			? [...trip.purchases, undo]
			: trip.purchases;
	const purchases = [...shown].sort((a, b) =>
		b.occurredAt.localeCompare(a.occurredAt),
	);

	return (
		<>
			{/* After the trip, what it really cost comes first. */}
			{after && trip.actual ? (
				<Section title={tripCopy.actual}>
					<Group>
						{trip.actual.map((a) => (
							<GroupRow
								key={a.key}
								title={a.label}
								detail={`Forecast ${money(a.forecast)}`}
								trailing={
									<Text
										variant="amount"
										style={a.key === gap ? styles.bold : undefined}
									>
										{money(a.actual)}
									</Text>
								}
							/>
						))}
						<GroupRow
							title="Altogether"
							detail={`Forecast ${money(trip.forecast)}`}
							trailing={
								<Text variant="amount" style={styles.bold}>
									{money(trip.spent)}
								</Text>
							}
						/>
					</Group>
					{trip.learned ? (
						<Card variant="highlight" style={styles.learned}>
							<Icon name="lightbulb" size={18} color={colors.text} />
							<Text variant="body" tone="default" style={styles.flex}>
								{trip.learned}
							</Text>
						</Card>
					) : null}
				</Section>
			) : null}

			{!after ? (
				<Section title={tripCopy.cost}>
					<Group>
						{trip.lines.map((l) => (
							<GroupRow
								key={l.key}
								title={l.label}
								detail={l.basis ?? "Your figure"}
								trailing={<Text variant="amount">{money(l.amount)}</Text>}
								onPress={() => edit(l)}
								accessibilityLabel={`${l.label}, ${money(l.amount)}. Change it`}
							/>
						))}
						<GroupRow
							title="Altogether"
							trailing={
								<Text variant="amount" style={styles.bold}>
									{totalLine(trip.forecast, trip.currency)}
								</Text>
							}
						/>
					</Group>
					<Text variant="label" tone={setLine.isError ? "danger" : "muted"}>
						{setLine.isError ? tripError(setLine.error) : tripCopy.costHint}
					</Text>
				</Section>
			) : null}

			{trip.month && !after ? (
				<Section title={tripCopy.month}>
					<Card style={styles.month}>
						<Text variant="amount" tone="default">
							{monthLine(trip.month, trip.currency)}
						</Text>
						{trip.month.goals.map((g) => (
							<View key={g.id} style={styles.goal}>
								<Icon
									name={
										g.onTrack ? "checkmark.circle" : "arrow.down.right.circle"
									}
									size={16}
									color={g.onTrack ? colors.violet : colors.textMuted}
								/>
								<Text variant="body" tone="muted" style={styles.flex}>
									{goalEffect(g)}
								</Text>
							</View>
						))}
					</Card>
				</Section>
			) : null}

			{trip.bucketOffer ? (
				<Card variant="highlight" style={styles.offer}>
					<Text variant="title" tone="default">
						{offerLine(trip.bucketOffer.perDay, trip.from, trip.currency)}
					</Text>
					<Text variant="body" tone="default">
						{tripCopy.bucketNote}
					</Text>
					{start.isError ? (
						<Text variant="label" tone="danger">
							{tripError(start.error)}
						</Text>
					) : null}
					{offerTooBig(trip.month) ? (
						<Text variant="body" tone="default">
							{tripCopy.makeItFit}
						</Text>
					) : null}
					<Button
						label={
							offerTooBig(trip.month)
								? tripCopy.startAnyway
								: tripCopy.startBucket
						}
						variant={offerTooBig(trip.month) ? "secondary" : "primary"}
						loading={start.isPending}
						onPress={() => {
							tap();
							start.mutate(undefined, { onSuccess: () => settled() });
						}}
					/>
				</Card>
			) : trip.bucket && !after ? (
				<Section title={tripCopy.bucket}>
					<BucketCard trip={trip} />
					<Text variant="label" tone="muted">
						{tripCopy.bucketNote}
					</Text>
				</Section>
			) : null}

			{trip.asks.length > 0 ? (
				<Section title={tripCopy.part(trip.title)}>
					<Group>
						{trip.asks.map((p) => (
							<GroupRow
								key={p.id}
								title={p.title}
								detail={`${purchaseDay(p.occurredAt)}, ${money(p.amount)}`}
								trailing={
									<View style={styles.answers}>
										<SmallButton
											label={tripCopy.no}
											a11y={`${p.title} is not part of ${trip.title}`}
											onPress={() => answer(p, "out")}
										/>
										<SmallButton
											label={tripCopy.yes}
											a11y={`${p.title} is part of ${trip.title}`}
											strong
											onPress={() => answer(p, "in")}
										/>
									</View>
								}
							/>
						))}
					</Group>
				</Section>
			) : null}

			{trip.phase !== "ahead" ? (
				<Section title={tripCopy.spent}>
					<Card style={styles.spent}>
						{/* Animated: it is measured before the first paint, so a bar
						    past 100% is drawn full and not empty until a layout. */}
						<ScoreBar
							animated
							value={Math.min(
								1,
								Math.max(0.02, share(trip.spent, trip.forecast)),
							)}
							accessibilityLabel={spentLine(
								trip.spent,
								trip.forecast,
								trip.currency,
							)}
						/>
						<Text variant="label" tone="muted">
							{spentLine(trip.spent, trip.forecast, trip.currency)}
						</Text>
					</Card>
					{purchases.length > 0 ? (
						<Group>
							{purchases.map((p) => {
								const out = undo?.id === p.id;
								return (
									<GroupRow
										key={p.id}
										title={p.title}
										detail={
											out
												? tripCopy.takenOut(trip.title)
												: purchaseDay(p.occurredAt)
										}
										trailing={
											<View
												style={styles.paid}
												accessibilityLiveRegion={out ? "polite" : undefined}
											>
												<Text variant="amount" tone={out ? "muted" : undefined}>
													{money(p.amount)}
												</Text>
												{out ? (
													<SmallButton
														label={tripCopy.undo}
														a11y={`Put ${p.title} back in ${trip.title}`}
														strong
														onPress={() => putBack(p)}
													/>
												) : (
													<SmallButton
														label={tripCopy.notTrip}
														a11y={tripCopy.notPart(trip.title)}
														onPress={() => takeOut(p)}
													/>
												)}
											</View>
										}
									/>
								);
							})}
						</Group>
					) : (
						<Text variant="label" tone="muted">
							{tripCopy.noneYet}
						</Text>
					)}
				</Section>
			) : null}

			{match.isError ? (
				<Text variant="label" tone="danger">
					{tripError(match.error)}
				</Text>
			) : null}

			<View style={styles.remove}>
				{remove.isError ? (
					<Text variant="label" tone="danger" style={styles.center}>
						{tripError(remove.error)}
					</Text>
				) : null}
				<Button
					label={tripCopy.remove}
					variant="ghost"
					loading={remove.isPending}
					onPress={confirmRemove}
				/>
			</View>
		</>
	);
}

/** "Yes" / "No" beside a booking: small pills, the yes in ink. */
function SmallButton({
	label,
	a11y,
	strong = false,
	onPress,
}: {
	label: string;
	a11y: string;
	strong?: boolean;
	onPress: () => void;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={a11y}
			hitSlop={6}
			onPress={onPress}
			style={({ pressed }) => [
				base.pill,
				styles.small,
				strong ? styles.smallStrong : styles.smallSoft,
				pressed && styles.pressed,
			]}
		>
			<Text variant="tag" tone={strong ? "onDark" : "default"}>
				{label}
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	heroTop: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.sm,
		marginTop: space.xxl,
		marginBottom: space.xs,
	},
	heroFigure: { marginTop: space.lg, gap: 2 },
	placeholders: { marginTop: space.xl, gap: space.rowGap },
	placeholder: { height: 56 },
	bold: { fontWeight: "700" },
	flex: { flex: 1 },
	learned: { flexDirection: "row", gap: space.md, alignItems: "flex-start" },
	month: { gap: space.md },
	goal: { flexDirection: "row", alignItems: "center", gap: space.sm },
	offer: { gap: space.md, marginTop: space.xl },
	answers: { flexDirection: "row", gap: space.sm },
	small: {
		minHeight: 32,
		minWidth: 48,
		paddingHorizontal: space.md,
		alignItems: "center",
		justifyContent: "center",
	},
	smallStrong: { backgroundColor: colors.text },
	smallSoft: { backgroundColor: colors.surfaceAlt },
	pressed: { opacity: 0.6 },
	spent: { gap: space.sm },
	paid: { alignItems: "flex-end", gap: 2 },
	remove: { marginTop: space.xl, gap: space.sm },
	center: { textAlign: "center" },
});
