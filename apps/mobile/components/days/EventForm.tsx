import { DAY_EVENT_TITLE_MAX } from "@moosa/shared";
import * as Calendar from "expo-calendar";
import { useState } from "react";
import { Alert, ScrollView, StyleSheet, Switch, View } from "react-native";
import { Chip } from "@/components/onboarding/Chip";
import { Field } from "@/components/onboarding/Field";
import { Button, Text } from "@/components/ui";
import { useAddDayEvent, useAddPlanSpend } from "@/lib/days-data";
import {
	clockOf,
	DURATIONS,
	dayName,
	defaultStart,
	eventDates,
	START_TIMES,
	unitsShown,
	wholeUnits,
} from "@/lib/days-plan";
import { localDate } from "@/lib/display";
import { settled, tap } from "@/lib/haptics";
import { colors, space, type } from "@/lib/theme";

/** "Any time" is a spend with no hour (today and ahead); "All day" has no hours either. */
type Slot = number | "any" | "all_day";

/**
 * An event Moosa didn't see, or one you are planning (#268): what, which
 * day, when, and what it could cost. Without a figure Moosa estimates it
 * from your history. Added events count like your calendar's everywhere
 * (your score, patterns, Ask Moosa); "Also put it in my iPhone calendar"
 * writes it there too.
 */
export function EventForm({
	date: initial,
	onDone,
}: {
	date: string | null;
	onDone: () => void;
}) {
	const today = localDate(new Date());
	const addEvent = useAddDayEvent();
	const [date, setDate] = useState(initial ?? today);
	const addSpend = useAddPlanSpend(date);
	const [title, setTitle] = useState("");
	const [slot, setSlot] = useState<Slot>(() =>
		defaultStart(initial ?? today, today, new Date()),
	);
	const [duration, setDuration] = useState(60);
	const [cost, setCost] = useState("");
	const [phone, setPhone] = useState(false);
	const [tried, setTried] = useState(false);
	const dates = eventDates(today, initial);
	const ahead = date >= today;
	const expected = wholeUnits(cost);
	const titleError = tried && !title.trim() ? "Add what it is." : undefined;
	const costError =
		tried && slot === "any" && expected === null
			? "Add about what it will cost."
			: undefined;
	const saving = addEvent.isPending || addSpend.isPending;

	async function toPhone(startMin: number | null, endMin: number | null) {
		try {
			const permission = await Calendar.requestCalendarPermissions();
			if (!permission.granted) {
				Alert.alert(
					"Saved in Moosa",
					"Moosa can't write to your iPhone calendar, so it's only in Moosa. You can allow it in the Settings app.",
				);
				return;
			}
			const [y = 1970, m = 1, d = 1] = date.split("-").map(Number);
			const at = (min: number) => new Date(y, m - 1, d, 0, min);
			await Calendar.getDefaultCalendarSync().createEvent({
				title: title.trim(),
				startDate: at(startMin ?? 0),
				endDate: at(endMin ?? 1440),
				allDay: startMin === null,
			});
		} catch {
			Alert.alert(
				"Saved in Moosa",
				"Your iPhone calendar didn't take it, so it's only in Moosa.",
			);
		}
	}

	function submit() {
		setTried(true);
		if (!title.trim() || (slot === "any" && expected === null)) return;
		if (slot === "any") {
			addSpend.mutate(
				{ title: title.trim(), expected: expected ?? 0 },
				{
					onSuccess: () => {
						settled();
						onDone();
					},
				},
			);
			return;
		}
		const startMin = slot === "all_day" ? null : slot;
		const endMin = slot === "all_day" ? null : slot + duration;
		addEvent.mutate(
			{
				date,
				title: title.trim(),
				startMin,
				endMin,
				...(expected !== null && ahead ? { expected } : {}),
			},
			{
				onSuccess: async () => {
					if (phone) await toPhone(startMin, endMin);
					settled();
					onDone();
				},
			},
		);
	}

	const slots: Slot[] = [
		...(ahead ? (["any"] as const) : []),
		"all_day",
		...START_TIMES,
	];

	return (
		<View style={styles.wrap}>
			<Field
				label="What"
				placeholder="e.g. Dinner with friends"
				value={title}
				onChangeText={setTitle}
				maxLength={DAY_EVENT_TITLE_MAX}
				autoFocus
				autoCapitalize="sentences"
				returnKeyType="done"
				error={titleError}
			/>

			<View style={styles.group}>
				<Text variant="label">Day</Text>
				<View accessibilityRole="radiogroup" style={styles.chips}>
					{dates.map((d) => (
						<Chip
							key={d}
							role="radio"
							label={dayName(d, today)}
							selected={d === date}
							onPress={() => {
								tap();
								setDate(d);
								if (d < today && slot === "any") setSlot(9 * 60);
							}}
						/>
					))}
				</View>
			</View>

			<View style={styles.group}>
				<Text variant="label">When</Text>
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerStyle={styles.row}
					accessibilityRole="radiogroup"
				>
					{slots.map((s) => (
						<Chip
							key={String(s)}
							role="radio"
							label={
								s === "any"
									? "Any time"
									: s === "all_day"
										? "All day"
										: clockOf(s)
							}
							selected={s === slot}
							onPress={() => {
								tap();
								setSlot(s);
							}}
						/>
					))}
				</ScrollView>
			</View>

			{typeof slot === "number" ? (
				<View style={styles.group}>
					<Text variant="label">How long</Text>
					<View accessibilityRole="radiogroup" style={styles.chips}>
						{DURATIONS.map((d) => (
							<Chip
								key={d.min}
								role="radio"
								label={d.label}
								selected={d.min === duration}
								onPress={() => {
									tap();
									setDuration(d.min);
								}}
							/>
						))}
					</View>
				</View>
			) : null}

			{ahead ? (
				<Field
					label={
						slot === "any"
							? "About what it will cost (Ft)"
							: "What it could cost (Ft, optional)"
					}
					placeholder={
						slot === "any" ? "0" : "Moosa estimates it from your history"
					}
					value={unitsShown(expected)}
					onChangeText={setCost}
					keyboardType="number-pad"
					maxLength={12}
					error={costError}
					style={styles.amount}
				/>
			) : null}

			{slot !== "any" ? (
				<View style={styles.switchRow}>
					<View style={styles.flex}>
						<Text variant="amount">Also put it in my iPhone calendar</Text>
						<Text variant="label">
							Your iPhone may ask once to let Moosa add events.
						</Text>
					</View>
					<Switch
						accessibilityLabel="Also put it in my iPhone calendar"
						value={phone}
						onValueChange={setPhone}
						trackColor={{ false: colors.onDarkLine, true: colors.indigo }}
						ios_backgroundColor={colors.onDarkLine}
					/>
				</View>
			) : null}

			{addEvent.isError || addSpend.isError ? (
				<Text variant="label" tone="danger">
					That didn't save. Check your connection and try again.
				</Text>
			) : null}
			<Button
				label={ahead ? "Add to the plan" : "Add to the day"}
				loading={saving}
				onPress={submit}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	wrap: { gap: space.xl },
	group: { gap: space.sm },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	row: { flexDirection: "row", gap: space.sm, paddingRight: space.lg },
	switchRow: { flexDirection: "row", alignItems: "center", gap: space.lg },
	flex: { flex: 1 },
	amount: {
		fontSize: type.stat.fontSize,
		fontWeight: type.stat.fontWeight,
		fontVariant: type.stat.fontVariant,
	},
});
