import type { CreateGoal } from "@moosa/shared";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { GoalCardEditor } from "@/components/onboarding/GoalCardEditor";
import { Button, Icon, Text } from "@/components/ui";
import type { CardState } from "@/lib/inbox";
import { editToSend, forEditing } from "@/lib/moosa-goal-edit";
import { cardErrors, isoToday } from "@/lib/onboarding/goals";
import { colors, space } from "@/lib/theme";

// A goal Moosa drafted (#236), shown as the goal card from the Goals tab.
// The primary button confirms it as drafted; Edit opens the card in place
// with the onboarding fields, and the same button then confirms the edit.

export function GoalDraftCard({
	draft,
	sent,
	detail,
	confirm,
	added,
	state,
	busy,
	onConfirm,
}: {
	/** The goal Moosa drafted. */
	draft: CreateGoal;
	/** The edited goal the user last confirmed this card with, if any. */
	sent: CreateGoal | null;
	detail: string | null;
	confirm: string;
	/** True for a new goal, false for a change to one the user has. */
	added: boolean;
	state: CardState;
	busy: boolean;
	onConfirm: (goal?: CreateGoal) => void;
}) {
	const [editing, setEditing] = useState<CreateGoal | null>(null);
	const [tried, setTried] = useState(false);
	// What this card last sent, before the room echoes it back.
	const [mine, setMine] = useState<{ goal: CreateGoal | null } | null>(null);
	const today = isoToday();
	const edit = mine ? mine.goal : sent;
	const shown = editing ?? forEditing(edit ?? draft);
	const actionable = state === "open" || state === "failed";

	function startEditing() {
		setTried(false);
		setEditing(forEditing(edit ?? draft));
	}

	function save() {
		if (!editing) return;
		const out = editToSend(editing, draft, today);
		if ("errors" in out) {
			setTried(true);
			return;
		}
		setMine({ goal: out.goal ?? null });
		setEditing(null);
		onConfirm(out.goal);
	}

	const footer =
		state === "done" ? (
			<View style={styles.done}>
				<Icon
					name="checkmark"
					size={14}
					weight="bold"
					color={colors.textMuted}
				/>
				<Text variant="label" tone="muted">
					{added ? "Added to your goals" : "Goal changed"}
				</Text>
			</View>
		) : actionable ? (
			<View style={styles.footer}>
				{detail && !editing ? (
					<Text variant="caption" tone="muted">
						{detail.charAt(0).toUpperCase()}
						{detail.slice(1)}
					</Text>
				) : null}
				<View style={styles.row}>
					<View style={styles.primary}>
						<Button
							label={confirm}
							onPress={() => (editing ? save() : onConfirm(edit ?? undefined))}
							loading={busy}
							disabled={busy}
						/>
					</View>
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={
							editing
								? "Cancel editing, keep the goal as it was"
								: "Edit this goal first"
						}
						disabled={busy}
						onPress={() => {
							if (editing) setEditing(null);
							else startEditing();
						}}
						hitSlop={4}
						style={({ pressed }) => [
							styles.link,
							(pressed || busy) && styles.pressed,
						]}
					>
						<Text variant="amount" tone="muted">
							{editing ? "Cancel" : "Edit"}
						</Text>
					</Pressable>
				</View>
			</View>
		) : null;

	return (
		<GoalCardEditor
			card={shown}
			onChange={setEditing}
			open={editing !== null}
			onToggleOpen={() => (editing ? setEditing(null) : startEditing())}
			today={today}
			errors={editing && tried ? cardErrors(editing, today) : undefined}
			footer={footer}
		/>
	);
}

const styles = StyleSheet.create({
	footer: { gap: space.md, marginTop: space.sm },
	row: { flexDirection: "row", alignItems: "center", gap: space.lg },
	primary: { flex: 1 },
	link: {
		minHeight: 44,
		justifyContent: "center",
		paddingHorizontal: space.xs,
	},
	pressed: { opacity: 0.6 },
	done: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.xs,
		marginTop: space.xs,
	},
});
