import { useRoom } from "@dotwire/react";
import {
	askEnvelope,
	type CreateGoal,
	categoryWords,
	confirmMessage,
	MOOSA_QUESTION_MAX,
	type MoosaActionType,
	parseMoosaCard,
} from "@moosa/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
	Fragment,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { ActionCard } from "@/components/moosa/ActionCard";
import { ChatBubble } from "@/components/moosa/ChatBubble";
import { ChatComposer } from "@/components/moosa/ChatComposer";
import { ConversationDrawer } from "@/components/moosa/ConversationDrawer";
import { StarterChip } from "@/components/moosa/StarterChip";
import {
	useFieldScroller,
	useKeyboardHeight,
} from "@/components/onboarding/keyboard";
import { ScrollIntoViewContext } from "@/components/onboarding/ScrollContext";
import {
	Button,
	GlassSheet,
	Icon,
	type IconName,
	Loading,
	Text,
} from "@/components/ui";
import { useFreshAfter } from "@/components/ui/RevealText";
import { authClient } from "@/lib/auth-client";
import {
	type Conversation,
	conversationsKey,
	deleteConversationsNow,
	listTime,
	resumeTarget,
	UNDO_MS,
	useConversations,
	useDeleteConversations,
	usePersonalSuggestions,
	useStartConversation,
} from "@/lib/conversations";
import { useDeckItems } from "@/lib/deck-data";
import { localDate } from "@/lib/display";
import { useGoals } from "@/lib/goals";
import { tap } from "@/lib/haptics";
import {
	actionFor,
	awaitingAnswer,
	clearedLine,
	confirmKey,
	emptySuggestions,
	hintItem,
	questionBefore,
	scheduleRefresh,
	separatorKeys,
	separatorLabel,
	threadItems,
	touchedBy,
	undoKey,
} from "@/lib/inbox";
import { useClearInbox } from "@/lib/moosa";
import { type MoosaViewing, viewingFrom } from "@/lib/moosa-context";
import { deckLabel } from "@/lib/moosa-deck";
import { REFRESH_KEYS } from "@/lib/moosa-do";
import { draftGoal, sentGoal } from "@/lib/moosa-goal-edit";
import { firstName, greeting, startersFor } from "@/lib/moosa-suggestions";
import { dayFrom, useReviewToday } from "@/lib/review";
import { colors, space } from "@/lib/theme";
import { dateOf } from "@/lib/week";

// Moosa (#236, #263): a dark glass layer over whatever screen you opened it
// from. It knows that screen (the chip above the input, which you can
// remove), answers questions about your own money and days, and changes goals
// and purchases with a card you confirm. Each conversation is its own room,
// so Moosa only reads the one that is open: the list (top right) reopens an
// older one, the pencil starts a new one, and "From Moosa" holds its nudges
// and notes. The thread loads older messages as you scroll up and follows the
// newest one otherwise.

const TYPING_MS = 90_000;
const BUSY_MS = 20_000;
const LOAD_OLDER_PX = 200;
const FILL_ITEMS = 12;
const RETRY_OLDER_MS = 5_000;
const CLEAR = 44;

// General first questions, from what the app already loaded. Until it has
// loaded they fall back to the neutral ones.
function useGeneralSuggestions(): string[] {
	const goals = useGoals().data;
	const week = useReviewToday().data;
	const yesterday = dayFrom(week, dateOf("Yesterday", localDate(new Date())));
	const today = dayFrom(week, dateOf("Today", localDate(new Date())));
	const limit = goals?.find((g) => g.type === "limit");
	let latest: { name: string; day: string; at: string } | null = null;
	for (const [day, review] of [
		["yesterday", yesterday],
		["today", today],
	] as const)
		for (const t of review?.timeline ?? [])
			if (!latest || t.occurredAt > latest.at)
				latest = {
					name: t.merchantName ?? t.merchantRaw,
					day,
					at: t.occurredAt,
				};
	return emptySuggestions({
		yesterdayScored: yesterday ? yesterday.score !== null : true,
		limitSubject: limit ? categoryWords(limit.subject) : null,
		latestPurchase: latest && { name: latest.name, day: latest.day },
	});
}

type Close = (then?: () => void) => void;

// How long the empty thread waits for personal questions before it shows
// the ready-made ones instead.
const SUGGEST_WAIT_MS = 2_500;

function Thread({
	inbox,
	about,
	close,
	setText,
	sendRef,
	autoSend,
	onSending,
	notes,
	recent,
	onPick,
}: {
	inbox: string;
	about: MoosaViewing | null;
	close: Close;
	setText: (t: string | ((cur: string) => string)) => void;
	sendRef: { current: ((t: string) => void) | null };
	autoSend: { current: string | undefined };
	onSending: (busy: boolean, failed: boolean) => void;
	/** The "From Moosa" room: nudges and notes, no suggested questions. */
	notes: boolean;
	/** Other recent conversations, offered in an empty thread. */
	recent: Conversation[];
	onPick: (id: string) => void;
}) {
	const router = useRouter();
	const deckCount = useDeckItems("all").items.length;
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	const { messages, send, hasMore, loadOlder, status } = useRoom(inbox, {
		history: 50,
	});
	const items = useMemo(
		() => threadItems(messages, userId),
		[messages, userId],
	);
	const separators = useMemo(() => separatorKeys(items), [items]);
	const [ackSeq, setAckSeq] = useState<number | null>(null);
	// A goal card being edited keeps its focused field above the keyboard.
	const fields = useFieldScroller(useKeyboardHeight());
	const scroller = fields.ref;
	const sending = useRef(false);
	const loading = useRef(false);
	const tried = useRef<{ seq: number; at: number } | null>(null);
	const [stuck, setStuck] = useState<number | null>(null);
	const held = useRef(false);
	const bottom = useRef<number | null>(null);
	const oldest = messages[0]?.seq;

	const older = useCallback(() => {
		if (!hasMore || oldest === undefined || loading.current) return;
		const t = tried.current;
		if (t?.seq === oldest && Date.now() - t.at < RETRY_OLDER_MS) return;
		loading.current = true;
		loadOlder()
			.catch((e) => console.warn("moosa history failed", e))
			.finally(() => {
				loading.current = false;
				tried.current = { seq: oldest, at: Date.now() };
				setStuck(oldest);
			});
	}, [hasMore, oldest, loadOlder]);

	useEffect(() => {
		if (items.length < FILL_ITEMS) older();
	}, [items.length, older]);

	useEffect(() => {
		if (ackSeq === null) return;
		const timer = setTimeout(() => setAckSeq(null), TYPING_MS);
		return () => clearTimeout(timer);
	}, [ackSeq]);

	const typing = awaitingAnswer(items, ackSeq);
	const connecting = status === "connecting";
	const fresh = useFreshAfter(
		connecting ? undefined : (items.at(-1)?.seq ?? 0),
	);
	const queryClient = useQueryClient();
	const general = useGeneralSuggestions();
	const empty = !connecting && items.length === 0;
	// A new message changes the list row (time, preview, the title written
	// after the first answer), so the list is read again shortly after.
	const newest = items.at(-1)?.seq;
	useEffect(() => {
		if (newest === undefined) return;
		const timer = setTimeout(
			() => queryClient.invalidateQueries({ queryKey: conversationsKey }),
			1_500,
		);
		return () => clearTimeout(timer);
	}, [newest, queryClient]);
	const personal = usePersonalSuggestions(about, inbox, empty && !notes);
	// #265: the question deck, offered in an empty conversation too.
	const toSort = useDeckItems("all").items.length;
	const [waited, setWaited] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setWaited(true), SUGGEST_WAIT_MS);
		return () => clearTimeout(timer);
	}, []);
	const starters: string[] | null = personal.data?.length
		? personal.data
		: personal.isError || personal.data || waited
			? startersFor(about, general)
			: null;
	const reloaded = useRef(new Set<number>());
	const [busy, setBusy] = useState<Map<number, number>>(new Map());

	useEffect(() => {
		for (const m of messages) {
			if (
				m.senderId !== "moosa" ||
				m.seq <= fresh ||
				reloaded.current.has(m.seq)
			)
				continue;
			reloaded.current.add(m.seq);
			const card = parseMoosaCard(m.content);
			if (card?.type !== "result" || !card.ok) continue;
			for (const k of touchedBy(card.action))
				queryClient.invalidateQueries({ queryKey: REFRESH_KEYS[k] });
		}
	}, [messages, fresh, queryClient]);

	function releaseBusy(seq: number) {
		setBusy((cur) => {
			if (!cur.has(seq)) return cur;
			const next = new Map(cur);
			next.delete(seq);
			return next;
		});
	}

	async function confirm(
		seq: number,
		results: number,
		action: MoosaActionType,
		goal?: CreateGoal,
	) {
		onSending(false, false);
		setBusy((cur) => new Map(cur).set(seq, results));
		setTimeout(() => releaseBusy(seq), BUSY_MS);
		try {
			await send(confirmMessage(seq, goal), {
				idempotencyKey: confirmKey(seq, results, goal),
			});
			// The query client outlives this layer, so closing it before the
			// result arrives still refreshes goals and patterns.
			scheduleRefresh(action, (k) =>
				queryClient.invalidateQueries({ queryKey: REFRESH_KEYS[k] }),
			);
		} catch (e) {
			console.warn("moosa confirm failed", e);
			onSending(false, true);
			releaseBusy(seq);
		}
	}

	async function undo(seq: number) {
		onSending(false, false);
		setBusy((cur) => new Map(cur).set(seq, 0));
		setTimeout(() => releaseBusy(seq), BUSY_MS);
		try {
			await send(JSON.stringify({ type: "undo", seq }), {
				idempotencyKey: undoKey(messages, userId, seq),
			});
		} catch (e) {
			console.warn("moosa undo failed", e);
			onSending(false, true);
			releaseBusy(seq);
		}
	}

	async function submit(raw: string) {
		const t = raw.trim();
		if (!t || sending.current) return;
		sending.current = true;
		held.current = false;
		setText("");
		onSending(true, false);
		try {
			const ack = await send(about ? askEnvelope(t, about) : t);
			setAckSeq(ack.seq);
			onSending(false, false);
		} catch (e) {
			console.warn("moosa send failed", e);
			onSending(false, true);
			setText((cur) => cur || t);
		} finally {
			sending.current = false;
		}
	}
	sendRef.current = submit;
	useEffect(() => {
		if (status !== "ready" || !autoSend.current) return;
		const t = autoSend.current;
		autoSend.current = undefined;
		void submit(t);
	});

	const hint = typing ? null : hintItem(items);
	const action = hint ? actionFor(hint.reason) : null;
	const asked = hint && action ? questionBefore(items, hint.seq) : null;
	const now = new Date();
	const name = firstName(session?.user.name);

	function runAction() {
		if (!action) return;
		if (action.kind === "settings") close(() => router.push("/settings"));
		else if (action.kind === "today") close(() => router.navigate("/"));
		else if (asked) submit(asked);
	}

	const follow = (animated: boolean) => {
		if (!held.current) scroller.current?.scrollToEnd({ animated });
	};

	return (
		<ScrollIntoViewContext.Provider value={fields.scrollIntoView}>
			<ScrollView
				ref={scroller}
				style={styles.fill}
				contentContainerStyle={styles.list}
				maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
				keyboardShouldPersistTaps="handled"
				keyboardDismissMode="interactive"
				showsVerticalScrollIndicator={false}
				scrollEventThrottle={16}
				onScroll={(e) => {
					fields.props.onScroll(e);
					const { contentOffset, contentSize, layoutMeasurement } =
						e.nativeEvent;
					// Reading back up holds the view; reaching the end lets it follow.
					held.current =
						contentOffset.y + layoutMeasurement.height <
						contentSize.height - LOAD_OLDER_PX;
					if (contentOffset.y < LOAD_OLDER_PX) older();
				}}
				onLayout={(e) => {
					follow(false);
					fields.props.onLayout(e);
				}}
				onContentSizeChange={() => {
					fields.props.onContentSizeChange();
					const last = items[items.length - 1]?.seq ?? null;
					if (last !== bottom.current) held.current = false;
					const animated = bottom.current !== null;
					bottom.current = last;
					follow(animated);
				}}
			>
				{hasMore && stuck !== null && stuck === oldest ? (
					<Text variant="label" tone="onDarkMuted" style={styles.separator}>
						Couldn't load earlier messages. Scroll up to try again.
					</Text>
				) : null}
				{connecting ? (
					<Loading delay={400} />
				) : items.length === 0 && notes ? (
					<ChatBubble
						from="moosa"
						text="My nudges and Pause notes land here. Reply to any of them, or start a new conversation for anything else."
					/>
				) : items.length === 0 ? (
					<>
						<ChatBubble from="moosa" text={greeting(name)}>
							<View style={styles.starters}>
								{starters
									? starters.map((s) => (
											<StarterChip
												key={s}
												label={s}
												onPress={() => submit(s)}
											/>
										))
									: [0, 1, 2, 3].map((i) => (
											<View
												key={i}
												style={[styles.ghost, { width: 150 + ((i * 47) % 90) }]}
											/>
										))}
							</View>
						</ChatBubble>
						{toSort > 0 ? (
							<View style={styles.sort}>
								<StarterChip
									label="Sort my purchases"
									count={toSort}
									hint="Opens Moosa's questions about your purchases"
									onPress={() =>
										router.push({
											pathname: "/questions",
											params: { scope: "all" },
										})
									}
								/>
							</View>
						) : null}
						{recent.length > 0 ? (
							<View style={styles.recent}>
								<Text variant="label" tone="onDarkMuted">
									Pick up where you left off
								</Text>
								{recent.map((c) => (
									<Pressable
										key={c.id}
										accessibilityRole="button"
										accessibilityLabel={`Open ${c.title ?? "conversation"}`}
										onPress={() => onPick(c.id)}
										style={({ pressed }) => [
											styles.recentRow,
											pressed && styles.pressed,
										]}
									>
										<Icon
											name="arrow.uturn.backward"
											size={13}
											weight="semibold"
											color={colors.onDarkMuted}
										/>
										<Text
											variant="amount"
											tone="onDark"
											numberOfLines={1}
											style={styles.recentTitle}
										>
											{c.title ?? "New conversation"}
										</Text>
										<Text variant="label" tone="onDarkMuted">
											{listTime(c.lastAt, Date.now())}
										</Text>
									</Pressable>
								))}
							</View>
						) : null}
					</>
				) : (
					items.map((item) => {
						const card = item.card;
						return (
							<Fragment key={item.key}>
								{item.time && separators.has(item.key) ? (
									<Text
										variant="label"
										tone="onDarkMuted"
										style={styles.separator}
									>
										{separatorLabel(item.time, now)}
									</Text>
								) : null}
								<ChatBubble
									from={item.from === "me" ? "you" : "moosa"}
									text={item.body}
									reveal={item.seq > fresh}
								>
									{item.from === "me" && item.viewing ? (
										<Text variant="label" tone="onDarkMuted">
											About {item.viewing}
										</Text>
									) : null}
									{card ? (
										<View style={styles.card}>
											<ActionCard
												title={card.title}
												detail={card.detail}
												confirm={card.confirm}
												action={card.action}
												goal={draftGoal(messages, item.seq)}
												sent={sentGoal(messages, item.seq, userId)}
												state={card.state}
												busy={
													busy.has(item.seq) &&
													busy.get(item.seq) === card.results
												}
												onConfirm={(goal) =>
													confirm(item.seq, card.results, card.action, goal)
												}
											/>
										</View>
									) : null}
									{item.undo === "can" ? (
										<Button
											label="Undo"
											variant="secondary"
											loading={busy.has(item.seq)}
											disabled={busy.has(item.seq)}
											onPress={() => undo(item.seq)}
										/>
									) : item.undo === "done" ? (
										<Text variant="caption">Undone</Text>
									) : null}
									{item === hint && hint.suggestions?.length ? (
										<View style={styles.starters}>
											{hint.suggestions.map((s) => (
												<StarterChip
													key={s}
													label={s}
													onPress={() => submit(s)}
												/>
											))}
										</View>
									) : null}
									{item.open === "questions" ? (
										<Button
											label={deckLabel(deckCount)}
											onPress={() =>
												router.push({
													pathname: "/questions",
													params: { scope: "all" },
												})
											}
										/>
									) : null}
									{item === hint &&
									action &&
									(action.kind !== "retry" || asked) ? (
										<Button label={action.label} onPress={runAction} />
									) : null}
								</ChatBubble>
							</Fragment>
						);
					})
				)}
				{typing ? <ChatBubble from="moosa" thinking /> : null}
			</ScrollView>
		</ScrollIntoViewContext.Provider>
	);
}

export default function Moosa() {
	const params = useLocalSearchParams<{
		about?: string;
		text?: string;
		fresh?: string;
		send?: string;
	}>();
	// The screen Moosa was opened from: every new conversation starts with it.
	const [opened] = useState(() => viewingFrom(params.about));
	const [about, setAbout] = useState(opened);
	const autoSend = useRef(params.send === "1" ? params.text : undefined);
	const [text, setText] = useState(autoSend.current ? "" : (params.text ?? ""));
	const [state, setState] = useState({ busy: false, failed: false });
	const sendRef = useRef<((t: string) => void) | null>(null);
	const list = useConversations();
	const start = useStartConversation();
	const remove = useDeleteConversations();
	const [room, setRoom] = useState<string | null>(null);
	const [drawer, setDrawer] = useState(false);
	const [hidden, setHidden] = useState<string[]>([]);
	const [undo, setUndo] = useState<string | null>(null);
	const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
	const notes = list.data?.notes ?? null;
	const inNotes = room !== null && room === notes;
	const conversations = useMemo(
		() =>
			(list.data?.conversations ?? []).filter((c) => !hidden.includes(c.id)),
		[list.data, hidden],
	);
	const clear = useClearInbox();
	const caption = clear.isError
		? "Couldn't clear. Try again."
		: clear.isSuccess
			? clearedLine(clear.data)
			: null;

	const startNew = useCallback(
		(reattach: boolean) => {
			start.mutate(undefined, {
				onSuccess: (id) => {
					setRoom(id);
					void list.refetch();
					if (reattach) setAbout(opened);
					setState({ busy: false, failed: false });
				},
				onError: () => setState({ busy: false, failed: true }),
			});
		},
		[start, opened, list.refetch],
	);

	// Once, on open: pick up the latest conversation or start a new one (D2).
	const decided = useRef(false);
	useEffect(() => {
		if (decided.current || (!list.data && !list.isError)) return;
		decided.current = true;
		const target = list.data
			? resumeTarget(
					list.data.conversations,
					opened,
					Date.now(),
					params.fresh === "1",
				)
			: null;
		if (target) setRoom(target);
		else startNew(false);
	}, [list.data, list.isError, opened, params.fresh, startNew]);

	// Deletes wait for Undo; closing the sheet sends the waiting ones at once.
	useEffect(() => {
		const waiting = timers.current;
		return () => {
			const ids = [...waiting.keys()];
			for (const t of waiting.values()) clearTimeout(t);
			if (ids.length) void deleteConversationsNow(ids).catch(() => {});
		};
	}, []);

	function pick(id: string) {
		tap();
		setDrawer(false);
		if (id !== room) {
			setRoom(id);
			setText("");
			setState({ busy: false, failed: false });
		}
	}

	function startFresh() {
		tap();
		setDrawer(false);
		setText("");
		startNew(true);
	}

	function deleteOne(id: string) {
		setHidden((h) => [...h, id]);
		setUndo(id);
		const timer = setTimeout(() => {
			timers.current.delete(id);
			setUndo((u) => (u === id ? null : u));
			remove.mutate([id]);
		}, UNDO_MS);
		timers.current.set(id, timer);
		if (id === room) startNew(true);
	}

	function undoDelete() {
		if (!undo) return;
		const timer = timers.current.get(undo);
		if (timer) clearTimeout(timer);
		timers.current.delete(undo);
		const id = undo;
		setHidden((h) => h.filter((x) => x !== id));
		setUndo(null);
	}

	function deleteAll() {
		for (const t of timers.current.values()) clearTimeout(t);
		timers.current.clear();
		setUndo(null);
		setHidden(conversations.map((c) => c.id));
		remove.mutate("all");
		if (!inNotes) startNew(true);
	}

	function confirmClear() {
		Alert.alert(
			"Clear From Moosa?",
			"Moosa's nudges, notes and your replies here are removed for good. Moosa's card on Today is emptied too. Your conversations stay.",
			[
				{ text: "Cancel", style: "cancel" },
				{ text: "Clear", style: "destructive", onPress: () => clear.mutate() },
			],
		);
	}

	const recent = conversations.filter((c) => c.id !== room).slice(0, 2);

	return (
		<GlassSheet
			variant="full"
			title={inNotes ? "From Moosa" : "Moosa"}
			scroll={false}
			barEnd={
				<View style={styles.barEnd}>
					<BarButton
						icon="clock.arrow.circlepath"
						label="Conversations"
						onPress={() => {
							tap();
							void list.refetch();
							setDrawer((d) => !d);
						}}
					/>
					<BarButton
						icon="square.and.pencil"
						label="New conversation"
						disabled={start.isPending}
						onPress={startFresh}
					/>
				</View>
			}
			footer={
				drawer ? null : (
					<View style={styles.footer}>
						{about && !inNotes ? (
							<View style={styles.aboutRow}>
								<View style={styles.about}>
									<Icon name="scope" size={13} color={colors.onDarkMuted} />
									<Text
										variant="label"
										tone="onDarkMuted"
										numberOfLines={1}
										style={styles.aboutText}
									>
										{about.label}
									</Text>
									<Pressable
										accessibilityRole="button"
										accessibilityLabel={`Don't ask about ${about.label}`}
										hitSlop={12}
										onPress={() => setAbout(null)}
									>
										<Icon
											name="xmark"
											size={11}
											weight="bold"
											color={colors.onDarkFaint}
										/>
									</Pressable>
								</View>
							</View>
						) : null}
						{state.failed ? (
							<Text variant="label" tone="danger">
								Couldn't send. Try again.
							</Text>
						) : null}
						<ChatComposer
							value={text}
							onChange={setText}
							onSend={() => sendRef.current?.(text)}
							busy={state.busy || !room}
							placeholder={inNotes ? "Reply to Moosa" : "Ask Moosa"}
							maxLength={MOOSA_QUESTION_MAX}
						/>
					</View>
				)
			}
		>
			{(close) => (
				<View style={styles.fill}>
					{inNotes ? (
						<View style={styles.notesBar}>
							<Text variant="label" tone="onDarkMuted" style={styles.fill}>
								{caption ??
									"Moosa's nudges and notes, kept until you clear them."}
							</Text>
							<Pressable
								accessibilityRole="button"
								disabled={clear.isPending}
								onPress={confirmClear}
								hitSlop={8}
								style={({ pressed }) => [
									styles.clearPill,
									(pressed || clear.isPending) && styles.pressed,
								]}
							>
								<Text variant="label" tone="onDark">
									Clear
								</Text>
							</Pressable>
						</View>
					) : null}
					{room ? (
						<Thread
							key={room}
							inbox={room}
							about={inNotes ? null : about}
							close={close}
							setText={setText}
							sendRef={sendRef}
							autoSend={autoSend}
							onSending={(busy, failed) => setState({ busy, failed })}
							notes={inNotes}
							recent={recent}
							onPick={pick}
						/>
					) : state.failed ? (
						<Text variant="body" tone="onDarkMuted" style={styles.caption}>
							Couldn't reach Moosa. Close and open it again.
						</Text>
					) : (
						<Loading delay={400} />
					)}
					<ConversationDrawer
						open={drawer}
						onClose={() => setDrawer(false)}
						conversations={conversations}
						current={room}
						notesOpen={inNotes}
						onPick={pick}
						onNotes={() => notes && pick(notes)}
						onDelete={deleteOne}
						onDeleteAll={deleteAll}
						undo={
							undo
								? { label: "Conversation deleted", onUndo: undoDelete }
								: null
						}
					/>
				</View>
			)}
		</GlassSheet>
	);
}

function BarButton({
	icon,
	label,
	onPress,
	disabled,
}: {
	icon: IconName;
	label: string;
	onPress: () => void;
	disabled?: boolean;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			disabled={disabled}
			onPress={onPress}
			style={({ pressed }) => [
				styles.clear,
				(pressed || disabled) && styles.pressed,
			]}
		>
			<Icon name={icon} size={17} weight="semibold" color={colors.onDark} />
		</Pressable>
	);
}

const styles = StyleSheet.create({
	fill: { flex: 1 },
	list: {
		gap: space.lg,
		paddingHorizontal: space.screen,
		paddingTop: space.md,
		paddingBottom: space.lg,
	},
	separator: { alignSelf: "center" },
	starters: { gap: space.sm, alignItems: "flex-start", marginTop: space.xs },
	card: { width: "85%" },
	caption: { alignSelf: "center", marginTop: space.sm, textAlign: "center" },
	barEnd: { flexDirection: "row", gap: space.sm },
	ghost: {
		height: 44,
		borderRadius: 999,
		backgroundColor: colors.onDarkTrack,
		opacity: 0.6,
	},
	recent: { gap: space.sm, marginTop: space.sm },
	sort: { alignItems: "flex-start" },
	recentRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.sm,
		minHeight: 44,
		paddingHorizontal: space.md,
		borderRadius: 14,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	recentTitle: { flex: 1 },
	notesBar: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		paddingHorizontal: space.screen,
		paddingVertical: space.sm,
	},
	clearPill: {
		paddingHorizontal: space.md,
		paddingVertical: space.xs + 2,
		borderRadius: 999,
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	clear: {
		width: CLEAR,
		height: CLEAR,
		borderRadius: CLEAR / 2,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	pressed: { opacity: 0.6 },
	footer: { gap: space.sm },
	aboutRow: { flexDirection: "row" },
	about: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.xs,
		maxWidth: "100%",
		paddingHorizontal: space.md,
		paddingVertical: space.xs + 2,
		borderRadius: 999,
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	aboutText: { flexShrink: 1 },
});
