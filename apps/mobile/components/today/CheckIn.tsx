import {
	CHECKIN_FEEL_LABELS,
	CHECKIN_FEELS,
	CHECKIN_NOTE_MAX,
	CHECKIN_TAG_LABELS,
	CHECKIN_TAGS,
	CHECKIN_TAGS_MAX,
	type Checkin,
	type CheckinFeel,
	type CheckinTag,
} from "@moosa/shared";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Chip } from "@/components/onboarding/Chip";
import { Button, Card, Text, TextField } from "@/components/ui";
import { useCheckin, useSaveCheckin } from "@/lib/checkin";
import { checkinCopy, checkinSummary } from "@/lib/checkin-copy";
import { tap } from "@/lib/haptics";
import { base, colors, space } from "@/lib/theme";

/**
 * The morning check-in (#66) on Today, about yesterday. Two taps finish it:
 * how the day felt, then a tag. Each tap saves. Answered, it folds to one
 * line with Edit. It never changes the score; the insight reflects it.
 * A new day brings a fresh card, so skipping it costs nothing.
 */
export function CheckIn({
	date,
	onDone,
}: {
	date: string;
	/** #237: "Done" pressed, so Today's task slot can move on. */
	onDone?: () => void;
}) {
	const query = useCheckin(date);
	// Wait for the saved answer, so the card opens in the right shape.
	if (query.isPending || query.isError) return null;
	return <CheckInCard date={date} saved={query.data.checkin} onDone={onDone} />;
}

function CheckInCard({
	date,
	saved,
	onDone,
}: {
	date: string;
	saved: Checkin | null;
	onDone?: () => void;
}) {
	const save = useSaveCheckin(date);
	const [open, setOpen] = useState(saved === null);
	const [feel, setFeel] = useState<CheckinFeel | null>(saved?.feel ?? null);
	const [tags, setTags] = useState<CheckinTag[]>(saved?.tags ?? []);
	const [note, setNote] = useState(saved?.note ?? "");

	const send = (next: { feel: CheckinFeel; tags: CheckinTag[] }) =>
		save.mutate({ feel: next.feel, tags: next.tags });

	const pickFeel = (f: CheckinFeel) => {
		tap();
		setFeel(f);
		send({ feel: f, tags });
	};
	const toggleTag = (t: CheckinTag) => {
		if (!feel) return;
		const on = tags.includes(t);
		if (!on && tags.length >= CHECKIN_TAGS_MAX) return;
		tap();
		const next = on ? tags.filter((x) => x !== t) : [...tags, t];
		setTags(next);
		send({ feel, tags: next });
	};
	const noteChanged = note.trim() !== (saved?.note ?? "");
	const saveNote = () => {
		if (!feel || !noteChanged) return;
		save.mutate({ feel, tags, note: note.trim() || null });
	};

	if (!open && feel)
		return (
			<Card style={styles.folded}>
				<Text variant="body" style={styles.flex}>
					{checkinSummary(feel, tags)}
				</Text>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={`${checkinCopy.edit} how yesterday felt`}
					onPress={() => setOpen(true)}
					hitSlop={8}
					style={({ pressed }) => [
						base.pill,
						styles.edit,
						pressed && styles.pressed,
					]}
				>
					<Text variant="amount">{checkinCopy.edit}</Text>
				</Pressable>
			</Card>
		);

	return (
		<Card style={styles.card}>
			<View style={styles.head}>
				<Text variant="title">{checkinCopy.title}</Text>
				<Text variant="label">{checkinCopy.why}</Text>
			</View>
			<View
				accessibilityRole="radiogroup"
				accessibilityLabel={checkinCopy.scale}
				style={styles.scale}
			>
				{CHECKIN_FEELS.map((f) => {
					const on = feel === f;
					return (
						<Pressable
							key={f}
							accessibilityRole="radio"
							accessibilityState={{ checked: on }}
							accessibilityLabel={CHECKIN_FEEL_LABELS[f]}
							onPress={() => pickFeel(f)}
							hitSlop={4}
							style={({ pressed }) => [
								base.pill,
								styles.step,
								on && styles.stepOn,
								pressed && styles.pressed,
							]}
						>
							<View style={[styles.dot, dotStyle[f], on && styles.dotOn]} />
							<Text
								variant="amount"
								tone={on ? "onDark" : "default"}
								numberOfLines={1}
							>
								{CHECKIN_FEEL_LABELS[f]}
							</Text>
						</Pressable>
					);
				})}
			</View>
			{feel ? (
				<>
					<View style={styles.group}>
						<Text variant="label">{checkinCopy.tags}</Text>
						<View style={styles.chips}>
							{CHECKIN_TAGS.map((t) => (
								<Chip
									key={t}
									label={CHECKIN_TAG_LABELS[t]}
									selected={tags.includes(t)}
									onPress={() => toggleTag(t)}
								/>
							))}
						</View>
					</View>
					<View style={styles.group}>
						<TextField
							label={checkinCopy.noteLabel}
							placeholder={checkinCopy.notePlaceholder}
							value={note}
							onChangeText={setNote}
							maxLength={CHECKIN_NOTE_MAX}
							returnKeyType="done"
							onSubmitEditing={saveNote}
							style={styles.field}
						/>
						<Text variant="label" tone="faint">
							{checkinCopy.notePrivacy}
						</Text>
					</View>
					{save.isError ? (
						<Text variant="label" tone="danger">
							{checkinCopy.saveFailed}
						</Text>
					) : null}
					<View style={styles.actions}>
						{noteChanged ? (
							<Button
								label={checkinCopy.saveNote}
								variant="secondary"
								loading={save.isPending}
								onPress={saveNote}
							/>
						) : null}
						<Button
							label={checkinCopy.done}
							variant={noteChanged ? "ghost" : "secondary"}
							onPress={() => {
								saveNote();
								setOpen(false);
								onDone?.();
							}}
						/>
					</View>
				</>
			) : null}
		</Card>
	);
}

// The brand's soft colours, warm to deep: a mood, not a grade. No red, no green.
const dotStyle = StyleSheet.create({
	rough: { backgroundColor: colors.peach },
	low: { backgroundColor: colors.lilac },
	okay: { backgroundColor: colors.ice },
	good: { backgroundColor: colors.violet },
	great: { backgroundColor: colors.violetDeep },
});

const styles = StyleSheet.create({
	card: { gap: space.lg },
	head: { gap: space.xs },
	folded: { flexDirection: "row", alignItems: "center", gap: space.md },
	flex: { flex: 1 },
	edit: {
		minHeight: 40,
		paddingHorizontal: space.lg,
		justifyContent: "center",
		borderWidth: 1,
		borderColor: colors.line,
	},
	scale: { flexDirection: "row", gap: space.xs },
	step: {
		flex: 1,
		minHeight: 56,
		alignItems: "center",
		justifyContent: "center",
		gap: space.xs,
		backgroundColor: colors.bg,
		borderWidth: 1,
		borderColor: colors.line,
	},
	stepOn: { backgroundColor: colors.text, borderColor: colors.text },
	dot: { width: 8, height: 8, borderRadius: 4 },
	dotOn: { borderWidth: 1, borderColor: colors.onDark },
	pressed: { opacity: 0.8 },
	group: { gap: space.sm },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	// The card is white, so the field sits on the page colour to be seen.
	field: { backgroundColor: colors.bg },
	actions: { flexDirection: "row", justifyContent: "flex-end", gap: space.sm },
});
