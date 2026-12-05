import { useRoom } from "@dotwire/react";
import { MOOSA_QUESTION_MAX } from "@moosa/shared";
import { useRouter } from "expo-router";
import { type ElementRef, useEffect, useMemo, useRef, useState } from "react";
import {
	KeyboardAvoidingView,
	Platform,
	Pressable,
	ScrollView,
	StyleSheet,
	View,
} from "react-native";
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
import { authClient } from "@/lib/auth-client";
import {
	actionFor,
	awaitingAnswer,
	questionBefore,
	SUGGESTIONS,
	threadItems,
} from "@/lib/inbox";
import { useInboxId } from "@/lib/moosa";
import { HERO_HEIGHT, space } from "@/lib/theme";

const TYPING_MS = 20_000;

function Thread({ inbox }: { inbox: string }) {
	const router = useRouter();
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	const { messages, send } = useRoom(inbox, { history: 50 });
	const items = useMemo(
		() => threadItems(messages, userId),
		[messages, userId],
	);
	const [text, setText] = useState("");
	const [failed, setFailed] = useState(false);
	const [ackSeq, setAckSeq] = useState<number | null>(null);
	const scroller = useRef<ElementRef<typeof ScrollView>>(null);
	const sending = useRef(false);

	useEffect(() => {
		if (ackSeq === null) return;
		const timer = setTimeout(() => setAckSeq(null), TYPING_MS);
		return () => clearTimeout(timer);
	}, [ackSeq]);

	const typing = awaitingAnswer(items, ackSeq);

	async function submit(raw: string) {
		const t = raw.trim();
		if (!t || sending.current) return;
		sending.current = true;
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

	const last = items[items.length - 1];
	const showNext = !typing && last?.from === "moosa";
	const action = showNext ? actionFor(last.reason) : null;
	const retryText =
		action?.kind === "retry" ? questionBefore(items, last.seq) : null;

	function runAction() {
		if (!action) return;
		if (action.kind === "settings") router.push("/settings");
		else if (action.kind === "today") router.push("/");
		else if (retryText) submit(retryText);
	}

	return (
		<View style={styles.thread}>
			<ScrollView
				ref={scroller}
				style={styles.fill}
				contentContainerStyle={styles.list}
				onContentSizeChange={() =>
					scroller.current?.scrollToEnd({ animated: true })
				}
			>
				{items.length === 0
					? SUGGESTIONS.map((s) => (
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
					: items.map((item) => (
							<Card
								key={item.key}
								variant={item.from === "moosa" ? "highlight" : "alt"}
								style={item.from === "me" ? styles.mine : styles.theirs}
							>
								<Text variant="body">{item.body}</Text>
							</Card>
						))}
				{showNext
					? last.suggestions?.map((s) => (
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
				{action && (action.kind !== "retry" || retryText) ? (
					<View style={styles.theirs}>
						<Button label={action.label} onPress={runAction} />
					</View>
				) : null}
				{typing ? <Text variant="caption">Moosa is typing…</Text> : null}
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
						<BackButton onDark />
						<Text
							variant="title"
							tone="onDark"
							accessibilityRole="header"
							style={styles.title}
						>
							Ask Moosa
						</Text>
						<Text variant="body" tone="onDarkMuted" style={styles.lead}>
							Questions about your own spending, goals and days.
						</Text>
					</Hero>
				}
			>
				{inbox ? <Thread inbox={inbox} /> : <Loading delay={400} />}
			</Screen>
		</KeyboardAvoidingView>
	);
}

const styles = StyleSheet.create({
	title: { marginTop: space.xxl, marginBottom: space.sm },
	lead: { marginTop: space.sm },
	fill: { flex: 1 },
	thread: { flex: 1, gap: space.lg },
	input: { gap: space.md },
	list: { gap: space.rowGap },
	mine: { alignSelf: "flex-end", maxWidth: "85%" },
	theirs: { alignSelf: "flex-start", maxWidth: "85%" },
});
