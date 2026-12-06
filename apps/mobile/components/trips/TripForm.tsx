import { TRIP_DAYS_MAX, TRIP_TITLE_MAX } from "@moosa/shared";
import {
	type ComponentRef,
	type ReactNode,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Chip } from "@/components/onboarding/Chip";
import { Field } from "@/components/onboarding/Field";
import { Button, Text } from "@/components/ui";
import { shiftDate } from "@/lib/days-plan";
import { localDate } from "@/lib/display";
import { settled, tap } from "@/lib/haptics";
import { shortDay } from "@/lib/patterns";
import { space } from "@/lib/theme";
import { tripError, useCreateTrip } from "@/lib/trips";
import {
	dayCount,
	daysBetween,
	defaultTo,
	tripCopy,
	tripDates,
} from "@/lib/trips-copy";

/** How many months ahead a trip can start. */
const MONTHS_AHEAD = 12;

/** The coming Friday (a weekend away), or today when it is one. */
function nextFriday(today: string): string {
	const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
	return shiftDate(today, (5 - weekday + 7) % 7);
}

/** "2027-01": the months a trip can start in, this one first. */
function monthsFrom(today: string): string[] {
	const [y = 1970, m = 1] = today.split("-").map(Number);
	return Array.from({ length: MONTHS_AHEAD }, (_, i) => {
		const at = new Date(Date.UTC(y, m - 1 + i, 1));
		return at.toISOString().slice(0, 7);
	});
}

/** "Jan", or "Jan 2027" outside this year. */
function monthName(month: string, today: string): string {
	const name = shortDay(`${month}-01`).split(" ")[2] ?? month;
	return month.slice(0, 4) === today.slice(0, 4)
		? name
		: `${name} ${month.slice(0, 4)}`;
}

/** The days of `month` still to come. */
function daysOf(month: string, today: string): string[] {
	const days: string[] = [];
	for (let d = `${month}-01`; d.startsWith(month); d = shiftDate(d, 1))
		if (d >= today) days.push(d);
	return days;
}

/** "Fri 15": the month is already picked above. */
const dayLabel = (date: string) => shortDay(date).replace(/ \S+$/, "");

/**
 * A horizontal row of chips that keeps the selected one in view: on open, and
 * whenever the selection changes. Each chip's x is measured as it lays out.
 */
function ChipRow({
	selected,
	items,
	...rest
}: {
	selected: string;
	items: { key: string; chip: ReactNode }[];
	accessibilityLabel: string;
}) {
	const ref = useRef<ComponentRef<typeof ScrollView>>(null);
	const xs = useRef(new Map<string, number>());
	const reveal = useCallback(
		(animated: boolean) => {
			const x = xs.current.get(selected);
			if (x !== undefined)
				ref.current?.scrollTo({ x: Math.max(0, x - space.xl), animated });
		},
		[selected],
	);
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the selection moves
	useEffect(() => reveal(true), [selected, reveal]);
	return (
		<ScrollView
			ref={ref}
			horizontal
			showsHorizontalScrollIndicator={false}
			contentContainerStyle={styles.row}
			accessibilityRole="radiogroup"
			keyboardShouldPersistTaps="handled"
			{...rest}
		>
			{items.map((it) => (
				<View
					key={it.key}
					onLayout={(e) => {
						xs.current.set(it.key, e.nativeEvent.layout.x);
						if (it.key === selected) reveal(false);
					}}
				>
					{it.chip}
				</View>
			))}
		</ScrollView>
	);
}

/**
 * A trip or a few days away (#269): where, and from when to when. Moosa
 * forecasts the rest. From picks a month, then a day; To defaults to two
 * days later and offers the days a trip can run to.
 */
export function TripForm({ onDone }: { onDone: (id: string) => void }) {
	const today = localDate(new Date());
	const create = useCreateTrip();
	const [title, setTitle] = useState("");
	const [from, setFrom] = useState(() => nextFriday(today));
	const [to, setTo] = useState(() => defaultTo(nextFriday(today)));
	const [month, setMonth] = useState(from.slice(0, 7));
	const [tried, setTried] = useState(false);
	const titleError = tried && !title.trim() ? tripCopy.titleMissing : undefined;
	const toDays = Array.from({ length: TRIP_DAYS_MAX }, (_, i) =>
		shiftDate(from, i),
	);

	function pickFrom(d: string) {
		tap();
		// The trip keeps its length when it moves.
		const length = Math.max(0, daysBetween(from, to));
		setFrom(d);
		setTo(shiftDate(d, length));
	}

	function submit() {
		setTried(true);
		if (!title.trim()) return;
		create.mutate(
			{ title: title.trim(), from, to },
			{
				onSuccess: (trip) => {
					settled();
					onDone(trip.id);
				},
			},
		);
	}

	return (
		<View style={styles.wrap}>
			<Field
				label={tripCopy.titleLabel}
				placeholder={tripCopy.titlePlaceholder}
				value={title}
				onChangeText={setTitle}
				maxLength={TRIP_TITLE_MAX}
				autoFocus
				autoCapitalize="sentences"
				returnKeyType="done"
				error={titleError}
			/>

			<View style={styles.group}>
				<Text variant="label">{tripCopy.from}</Text>
				<ChipRow
					accessibilityLabel="Month"
					selected={month}
					items={monthsFrom(today).map((m) => ({
						key: m,
						chip: (
							<Chip
								role="radio"
								label={monthName(m, today)}
								selected={m === month}
								onPress={() => {
									tap();
									setMonth(m);
								}}
							/>
						),
					}))}
				/>
				<ChipRow
					key={month}
					accessibilityLabel="First day"
					selected={from}
					items={daysOf(month, today).map((d) => ({
						key: d,
						chip: (
							<Chip
								role="radio"
								label={dayLabel(d)}
								selected={d === from}
								onPress={() => pickFrom(d)}
							/>
						),
					}))}
				/>
			</View>

			<View style={styles.group}>
				<Text variant="label">{tripCopy.to}</Text>
				<ChipRow
					key={from}
					accessibilityLabel="Last day"
					selected={to}
					items={toDays.map((d) => ({
						key: d,
						chip: (
							<Chip
								role="radio"
								label={d === from ? "Same day" : shortDay(d)}
								selected={d === to}
								onPress={() => {
									tap();
									setTo(d);
								}}
							/>
						),
					}))}
				/>
				<Text variant="label" tone="muted">
					{`${tripDates(from, to)} · ${dayCount(daysBetween(from, to) + 1)}`}
				</Text>
			</View>

			{create.isError ? (
				<Text variant="label" tone="danger">
					{tripError(create.error)}
				</Text>
			) : null}
			<Button
				label={tripCopy.save}
				loading={create.isPending}
				onPress={submit}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: space.xl },
	group: { gap: space.sm },
	row: { flexDirection: "row", gap: space.sm, paddingRight: space.lg },
});
