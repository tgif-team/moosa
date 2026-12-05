import type { CreateGoal, Goal } from "@moosa/shared";
import { useRef, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { GoalCardEditor } from "@/components/onboarding/GoalCardEditor";
import { Group, GroupRow, RowAction } from "@/components/ui";
import { errorText, LATER } from "@/lib/connections-data";
import { describeGoal } from "@/lib/display";
import {
	canAdd,
	DRAFT_FAILED,
	doneLine,
	draftReply,
	GREETING,
} from "@/lib/goal-chat";
import {
	cardErrors,
	cleanCard,
	GOAL_CHIPS,
	isoToday,
	SOMETHING_ELSE,
} from "@/lib/onboarding/goals";
import { useAddGoal, useDraftGoals, useUpdateGoal } from "@/lib/settings-data";
import { space } from "@/lib/theme";
import { ChatBubble } from "./ChatBubble";
import { StarterChip } from "./StarterChip";

type Suggestion = {
	card: CreateGoal;
	open: boolean;
	tried: boolean;
	/** Added or swapped in: its buttons go away. */
	used: boolean;
};

type Message =
	| { id: number; from: "you"; text: string }
	| {
			id: number;
			from: "moosa";
			text: string;
			suggestions?: Suggestion[];
			/** The words to send again after a failed draft. */
			retry?: string;
	  };

type MoosaMessage = Extract<Message, { from: "moosa" }>;

const STARTERS = GOAL_CHIPS.filter((c) => c !== SOMETHING_ELSE);

// Changing goals by talking to Moosa, in its own dark glass layer
// (app/(app)/goals-chat.tsx): you say what you'd like, Moosa drafts goal
// cards from your words (the same AI as onboarding), and you add one or use
// it instead of a goal you have. The conversation lives only while the layer
// is open; nothing is saved until a card is added or swapped in.
//
// The hook holds the conversation; GoalThread draws it in the layer's body
// and ChatComposer sits in the layer's footer, above the keyboard.
export type GoalChatState = ReturnType<typeof useGoalChat>;

export function useGoalChat(goals: Goal[]) {
	const draft = useDraftGoals();
	const add = useAddGoal();
	const update = useUpdateGoal();
	const [messages, setMessages] = useState<Message[]>([
		{ id: 0, from: "moosa", text: GREETING },
	]);
	const [input, setInput] = useState("");
	const [saving, setSaving] = useState<string | null>(null);
	const nextId = useRef(1);
	const today = isoToday();

	function say(message: Omit<MoosaMessage, "id" | "from">) {
		setMessages((m) => [
			...m,
			{ id: nextId.current++, from: "moosa", ...message },
		]);
	}

	function send(text: string) {
		const words = text.trim();
		if (!words || draft.isPending) return;
		setInput("");
		setMessages((m) => [
			...m,
			{ id: nextId.current++, from: "you", text: words },
		]);
		draft.mutate(words, {
			onSuccess: (res) => {
				const reply = draftReply(res);
				say({
					text: reply.text,
					suggestions: reply.suggestions.map((card) => ({
						card,
						open: false,
						tried: false,
						used: false,
					})),
				});
			},
			onError: () => say({ text: DRAFT_FAILED, retry: words }),
		});
	}

	function edit(msgId: number, i: number, change: Partial<Suggestion>) {
		setMessages((all) =>
			all.map((m) =>
				m.id === msgId && m.from === "moosa" && m.suggestions
					? {
							...m,
							suggestions: m.suggestions.map((s, j) =>
								j === i ? { ...s, ...change } : s,
							),
						}
					: m,
			),
		);
	}

	// A card with a missing detail opens with its errors instead of saving.
	function ready(msgId: number, i: number, s: Suggestion) {
		if (Object.keys(cardErrors(s.card, today)).length === 0) return true;
		edit(msgId, i, { open: true, tried: true });
		return false;
	}

	function addGoal(msgId: number, i: number, s: Suggestion) {
		if (!ready(msgId, i, s)) return;
		setSaving(`${msgId}:${i}`);
		add.mutate(cleanCard(s.card), {
			onSuccess: () => {
				edit(msgId, i, { used: true, open: false });
				say({ text: doneLine(describeGoal(s.card).title) });
			},
			onError: (e) => say({ text: errorText(e, LATER) }),
			onSettled: () => setSaving(null),
		});
	}

	function swapGoal(msgId: number, i: number, s: Suggestion) {
		if (!ready(msgId, i, s)) return;
		const goal = cleanCard(s.card);
		const title = describeGoal(s.card).title;
		Alert.alert("Use it instead of", undefined, [
			...goals.map((old) => {
				const oldTitle = describeGoal(old).title;
				return {
					text: oldTitle,
					onPress: () => {
						setSaving(`${msgId}:${i}`);
						update.mutate(
							{ id: old.id, goal },
							{
								onSuccess: () => {
									edit(msgId, i, { used: true, open: false });
									say({ text: doneLine(title, oldTitle) });
								},
								onError: (e) => say({ text: errorText(e, LATER) }),
								onSettled: () => setSaving(null),
							},
						);
					},
				};
			}),
			{ text: "Cancel", style: "cancel" as const },
		]);
	}

	return {
		goals,
		messages,
		today,
		saving,
		input,
		setInput,
		send,
		sendInput: () => send(input),
		busy: draft.isPending,
		adding: add.isPending,
		updating: update.isPending,
		edit,
		addGoal,
		swapGoal,
	};
}

export function GoalThread({ chat }: { chat: GoalChatState }) {
	const { goals, messages, today, saving, send, edit, addGoal, swapGoal } =
		chat;
	const started = messages.some((m) => m.from === "you");

	return (
		<View style={styles.chat}>
			{messages.map((m) =>
				m.from === "you" ? (
					<ChatBubble key={m.id} from="you" text={m.text} />
				) : (
					<ChatBubble key={m.id} from="moosa" text={m.text}>
						{m.id === 0 && !started ? (
							<View style={styles.starters}>
								{STARTERS.map((s) => (
									<StarterChip key={s} label={s} onPress={() => send(s)} />
								))}
							</View>
						) : null}
						{m.retry ? (
							<RowAction
								label="Send again"
								onPress={() => m.retry && send(m.retry)}
							/>
						) : null}
						{m.suggestions?.map((s, i) => (
							<View
								// biome-ignore lint/suspicious/noArrayIndexKey: drafted cards have no id until saved
								key={i}
								style={styles.suggestion}
							>
								<GoalCardEditor
									card={s.card}
									onChange={(card) => edit(m.id, i, { card })}
									open={s.open}
									onToggleOpen={() => edit(m.id, i, { open: !s.open })}
									today={today}
									errors={s.tried ? cardErrors(s.card, today) : undefined}
								/>
								{s.used ? null : (
									<Group>
										{canAdd(goals.length) ? (
											<GroupRow
												icon="plus"
												title="Add this goal"
												onPress={() => addGoal(m.id, i, s)}
												busy={saving === `${m.id}:${i}` && chat.adding}
											/>
										) : null}
										{goals.length > 0 ? (
											<GroupRow
												icon="arrow.left.arrow.right"
												title="Use instead of one of mine"
												onPress={() => swapGoal(m.id, i, s)}
												busy={saving === `${m.id}:${i}` && chat.updating}
											/>
										) : null}
									</Group>
								)}
							</View>
						))}
					</ChatBubble>
				),
			)}
			{chat.busy ? <ChatBubble from="moosa" thinking /> : null}
		</View>
	);
}

const styles = StyleSheet.create({
	chat: { gap: space.lg },
	starters: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	suggestion: { alignSelf: "stretch", gap: space.sm },
});
