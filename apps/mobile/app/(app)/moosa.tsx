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
	type ElementRef,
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
import { StarterChip } from "@/components/moosa/StarterChip";
import {
	useFieldScroller,
	useKeyboardHeight,
} from "@/components/onboarding/keyboard";
import { ScrollIntoViewContext } from "@/components/onboarding/ScrollContext";
import { Button, GlassSheet, Icon, Loading, Text } from "@/components/ui";
import { useFreshAfter } from "@/components/ui/RevealText";
import { authClient } from "@/lib/auth-client";
import { useDeckItems } from "@/lib/deck-data";
import { localDate } from "@/lib/display";
import { useGoals } from "@/lib/goals";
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
import { useClearInbox, useInboxId } from "@/lib/moosa";
import { type MoosaViewing, viewingFrom } from "@/lib/moosa-context";
import { deckLabel } from "@/lib/moosa-deck";
import { REFRESH_KEYS } from "@/lib/moosa-do";
import { draftGoal, sentGoal } from "@/lib/moosa-goal-edit";
import { firstName, greeting, startersFor } from "@/lib/moosa-suggestions";
import { dayFrom, useReviewToday } from "@/lib/review";
import { colors, space } from "@/lib/theme";
import { dateOf } from "@/lib/week";

// Moosa (#236): the one conversation, as a dark glass layer over whatever
// screen you opened it from. It knows that screen (the chip above the input,
// which you can remove), answers questions about your own money and days,
// and changes goals and purchases with a card you confirm. The thread loads
// older messages as you scroll up and follows the newest one otherwise.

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

function Thread({
	inbox,
	about,
	close,
	setText,
	sendRef,
	onSending,
}: {
	inbox: string;
	about: MoosaViewing | null;
	close: Close;
	setText: (t: string | ((cur: string) => string)) => void;
	sendRef: { current: ((t: string) => void) | null };
	onSending: (busy: boolean, failed: boolean) => void;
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
	const starters = startersFor(about, general);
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
				) : items.length === 0 ? (
					<ChatBubble from="moosa" text={greeting(name)}>
						<View style={styles.starters}>
							{starters.map((s) => (
								<StarterChip key={s} label={s} onPress={() => submit(s)} />
							))}
						</View>
					</ChatBubble>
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
	const params = useLocalSearchParams<{ about?: string; text?: string }>();
	const [about, setAbout] = useState(() => viewingFrom(params.about));
	const [text, setText] = useState(params.text ?? "");
	const [state, setState] = useState({ busy: false, failed: false });
	const sendRef = useRef<((t: string) => void) | null>(null);
	const inbox = useInboxId().data;
	const clear = useClearInbox();
	const caption = clear.isError
		? "Couldn't clear. Try again."
		: clear.isSuccess
			? clearedLine(clear.data)
			: null;
	function confirmClear() {
		Alert.alert(
			"Clear this conversation?",
			"Your questions and everything Moosa wrote here are removed for good. Moosa's card on Today is emptied too.",
			[
				{ text: "Cancel", style: "cancel" },
				{ text: "Clear", style: "destructive", onPress: () => clear.mutate() },
			],
		);
	}
	return (
		<GlassSheet
			variant="full"
			title="Moosa"
			scroll={false}
			barEnd={
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Clear conversation"
					disabled={!inbox || clear.isPending}
					onPress={confirmClear}
					style={({ pressed }) => [
						styles.clear,
						(pressed || clear.isPending) && styles.pressed,
					]}
				>
					<Icon
						name="trash"
						size={16}
						weight="semibold"
						color={colors.onDark}
					/>
				</Pressable>
			}
			footer={
				<View style={styles.footer}>
					{about ? (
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
						busy={state.busy || !inbox}
						placeholder="Ask Moosa"
						maxLength={MOOSA_QUESTION_MAX}
					/>
				</View>
			}
		>
			{(close) => (
				<>
					{caption ? (
						<Text variant="label" tone="onDarkMuted" style={styles.caption}>
							{caption}
						</Text>
					) : null}
					{inbox ? (
						<Thread
							inbox={inbox}
							about={about}
							close={close}
							setText={setText}
							sendRef={sendRef}
							onSending={(busy, failed) => setState({ busy, failed })}
						/>
					) : (
						<Loading delay={400} />
					)}
				</>
			)}
		</GlassSheet>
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
	caption: { alignSelf: "center", marginTop: space.sm },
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
