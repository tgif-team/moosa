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
import Animated from "react-native-reanimated";
import { Chip } from "@/components/onboarding/Chip";
import { Icon, Text, TextField } from "@/components/ui";
import { useCheckin, useSaveCheckin } from "@/lib/checkin";
import { checkinCopy } from "@/lib/checkin-copy";
import { startCopy } from "@/lib/daily-start";
import { tap } from "@/lib/haptics";
import { fadeIn } from "@/lib/motion";
import { colors, radius, space } from "@/lib/theme";

/**
 * How yesterday felt (#66, reshaped in #315): five round taps on the
 * night sky, and one tap saves. Tags and a line are tucked behind "Add a
 * word or a line". It never changes the score.
 */
export function FeelPicker({ date }: { date: string }) {
	const query = useCheckin(date);
	if (query.isPending) return <View style={styles.placeholder} />;
	return (
		<Picker date={date} saved={query.isSuccess ? query.data.checkin : null} />
	);
}

function Picker({ date, saved }: { date: string; saved: Checkin | null }) {
	const save = useSaveCheckin(date);
	const [feel, setFeel] = useState<CheckinFeel | null>(saved?.feel ?? null);
	const [tags, setTags] = useState<CheckinTag[]>(saved?.tags ?? []);
	const [note, setNote] = useState(saved?.note ?? "");
	const [more, setMore] = useState(
		(saved?.tags.length ?? 0) > 0 || Boolean(saved?.note),
	);

	const pick = (f: CheckinFeel) => {
		tap();
		setFeel(f);
		save.mutate({ feel: f, tags });
	};
	const toggle = (t: CheckinTag) => {
		if (!feel) return;
		const on = tags.includes(t);
		if (!on && tags.length >= CHECKIN_TAGS_MAX) return;
		tap();
		const next = on ? tags.filter((x) => x !== t) : [...tags, t];
		setTags(next);
		save.mutate({ feel, tags: next });
	};
	const saveNote = () => {
		if (!feel || note.trim() === (saved?.note ?? "")) return;
		save.mutate({ feel, tags, note: note.trim() || null });
	};

	return (
		<View style={styles.wrap}>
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
							onPress={() => pick(f)}
							hitSlop={4}
							style={({ pressed }) => [styles.step, pressed && styles.pressed]}
						>
							<View style={[styles.disc, on && styles.discOn]}>
								<View style={[styles.dot, dots[f]]} />
							</View>
							<Text
								variant="label"
								tone={on ? "onDark" : "onDarkMuted"}
								numberOfLines={1}
							>
								{CHECKIN_FEEL_LABELS[f]}
							</Text>
						</Pressable>
					);
				})}
			</View>
			{feel && !more ? (
				<Pressable
					accessibilityRole="button"
					onPress={() => setMore(true)}
					hitSlop={8}
					style={({ pressed }) => [styles.more, pressed && styles.pressed]}
				>
					<Icon name="plus" size={13} color={colors.onDarkMuted} />
					<Text variant="body" tone="onDarkMuted">
						{startCopy.addWords}
					</Text>
				</Pressable>
			) : null}
			{feel && more ? (
				<Animated.View entering={fadeIn} style={styles.wrap}>
					<Text variant="label">{checkinCopy.tags}</Text>
					<View style={styles.chips}>
						{CHECKIN_TAGS.map((t) => (
							<Chip
								key={t}
								label={CHECKIN_TAG_LABELS[t]}
								selected={tags.includes(t)}
								onPress={() => toggle(t)}
							/>
						))}
					</View>
					<TextField
						label={checkinCopy.noteLabel}
						placeholder={checkinCopy.notePlaceholder}
						value={note}
						onChangeText={setNote}
						maxLength={CHECKIN_NOTE_MAX}
						returnKeyType="done"
						onSubmitEditing={saveNote}
						onBlur={saveNote}
					/>
					<Text variant="label" tone="faint">
						{checkinCopy.notePrivacy}
					</Text>
				</Animated.View>
			) : null}
			{save.isError ? (
				<Text variant="label" tone="danger">
					{checkinCopy.saveFailed}
				</Text>
			) : null}
		</View>
	);
}

// The brand's soft colours, warm to deep: a mood, not a grade.
const dots = StyleSheet.create({
	rough: { backgroundColor: colors.peach },
	low: { backgroundColor: colors.lilac },
	okay: { backgroundColor: colors.ice },
	good: { backgroundColor: colors.violet },
	great: { backgroundColor: colors.violetDeep },
});

const DISC = 52;

const styles = StyleSheet.create({
	wrap: { gap: space.md },
	placeholder: { height: DISC + 28 },
	scale: { flexDirection: "row", justifyContent: "space-between" },
	step: { alignItems: "center", gap: space.sm, minWidth: DISC },
	pressed: { opacity: 0.7 },
	disc: {
		width: DISC,
		height: DISC,
		borderRadius: radius.pill,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.onDarkTrack,
	},
	discOn: { backgroundColor: colors.onDark },
	dot: { width: 14, height: 14, borderRadius: 7 },
	more: { flexDirection: "row", alignItems: "center", gap: space.sm },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
