import { useRoom } from "@dotwire/react";
import type { CreateGoal, Goal } from "@moosa/shared";
import { useRouter } from "expo-router";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { GoalCardEditor } from "@/components/onboarding/GoalCardEditor";
import {
	Card,
	Group,
	GroupRow,
	Loading,
	RowAction,
	Text,
} from "@/components/ui";
import { useFreshAfter } from "@/components/ui/RevealText";
import { authClient } from "@/lib/auth-client";
import { errorText, LATER } from "@/lib/connections-data";
import { describeGoal, goalName } from "@/lib/display";
import {
	awaitingReply,
	canAdd,
	DRAFT_FAILED,
	type GoalThreadItem,
	GREETING,
	goalThreadItems,
	isStale,
	swapPick,
} from "@/lib/goal-chat";
import { separatorKeys, separatorLabel } from "@/lib/inbox";
import {
	cardErrors,
	cleanCard,
	GOAL_CHIPS,
	isoToday,
	SOMETHING_ELSE,
} from "@/lib/onboarding/goals";
import { useAddGoal, useUpdateGoal } from "@/lib/settings-data";
import { space } from "@/lib/theme";
import { ChatBubble } from "./ChatBubble";
import { StarterChip } from "./StarterChip";

type CardState = {
	card?: CreateGoal;
	open?: boolean;
	tried?: boolean;
	used?: boolean;
};

const STARTERS = GOAL_CHIPS.filter((c) => c !== SOMETHING_ELSE);
const TYPING_MS = 20_000;
const SEND_FAILED = "Couldn't send. Try again.";

export type GoalChatState = ReturnType<typeof useGoalChat>;

export function useGoalChat(goals: Goal[], room: string) {
	const router = useRouter();
	const add = useAddGoal();
	const update = useUpdateGoal();
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	const { messages, send, status } = useRoom(room, { history: 24 });
	const items = useMemo(
		() => goalThreadItems(messages, userId),
		[messages, userId],
	);
	const separators = useMemo(() => separatorKeys(items), [items]);
	const [input, setInput] = useState("");
	const [sending, setSending] = useState(false);
	const sendingNow = useRef(false);
	const [ackSeq, setAckSeq] = useState<number | null>(null);
	const [timedOutSeq, setTimedOutSeq] = useState<number | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [lastSent, setLastSent] = useState("");
	const [cards, setCards] = useState<Record<string, CardState>>({});
	const [saving, setSaving] = useState<string | null>(null);
	const today = isoToday();

	const typing = awaitingReply(items, ackSeq);
	const timedOut = timedOutSeq !== null && awaitingReply(items, timedOutSeq);
	const busy = sending || typing;

	useEffect(() => {
		if (!typing) return;
		const timer = setTimeout(() => {
			setTimedOutSeq(ackSeq);
			setAckSeq(null);
		}, TYPING_MS);
		return () => clearTimeout(timer);
	}, [typing, ackSeq]);

	function reset() {
		setAckSeq(null);
		setTimedOutSeq(null);
		setLastSent("");
		setNotice(null);
	}

	async function submit(raw: string) {
		const words = raw.trim();
		if (!words || sendingNow.current || typing) return;
		sendingNow.current = true;
		setSending(true);
		setInput("");
		setTimedOutSeq(null);
		setNotice(null);
		try {
			const ack = await send(words);
			setAckSeq(ack.seq);
			setLastSent(words);
		} catch (e) {
			console.warn("goal chat send failed", e);
			setInput((cur) => cur || words);
			setNotice(SEND_FAILED);
		} finally {
			sendingNow.current = false;
			setSending(false);
		}
	}

	function slot(key: string) {
		return cards[key] ?? {};
	}

	function edit(key: string, change: CardState) {
		setCards((all) => ({ ...all, [key]: { ...all[key], ...change } }));
	}

	function shown(item: GoalThreadItem, i: number): CreateGoal | undefined {
		return slot(`${item.seq}:${i}`).card ?? item.cards?.[i]?.card;
	}

	function isUsed(item: GoalThreadItem, i: number) {
		return Boolean(item.cards?.[i]?.used || slot(`${item.seq}:${i}`).used);
	}

	function ready(item: GoalThreadItem, i: number, card: CreateGoal) {
		if (Object.keys(cardErrors(card, today)).length === 0) return true;
		edit(`${item.seq}:${i}`, { open: true, tried: true });
		return false;
	}

	async function mark(
		item: GoalThreadItem,
		i: number,
		card: CreateGoal,
		old?: Goal,
	) {
		// A saving goal is named with its purpose and says it is one (#227).
		const title = goalName(card).slice(0, 300);
		const replaced = old ? goalName(old).slice(0, 300) : undefined;
		try {
			await send(
				JSON.stringify({
					type: "goal_used",
					seq: item.seq,
					card: i,
					title,
					...(replaced === undefined ? {} : { replaced }),
					...(card.type === "save_toward" ? { saving: true } : {}),
				}),
			);
		} catch (e) {
			console.warn("goal chat marker failed", e);
		}
	}

	function addGoal(item: GoalThreadItem, i: number) {
		const card = shown(item, i);
		if (!card || !ready(item, i, card)) return;
		const key = `${item.seq}:${i}`;
		setSaving(key);
		add.mutate(cleanCard(card), {
			onSuccess: () => {
				edit(key, { used: true, open: false });
				void mark(item, i, card);
			},
			onError: (e) => setNotice(errorText(e, LATER)),
			onSettled: () => setSaving(null),
		});
	}

	function swapGoal(item: GoalThreadItem, i: number) {
		const card = shown(item, i);
		if (!card || !ready(item, i, card)) return;
		const key = `${item.seq}:${i}`;
		const goal = cleanCard(card);
		swapPick.current = (old) => {
			setSaving(key);
			update.mutate(
				{ id: old.id, goal },
				{
					onSuccess: () => {
						edit(key, { used: true, open: false });
						void mark(item, i, card, old);
					},
					onError: (e) => setNotice(errorText(e, LATER)),
					onSettled: () => setSaving(null),
				},
			);
		};
		router.push("/goal-swap");
	}

	return {
		loading: status === "connecting",
		goals,
		items,
		separators,
		today,
		saving,
		input,
		setInput,
		send: submit,
		sendInput: () => submit(input),
		busy,
		typing,
		timedOut,
		reset,
		notice,
		lastSent,
		adding: add.isPending,
		updating: update.isPending,
		slot,
		edit,
		shown,
		isUsed,
		addGoal,
		swapGoal,
	};
}

function ClosedCard({ card }: { card: CreateGoal }) {
	const { kind, title } = describeGoal(card);
	return (
		<Card style={styles.closed}>
			<Text variant="label">{kind}</Text>
			<Text variant="amount">{title}</Text>
			{card.originalWords ? (
				<Text variant="body" tone="muted" numberOfLines={2}>
					{card.originalWords}
				</Text>
			) : null}
		</Card>
	);
}

export function GoalThread({ chat }: { chat: GoalChatState }) {
	const { goals, items, separators, today, saving, send, edit, slot } = chat;
	const now = new Date();
	const stale = isStale(items, now) && !chat.busy && !chat.timedOut;
	const fresh = useFreshAfter(
		chat.loading ? undefined : (items.at(-1)?.seq ?? 0),
	);

	if (chat.loading) return <Loading delay={400} />;
	return (
		<View style={styles.chat}>
			{items.map((item) => (
				<Fragment key={item.key}>
					{item.time && separators.has(item.key) ? (
						<Text variant="caption" tone="onDarkMuted" style={styles.separator}>
							{separatorLabel(item.time, now)}
						</Text>
					) : null}
					{item.kind === "you" ? (
						<ChatBubble from="you" text={item.text} reveal={item.seq > fresh} />
					) : item.kind === "drafts" ? (
						<ChatBubble from="moosa" text={item.text} reveal={item.seq > fresh}>
							{item.cards?.map((c, i) => {
								const card = chat.shown(item, i) ?? c.card;
								const key = `${item.seq}:${i}`;
								const local = slot(key);
								if (!item.live || chat.isUsed(item, i))
									return (
										<View
											// biome-ignore lint/suspicious/noArrayIndexKey: drafted cards have no id until saved
											key={i}
											style={styles.suggestion}
										>
											<ClosedCard card={card} />
										</View>
									);
								return (
									<View
										// biome-ignore lint/suspicious/noArrayIndexKey: drafted cards have no id until saved
										key={i}
										style={styles.suggestion}
									>
										<GoalCardEditor
											card={card}
											onChange={(next) => edit(key, { card: next })}
											open={Boolean(local.open)}
											onToggleOpen={() => edit(key, { open: !local.open })}
											today={today}
											errors={local.tried ? cardErrors(card, today) : undefined}
										/>
										<Group>
											{canAdd(goals.length) ? (
												<GroupRow
													icon="plus"
													title="Add this goal"
													onPress={() => chat.addGoal(item, i)}
													busy={saving === key && chat.adding}
												/>
											) : null}
											{goals.length > 0 ? (
												<GroupRow
													icon="arrow.left.arrow.right"
													title="Use instead of one of mine"
													onPress={() => chat.swapGoal(item, i)}
													busy={saving === key && chat.updating}
												/>
											) : null}
										</Group>
									</View>
								);
							})}
						</ChatBubble>
					) : (
						<ChatBubble
							from="moosa"
							text={item.text}
							reveal={item.seq > fresh}
						/>
					)}
				</Fragment>
			))}
			{chat.typing ? <ChatBubble from="moosa" thinking /> : null}
			{chat.timedOut ? (
				<ChatBubble from="moosa" text={DRAFT_FAILED} reveal>
					<RowAction label="Send again" onPress={() => send(chat.lastSent)} />
				</ChatBubble>
			) : null}
			{chat.notice ? (
				<ChatBubble from="moosa" text={chat.notice} reveal />
			) : null}
			{stale ? (
				<ChatBubble from="moosa" text={GREETING}>
					<View style={styles.starters}>
						{STARTERS.map((s) => (
							<StarterChip key={s} label={s} onPress={() => send(s)} />
						))}
					</View>
				</ChatBubble>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	chat: { gap: space.lg },
	separator: { alignSelf: "center" },
	starters: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	suggestion: { alignSelf: "stretch", gap: space.sm },
	closed: { gap: space.xs },
});
