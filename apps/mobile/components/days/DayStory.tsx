import {
	DAY_TELL_MAX,
	type DayPlan,
	type TellDayResponse,
	type TellDraft,
} from "@moosa/shared";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Field } from "@/components/onboarding/Field";
import { Button, Card, Icon, Text } from "@/components/ui";
import { useSaveDraft, useTellDay } from "@/lib/days-data";
import { clockOf, dayName } from "@/lib/days-plan";
import { formatMoney } from "@/lib/display";
import { settled, tap } from "@/lib/haptics";
import { openMoosa } from "@/lib/moosa-context";
import { colors, space } from "@/lib/theme";

/**
 * What a day meant (#268), under its timeline: Moosa's one conclusion
 * (talk it through in Moosa), what you told Moosa about it, and a line to
 * tell it more. Moosa reads events and purchases from the sentence; each
 * one is added with a tap, so nothing is saved that you did not see.
 */
export function DayStory({ plan, today }: { plan: DayPlan; today: string }) {
	const tell = useTellDay();
	const [words, setWords] = useState("");
	const [answer, setAnswer] = useState<TellDayResponse | null>(null);
	const name = dayName(plan.date, today);
	const asked =
		name === "Today" ? "today" : name === "Yesterday" ? "yesterday" : name;

	function send() {
		const text = words.trim();
		if (!text || tell.isPending) return;
		tap();
		tell.mutate(
			{ date: plan.date, words: text },
			{
				onSuccess: (r) => {
					setWords("");
					setAnswer(r);
				},
			},
		);
	}

	return (
		<Card style={styles.card}>
			{plan.conclusion ? (
				<View style={styles.block}>
					<View style={styles.row}>
						<Icon name="sparkles" size={16} color={colors.violet} />
						<Text variant="label">What Moosa takes from {asked}</Text>
					</View>
					<Text variant="body">{plan.conclusion}</Text>
					<Button
						label="Talk about this day"
						variant="secondary"
						onPress={() =>
							openMoosa(
								{ screen: "day", label: name, date: plan.date },
								`About ${asked}: ${plan.conclusion}`,
							)
						}
					/>
				</View>
			) : null}

			{plan.told.length ? (
				<View style={styles.block}>
					<Text variant="label">You told Moosa</Text>
					{plan.told.map((t) => (
						<View key={t.id} style={styles.told}>
							<Text variant="body" tone="muted">
								“{t.words}”
							</Text>
						</View>
					))}
				</View>
			) : null}

			{answer ? (
				<Drafts
					date={plan.date}
					answer={answer}
					onDone={() => setAnswer(null)}
				/>
			) : null}

			<View style={styles.block}>
				<Field
					label={
						plan.when === "today"
							? "Anything Moosa didn't see today?"
							: "Anything Moosa didn't see that day?"
					}
					placeholder="e.g. Went to the gym at 7, then a shake for 1 500"
					value={words}
					onChangeText={setWords}
					maxLength={DAY_TELL_MAX}
					onCard
					lines={2}
					returnKeyType="send"
					submitBehavior="blurAndSubmit"
					onSubmitEditing={send}
				/>
				{tell.isError ? (
					<Text variant="label" tone="danger">
						That didn't reach Moosa. Check your connection and try again.
					</Text>
				) : null}
				{words.trim() ? (
					<Button label="Tell Moosa" loading={tell.isPending} onPress={send} />
				) : null}
			</View>
		</Card>
	);
}

/** What Moosa read from the sentence, each with its own Add. */
function Drafts({
	date,
	answer,
	onDone,
}: {
	date: string;
	answer: TellDayResponse;
	onDone: () => void;
}) {
	const save = useSaveDraft();
	const [added, setAdded] = useState<Set<number>>(new Set());
	const left = answer.drafts.filter((_, i) => !added.has(i));

	function add(i: number, draft: TellDraft) {
		save.mutate(
			{ date, draft },
			{
				onSuccess: () => {
					const next = new Set(added).add(i);
					setAdded(next);
					if (next.size === answer.drafts.length) {
						settled();
						setTimeout(onDone, 1200);
					} else tap();
				},
			},
		);
	}

	return (
		<View style={styles.block}>
			<View style={styles.row}>
				<Icon name="sparkles" size={16} color={colors.violet} />
				<Text variant="body" style={styles.flex}>
					{answer.reply}
				</Text>
			</View>
			{answer.drafts.map((d, i) => {
				const done = added.has(i);
				return (
					<View key={draftKey(d)} style={styles.draft}>
						<Icon
							name={d.type === "event" ? "calendar" : "banknote"}
							size={16}
							color={colors.textMuted}
						/>
						<View style={styles.flex}>
							<Text variant="body" numberOfLines={1}>
								{d.type === "event" ? d.title : d.what}
							</Text>
							<Text variant="label" tone="muted">
								{draftDetail(d)}
							</Text>
						</View>
						{done ? (
							<Text variant="label">Added</Text>
						) : (
							<Button
								label="Add"
								variant="secondary"
								loading={save.isPending && save.variables?.draft === d}
								onPress={() => add(i, d)}
							/>
						)}
					</View>
				);
			})}
			{save.isError ? (
				<Text variant="label" tone="danger">
					That didn't save. Check your connection and tap Add again.
				</Text>
			) : null}
			{answer.drafts.length && left.length === 0 ? null : (
				<Button label="Done" variant="ghost" onPress={onDone} />
			)}
		</View>
	);
}

/** Two drafts from one sentence never say the same thing at the same time. */
const draftKey = (d: TellDraft) =>
	d.type === "event"
		? `e:${d.title}:${d.startMin}`
		: `p:${d.what}:${d.amount}:${d.atMin}`;

function draftDetail(d: TellDraft): string {
	if (d.type === "event")
		return d.startMin === null
			? "An event, no set time"
			: `An event, ${clockOf(d.startMin)}–${clockOf(d.endMin ?? d.startMin)}`;
	const money = formatMoney({ amount: String(d.amount), currency: "HUF" });
	return d.atMin === null
		? `A purchase, ${money}`
		: `A purchase, ${money} at ${clockOf(d.atMin)}`;
}

const styles = StyleSheet.create({
	card: { gap: space.xl },
	block: { gap: space.sm },
	row: { flexDirection: "row", alignItems: "center", gap: space.sm },
	told: {
		paddingLeft: space.sm,
		borderLeftWidth: 2,
		borderLeftColor: colors.line,
	},
	draft: { flexDirection: "row", alignItems: "center", gap: space.md },
	flex: { flex: 1 },
});
