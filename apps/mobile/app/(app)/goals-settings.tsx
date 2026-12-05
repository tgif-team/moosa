import type { CreateGoal, Goal } from "@moosa/shared";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { GoalCardEditor } from "@/components/onboarding/GoalCardEditor";
import {
	ErrorState,
	GlassSheet,
	Group,
	GroupRow,
	Loading,
	Text,
} from "@/components/ui";
import { errorText, LATER } from "@/lib/connections-data";
import { useGoals } from "@/lib/goals";
import {
	type CardErrors,
	cardErrors,
	cleanCard,
	isoToday,
} from "@/lib/onboarding/goals";
import { useDeleteGoal, useUpdateGoal } from "@/lib/settings-data";
import { canDeleteGoal } from "@/lib/settings-hub";
import { space } from "@/lib/theme";

// Goal settings, a glass layer over the Goals tab: every goal as a card. Tap
// one to change its details, then save; or remove it while another is left.
// One card is open at a time, and leaving one with unsaved changes asks first.

type Editing = { id: string; draft: CreateGoal };

function toCreate(goal: Goal): CreateGoal {
	const { id: _id, ...rest } = goal;
	return rest;
}

const same = (a: CreateGoal, b: CreateGoal) =>
	JSON.stringify(cleanCard(a)) === JSON.stringify(cleanCard(b));

export default function GoalsSettings() {
	const goals = useGoals();
	const list = goals.data ?? [];
	const update = useUpdateGoal();
	const remove = useDeleteGoal();
	const today = isoToday();

	const [editing, setEditing] = useState<Editing | null>(null);
	const [errors, setErrors] = useState<CardErrors>({});
	const saved = editing ? list.find((g) => g.id === editing.id) : undefined;
	const dirty =
		editing !== null &&
		saved !== undefined &&
		!same(editing.draft, toCreate(saved));

	// Goals already deleted whose refetch may not have landed: they count as
	// gone, so the last goal can't be removed by racing a second delete. With
	// no goals the app would drop back into onboarding.
	const gone = useRef(new Set<string>());

	// Opened from the weekly check-in's Adjust: that goal's card starts open,
	// once, as soon as the goals are here.
	const { goal: goalParam } = useLocalSearchParams<{ goal?: string }>();
	const openedParam = useRef(false);
	const loaded = goals.data;
	useEffect(() => {
		if (openedParam.current || loaded === undefined) return;
		openedParam.current = true;
		const goal = loaded.find((g) => g.id === goalParam);
		if (goal) {
			setEditing({ id: goal.id, draft: toCreate(goal) });
			setErrors({});
		}
	}, [loaded, goalParam]);
	const remaining = () => list.filter((g) => !gone.current.has(g.id)).length;

	// Close the card for this goal, unless another one was opened since.
	function shut(id: string) {
		setEditing((cur) => (cur?.id === id ? null : cur));
		setErrors({});
	}

	// Run `next` straight away, or after confirming that changes can go.
	function unlessDirty(next: () => void) {
		if (!dirty) {
			next();
			return;
		}
		Alert.alert("Discard your changes?", undefined, [
			{ text: "Keep editing", style: "cancel" },
			{ text: "Discard", style: "destructive", onPress: next },
		]);
	}

	function toggle(goal: Goal) {
		if (editing?.id === goal.id) {
			unlessDirty(() => shut(goal.id));
			return;
		}
		unlessDirty(() => {
			setEditing({ id: goal.id, draft: toCreate(goal) });
			setErrors({});
		});
	}

	function change(draft: CreateGoal) {
		if (!editing) return;
		setEditing({ id: editing.id, draft });
		// Once errors show, they clear as each one is fixed.
		if (Object.keys(errors).length > 0) setErrors(cardErrors(draft, today));
	}

	function save() {
		if (!editing || update.isPending) return;
		const found = cardErrors(editing.draft, today);
		if (Object.keys(found).length > 0) {
			setErrors(found);
			return;
		}
		const { id } = editing;
		update.mutate(
			{ id, goal: cleanCard(editing.draft) },
			{
				onSuccess: () => shut(id),
				onError: (e) =>
					Alert.alert("Couldn't save this goal", errorText(e, LATER)),
			},
		);
	}

	function askDelete(goal: Goal) {
		if (remove.isPending || !canDeleteGoal(remaining())) return;
		Alert.alert(
			"Remove this goal?",
			"Moosa stops checking in on it. This can't be undone.",
			[
				{ text: "Keep it", style: "cancel" },
				{
					text: "Remove",
					style: "destructive",
					onPress: () => {
						// Two alerts can be open at once: check again.
						if (remove.isPending || !canDeleteGoal(remaining())) return;
						gone.current.add(goal.id);
						remove.mutate(goal.id, {
							onSuccess: () => shut(goal.id),
							onError: (e) => {
								gone.current.delete(goal.id);
								Alert.alert("Couldn't remove this goal", errorText(e, LATER));
							},
						});
					},
				},
			],
		);
	}

	if (goals.data === undefined) {
		return (
			<GlassSheet variant="full" title="Your goals">
				{goals.isError ? (
					<ErrorState
						message="Your goals didn't load. Try again?"
						onRetry={() => goals.refetch()}
						retrying={goals.isFetching}
					/>
				) : (
					<Loading />
				)}
			</GlassSheet>
		);
	}

	return (
		<GlassSheet variant="full" title="Your goals">
			<Text variant="body" tone="onDarkMuted">
				Tap a goal to change its details.
			</Text>
			{list.map((goal) => {
				const open = editing?.id === goal.id;
				return (
					<View key={goal.id} style={styles.goal}>
						<GoalCardEditor
							card={open && editing ? editing.draft : goal}
							onChange={change}
							open={open}
							onToggleOpen={() => toggle(goal)}
							today={today}
							errors={open ? errors : undefined}
						/>
						{open ? (
							<Group>
								<View style={!dirty && styles.idle}>
									<GroupRow
										title="Save changes"
										icon="checkmark"
										onPress={dirty ? save : undefined}
										busy={update.isPending}
									/>
								</View>
								{canDeleteGoal(remaining()) ? (
									<GroupRow
										title="Remove goal"
										icon="trash"
										onPress={() => askDelete(goal)}
										busy={remove.isPending && remove.variables === goal.id}
									/>
								) : null}
							</Group>
						) : null}
					</View>
				);
			})}
			{list.length === 1 ? (
				<Text variant="body" tone="onDarkMuted">
					Moosa needs at least one goal to check in on. You could change this
					one instead.
				</Text>
			) : null}
		</GlassSheet>
	);
}

const styles = StyleSheet.create({
	goal: { gap: space.md },
	idle: { opacity: 0.4 },
});
