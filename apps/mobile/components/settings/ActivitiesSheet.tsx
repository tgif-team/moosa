import { ACTIVITY_LIMITS } from "@moosa/shared";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Sheet, SheetNote, SheetSave } from "@/components/connections/Sheet";
import { ChipGroup, toggle } from "@/components/onboarding/ChipGroup";
import { Field } from "@/components/onboarding/Field";
import { Icon, Loading } from "@/components/ui";
import { SPARK } from "@/components/ui/glass";
import { errorText, LATER } from "@/lib/connections-data";
import { ACTIVITY_CHIPS } from "@/lib/onboarding/calendar";
import { useActivities, useSaveActivities } from "@/lib/settings-data";
import { activitiesDetail, addOwnChip } from "@/lib/settings-hub";
import { colors, space } from "@/lib/theme";

const ADD = 44;

const sameList = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((x) => b.includes(x));

// "What you do": the activity chips, plus your own added to the same list,
// saved with one Save pinned under them, live once something changed.
// Older answers may also carry a free-text note from onboarding; it is kept
// as it is when saving.
export function ActivitiesSheet() {
	const query = useActivities();
	const save = useSaveActivities();
	const saved = query.data;
	const [chips, setChips] = useState<string[]>([]);
	// Your own chips added while the pop-up is open stay in the list even
	// when unpicked again, so a slip of the finger doesn't lose them.
	const [own, setOwn] = useState<string[]>([]);
	const [typed, setTyped] = useState("");
	const [ownError, setOwnError] = useState<string | null>(null);
	const [loaded, setLoaded] = useState(false);
	const [done, setDone] = useState(false);

	// Take the saved answers once, so a refetch never overwrites a change.
	useEffect(() => {
		if (saved && !loaded) {
			setChips(saved.chips);
			setLoaded(true);
		}
	}, [saved, loaded]);

	const pending = typed.trim().length > 0;
	const changed =
		loaded && saved !== undefined && (!sameList(chips, saved.chips) || pending);
	const standard = ACTIVITY_CHIPS as readonly string[];
	const options = [
		...standard,
		...[...(saved?.chips ?? []), ...own, ...chips].filter(
			(c, i, all) => !standard.includes(c) && all.indexOf(c) === i,
		),
	];

	// Adds what was typed; false when it couldn't be added (the field says why).
	function add(): string[] | null {
		const res = addOwnChip(chips, typed);
		setOwnError(res.error);
		if (res.error) return null;
		const added = res.chips.filter((c) => !chips.includes(c));
		setChips(res.chips);
		setOwn((list) => [...list, ...added]);
		setTyped("");
		setDone(false);
		return res.chips;
	}

	function submit() {
		if (!saved) return;
		// Words still in the field count as added.
		const list = pending ? add() : chips;
		if (!list) return;
		setDone(false);
		save.mutate(
			{ chips: list, note: saved.note },
			{ onSuccess: () => setDone(true) },
		);
	}

	return (
		<Sheet
			icon="figure.walk"
			title="What you do"
			status={activitiesDetail(saved?.chips ?? [], saved?.note ?? "")}
			on={(saved?.chips.length ?? 0) > 0 || Boolean(saved?.note.trim())}
			about="So Moosa can tell a usual week from yours. Pick what fits, or add your own."
			footer={
				<SheetSave
					changed={changed}
					saving={save.isPending}
					saved={done}
					error={save.isError ? errorText(save.error, LATER) : null}
					onPress={submit}
				/>
			}
		>
			{!loaded ? (
				query.isError ? (
					<SheetNote text={LATER} error />
				) : (
					<Loading delay={400} />
				)
			) : (
				<>
					<ChipGroup
						accessibilityLabel="What you do"
						options={options}
						selected={chips}
						onToggle={(c) => {
							setDone(false);
							setChips((list) => toggle(list, c));
						}}
					/>
					<View style={styles.addRow}>
						<View style={styles.flex}>
							<Field
								label="Add your own"
								placeholder="Climbing, choir, night shifts"
								value={typed}
								onChangeText={(t) => {
									setOwnError(null);
									setTyped(t);
								}}
								onSubmitEditing={() => void add()}
								returnKeyType="done"
								submitBehavior="submit"
								maxLength={ACTIVITY_LIMITS.maxChipLength}
								error={ownError ?? undefined}
							/>
						</View>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel={pending ? `Add “${typed.trim()}”` : "Add"}
							accessibilityState={{ disabled: !pending }}
							disabled={!pending}
							onPress={() => void add()}
							style={({ pressed }) => [
								styles.add,
								pending ? styles.addOn : styles.addOff,
								pressed && styles.pressed,
							]}
						>
							<Icon
								name="plus"
								size={18}
								weight="bold"
								color={pending ? colors.text : colors.onDarkFaint}
							/>
						</Pressable>
					</View>
				</>
			)}
		</Sheet>
	);
}

const styles = StyleSheet.create({
	// The button lines up with the input, below the field's label; an error
	// line under the input is the field's own, so the row aligns to the top.
	addRow: { flexDirection: "row", gap: space.sm, alignItems: "flex-start" },
	flex: { flex: 1 },
	add: {
		width: ADD,
		height: ADD,
		borderRadius: ADD / 2,
		// The field's label (label type, 12pt with its line) plus its gap.
		marginTop: space.xl,
		alignItems: "center",
		justifyContent: "center",
	},
	addOn: { backgroundImage: SPARK },
	addOff: {
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	pressed: { transform: [{ scale: 0.95 }] },
});
