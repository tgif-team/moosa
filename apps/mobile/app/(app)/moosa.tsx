import { useRoom } from "@dotwire/react";
import {
	categoryWords,
	MOOSA_QUESTION_MAX,
	type MoosaActionType,
	parseMoosaCard,
} from "@moosa/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import {
	type ElementRef,
	Fragment,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	Alert,
	KeyboardAvoidingView,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	View,
} from "react-native";
import Animated from "react-native-reanimated";
import { ActionCard } from "@/components/moosa/ActionCard";
import {
	BackButton,
	Button,
	Card,
	Hero,
	Loading,
	Screen,
	Text,
	TextField,
} from "@/components/ui";
import {
	MESSAGE_IN,
	RevealText,
	useFreshAfter,
} from "@/components/ui/RevealText";
import { Typing } from "@/components/ui/Typing";
import { authClient } from "@/lib/auth-client";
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
} from "@/lib/inbox";
import { useClearInbox, useInboxId } from "@/lib/moosa";
import { REFRESH_KEYS } from "@/lib/moosa-do";
import { dayFrom, useReviewToday } from "@/lib/review";
import { base, colors, HERO_HEIGHT, space } from "@/lib/theme";
import { dateOf } from "@/lib/week";

const TYPING_MS = 20_000;
const BUSY_MS = 20_000;
const LOAD_OLDER_PX = 200;
const FILL_ITEMS = 12;
const RETRY_OLDER_MS = 5_000;

// Chips for an empty thread, from what the app already loaded. Until it has
// loaded they fall back to the neutral two.
function useEmptySuggestions(): string[] {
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

function Thread({ inbox }: { inbox: string }) {
	const router = useRouter();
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
	const [text, setText] = useState("");
	const [failed, setFailed] = useState(false);
	const [ackSeq, setAckSeq] = useState<number | null>(null);
	const scroller = useRef<ElementRef<typeof ScrollView>>(null);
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
			.catch((e) => console.warn("ask moosa history failed", e))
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
	const suggestions = useEmptySuggestions();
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
	) {
		setFailed(false);
		setBusy((cur) => new Map(cur).set(seq, results));
		setTimeout(() => releaseBusy(seq), BUSY_MS);
		try {
			await send(JSON.stringify({ type: "confirm", seq }), {
				idempotencyKey: confirmKey(seq, results),
			});
			// The query client outlives this screen, so leaving before the
			// result arrives still refreshes goals and patterns.
			scheduleRefresh(action, (k) =>
				queryClient.invalidateQueries({ queryKey: REFRESH_KEYS[k] }),
			);
		} catch (e) {
			console.warn("ask moosa confirm failed", e);
			setFailed(true);
			releaseBusy(seq);
		}
	}

	async function undo(seq: number) {
		setFailed(false);
		setBusy((cur) => new Map(cur).set(seq, 0));
		setTimeout(() => releaseBusy(seq), BUSY_MS);
		try {
			await send(JSON.stringify({ type: "undo", seq }), {
				idempotencyKey: `undo:${seq}`,
			});
		} catch (e) {
			console.warn("ask moosa undo failed", e);
			setFailed(true);
			releaseBusy(seq);
		}
	}

	async function submit(raw: string) {
		const t = raw.trim();
		if (!t || sending.current) return;
		sending.current = true;
		held.current = false;
		setText("");
		setFailed(false);
		try {
			const ack = await send(t);
			setAckSeq(ack.seq);
		} catch (e) {
			console.warn("ask moosa send failed", e);
			setFailed(true);
			setText((cur) => cur || t);
		} finally {
			sending.current = false;
		}
	}

	const hint = typing ? null : hintItem(items);
	const action = hint ? actionFor(hint.reason) : null;
	const asked = hint && action ? questionBefore(items, hint.seq) : null;
	const now = new Date();

	function runAction() {
		if (!action) return;
		if (action.kind === "settings") router.push("/settings");
		else if (action.kind === "today") router.push("/");
		else if (action.kind === "goals")
			router.push({
				pathname: "/goals-chat",
				params: asked ? { text: asked } : {},
			});
		else if (asked) submit(asked);
	}

	return (
		<View style={styles.thread}>
			<ScrollView
				ref={scroller}
				style={styles.fill}
				contentContainerStyle={styles.list}
				maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
				scrollEventThrottle={16}
				onScroll={(e) => {
					if (e.nativeEvent.contentOffset.y >= LOAD_OLDER_PX) return;
					held.current = true;
					older();
				}}
				onContentSizeChange={() => {
					const last = items[items.length - 1]?.seq ?? null;
					if (last !== bottom.current) held.current = false;
					const animated = bottom.current !== null;
					bottom.current = last;
					if (!held.current) scroller.current?.scrollToEnd({ animated });
				}}
			>
				{hasMore && stuck !== null && stuck === oldest ? (
					<Text variant="caption" style={styles.separator}>
						Couldn't load earlier messages. Scroll up to try again.
					</Text>
				) : null}
				{connecting ? (
					<Loading delay={400} />
				) : items.length === 0 ? (
					suggestions.map((s) => (
						<Pressable
							key={s}
							accessibilityRole="button"
							onPress={() => submit(s)}
						>
							<Card variant="alt">
								<Text variant="body">{s}</Text>
							</Card>
						</Pressable>
					))
				) : (
					items.map((item) => {
						const card = item.card;
						return (
							<Fragment key={item.key}>
								{item.time && separators.has(item.key) ? (
									<Text variant="caption" style={styles.separator}>
										{separatorLabel(item.time, now)}
									</Text>
								) : null}
								<Animated.View
									entering={item.seq > fresh ? MESSAGE_IN : undefined}
									style={item.from === "me" ? styles.mine : styles.theirs}
								>
									{card ? (
										<>
											<Card variant="highlight" style={styles.cardLine}>
												<RevealText
													text={item.body}
													reveal={item.seq > fresh}
												/>
											</Card>
											<ActionCard
												title={card.title}
												detail={card.detail}
												confirm={card.confirm}
												state={card.state}
												busy={
													busy.has(item.seq) &&
													busy.get(item.seq) === card.results
												}
												onConfirm={() =>
													confirm(item.seq, card.results, card.action)
												}
											/>
										</>
									) : (
										<Card variant={item.from === "moosa" ? "highlight" : "alt"}>
											<RevealText
												text={item.body}
												reveal={item.from === "moosa" && item.seq > fresh}
											/>
										</Card>
									)}
								</Animated.View>
								{item.undo === "can" ? (
									<View style={styles.theirs}>
										<Button
											label="Undo"
											variant="secondary"
											loading={busy.has(item.seq)}
											disabled={busy.has(item.seq)}
											onPress={() => undo(item.seq)}
										/>
									</View>
								) : item.undo === "done" ? (
									<Text variant="caption" style={styles.theirs}>
										Undone
									</Text>
								) : null}
								{item === hint
									? hint.suggestions?.map((s) => (
											<Pressable
												key={s}
												accessibilityRole="button"
												onPress={() => submit(s)}
												style={styles.theirs}
											>
												<Card variant="alt">
													<Text variant="body">{s}</Text>
												</Card>
											</Pressable>
										))
									: null}
								{item === hint &&
								action &&
								(action.kind !== "retry" || asked) ? (
									<View style={styles.theirs}>
										<Button label={action.label} onPress={runAction} />
									</View>
								) : null}
							</Fragment>
						);
					})
				)}
				{typing ? <Typing /> : null}
			</ScrollView>
			<View style={styles.input}>
				<TextField
					label="Your question"
					value={text}
					onChangeText={setText}
					maxLength={MOOSA_QUESTION_MAX}
					multiline
					error={failed ? "Couldn't send. Try again." : undefined}
				/>
				<Button label="Send" onPress={() => submit(text)} />
			</View>
		</View>
	);
}

export default function Moosa() {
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
		<KeyboardAvoidingView
			style={styles.fill}
			behavior={Platform.OS === "ios" ? "padding" : undefined}
		>
			<Screen
				scroll={false}
				tabBar={false}
				hero={
					<Hero height={HERO_HEIGHT * 0.5}>
						<View style={styles.row}>
							<BackButton onDark />
							{inbox ? (
								<Pressable
									accessibilityRole="button"
									accessibilityLabel="Clear conversation"
									disabled={clear.isPending}
									hitSlop={8}
									onPress={confirmClear}
									style={({ pressed }) => [
										base.pill,
										styles.clear,
										{ backgroundColor: colors.onDarkTrack },
										(pressed || clear.isPending) && styles.pressed,
									]}
								>
									<Text variant="label" tone="onDark">
										Clear
									</Text>
								</Pressable>
							) : null}
						</View>
						<Text
							variant="title"
							tone="onDark"
							accessibilityRole="header"
							style={styles.title}
						>
							Ask Moosa
						</Text>
						<Text variant="body" tone="onDarkMuted" style={styles.lead}>
							Ask about your spending, or tell Moosa what to change.
						</Text>
						{caption ? (
							<Text variant="caption" tone="onDarkMuted">
								{caption}
							</Text>
						) : null}
					</Hero>
				}
			>
				{inbox ? <Thread inbox={inbox} /> : <Loading delay={400} />}
			</Screen>
		</KeyboardAvoidingView>
	);
}

const styles = StyleSheet.create({
	row: { flexDirection: "row", justifyContent: "space-between" },
	clear: {
		alignSelf: "flex-start",
		paddingHorizontal: space.lg,
		paddingVertical: space.sm,
	},
	pressed: { opacity: 0.7 },
	title: { marginTop: space.xxl, marginBottom: space.sm },
	lead: { marginTop: space.sm },
	fill: { flex: 1 },
	thread: { flex: 1, gap: space.lg },
	input: { gap: space.md },
	list: { gap: space.rowGap },
	separator: { alignSelf: "center" },
	mine: { alignSelf: "flex-end", maxWidth: "85%" },
	theirs: { alignSelf: "flex-start", maxWidth: "85%" },
	cardLine: { marginBottom: space.sm },
});
