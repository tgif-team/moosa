import { useRoom } from "@dotwire/react";
import { MOOSA_QUESTION_MAX } from "@moosa/shared";
import { useEffect, useMemo, useState } from "react";
import {
	KeyboardAvoidingView,
	Platform,
	Pressable,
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
import { awaitingAnswer, SUGGESTIONS, threadItems } from "@/lib/inbox";
import { useInboxId } from "@/lib/moosa";
import { HERO_HEIGHT, space } from "@/lib/theme";

const TYPING_MS = 20_000;

function Thread({ inbox }: { inbox: string }) {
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

	useEffect(() => {
		if (ackSeq === null) return;
		const timer = setTimeout(() => setAckSeq(null), TYPING_MS);
		return () => clearTimeout(timer);
	}, [ackSeq]);

	const typing = awaitingAnswer(items, ackSeq);

	async function submit(raw: string) {
		const t = raw.trim();
		if (!t) return;
		setText("");
		setFailed(false);
		try {
			const ack = await send(t);
			setAckSeq(ack.seq);
		} catch {
			setFailed(true);
			setText(t);
		}
	}

	return (
		<View style={styles.thread}>
			{items.length === 0 ? (
				<View style={styles.list}>
					{SUGGESTIONS.map((s) => (
						<Pressable
							key={s}
							accessibilityRole="button"
							onPress={() => submit(s)}
						>
							<Card variant="alt">
								<Text variant="body">{s}</Text>
							</Card>
						</Pressable>
					))}
				</View>
			) : (
				<View style={styles.list}>
					{items.map((item) => (
						<Card
							key={item.key}
							variant={item.from === "moosa" ? "highlight" : "alt"}
							style={item.from === "me" ? styles.mine : styles.theirs}
						>
							<Text variant="body">{item.body}</Text>
						</Card>
					))}
					{typing ? <Text variant="caption">Moosa is typing…</Text> : null}
				</View>
			)}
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
	fill: { flex: 1 },
	title: { marginTop: space.xxl, marginBottom: space.sm },
	lead: { marginTop: space.sm },
	thread: { gap: space.lg },
	list: { gap: space.rowGap },
	mine: { alignSelf: "flex-end", maxWidth: "85%" },
	theirs: { alignSelf: "flex-start", maxWidth: "85%" },
});
