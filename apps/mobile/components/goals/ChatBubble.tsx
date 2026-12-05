import type { ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui";
import { SPARK } from "@/components/ui/glass";
import { RevealText } from "@/components/ui/RevealText";
import { colors, radius, space } from "@/lib/theme";

const loader = require("../../assets/images/ai.gif");

// One message in the goals chat, which lives on dark glass. Moosa's sit left
// in translucent white; yours sit right in the highlight card's lilac to
// peach with ink text (11:1 or better), so who said what never depends on
// reading the words.
export function ChatBubble({
	from,
	text,
	thinking = false,
	reveal = false,
	children,
}: {
	from: "moosa" | "you";
	text?: string;
	/** Moosa is still answering: a spinner instead of words. */
	thinking?: boolean;
	reveal?: boolean;
	children?: ReactNode;
}) {
	const you = from === "you";
	return (
		<View style={[styles.row, you ? styles.right : styles.left]}>
			{thinking || text ? (
				<View
					accessible
					accessibilityLabel={
						thinking ? "Moosa is thinking" : `${you ? "You" : "Moosa"}: ${text}`
					}
					style={[styles.bubble, you ? styles.you : styles.moosa]}
				>
					{thinking ? (
						<View style={styles.thinking}>
							<Image source={loader} style={styles.loader} />
							<Text variant="body" tone="onDarkMuted">
								Shaping your goals
							</Text>
						</View>
					) : (
						<RevealText
							text={text ?? ""}
							reveal={reveal && !you}
							tone={you ? "default" : "onDark"}
						/>
					)}
				</View>
			) : null}
			{children}
		</View>
	);
}

const styles = StyleSheet.create({
	row: { gap: space.sm },
	left: { alignItems: "flex-start" },
	right: { alignItems: "flex-end" },
	bubble: {
		maxWidth: "85%",
		paddingHorizontal: space.lg,
		paddingVertical: space.md,
		borderRadius: radius.md,
	},
	moosa: {
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
		borderBottomLeftRadius: radius.sm / 2,
	},
	you: {
		backgroundColor: colors.lilac,
		backgroundImage: SPARK,
		borderBottomRightRadius: radius.sm / 2,
	},
	thinking: { flexDirection: "row", alignItems: "center", gap: space.sm },
	loader: { width: 32, height: 32 },
});
