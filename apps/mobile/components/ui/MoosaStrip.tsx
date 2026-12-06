import { useQuery } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { tap } from "@/lib/haptics";
import { type MoosaViewing, openMoosa } from "@/lib/moosa-context";
import { useReduceMotion } from "@/lib/motion";
import { colors, radius, space } from "@/lib/theme";
import { SPARK } from "./glass";
import { Icon } from "./Icon";
import { Text } from "./Text";

// Moosa's one line about the screen you're on (#236), in the dock right
// above its button: never over the page, one tap to ask about it, one to
// put it away. A line you put away stays away for that screen (that
// purchase, that day) for the rest of the day, however Moosa words it next.

const dismissed = new Set<string>();
const MINUTE = 60_000;

export const moosaLineKey = ["moosa-line"] as const;

function query(viewing: MoosaViewing) {
	return {
		screen: viewing.screen,
		...(viewing.transactionId && { transactionId: viewing.transactionId }),
		...(viewing.date && { date: viewing.date }),
	};
}

function hideKey(viewing: MoosaViewing): string {
	const d = new Date();
	const today = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
	return [today, viewing.screen, viewing.transactionId, viewing.date].join("|");
}

export function MoosaStrip({ viewing }: { viewing: MoosaViewing | null }) {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	const reduced = useReduceMotion();
	const [, setTick] = useState(0);
	const line = useQuery({
		queryKey: [...moosaLineKey, userId, viewing && query(viewing)],
		queryFn: () =>
			parseResponse(
				api.api["moosa-line"].$get({
					query: query(viewing as MoosaViewing),
				}),
			),
		enabled: userId !== undefined && viewing !== null,
		staleTime: 10 * MINUTE,
		retry: false,
	});
	const data = line.data;
	if (!viewing || !data?.line || dismissed.has(hideKey(viewing))) return null;
	return (
		<Animated.View
			key={data.key}
			entering={reduced ? undefined : FadeIn.duration(250)}
			exiting={reduced ? undefined : FadeOut.duration(150)}
			style={styles.strip}
		>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={`Moosa: ${data.line}`}
				accessibilityHint="Opens Moosa about this"
				onPress={() => {
					tap();
					openMoosa(viewing, data.line ?? undefined, false, true);
				}}
				style={({ pressed }) => [styles.body, pressed && styles.pressed]}
			>
				<View style={styles.badge}>
					<Icon name="sparkles" size={11} weight="bold" color={colors.text} />
				</View>
				<Text variant="body" numberOfLines={2} style={styles.text}>
					{data.line}
				</Text>
			</Pressable>
			<Pressable
				accessibilityRole="button"
				accessibilityLabel="Hide Moosa's line"
				hitSlop={12}
				onPress={() => {
					dismissed.add(hideKey(viewing));
					setTick((t) => t + 1);
				}}
				style={styles.close}
			>
				<Icon name="xmark" size={11} weight="bold" color={colors.textFaint} />
			</Pressable>
		</Animated.View>
	);
}

const BADGE = 22;

const styles = StyleSheet.create({
	strip: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.sm,
		paddingLeft: space.md,
		paddingRight: space.sm,
		paddingVertical: space.sm,
		borderRadius: radius.md,
		backgroundColor: colors.surface,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.line,
	},
	body: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm },
	pressed: { opacity: 0.7 },
	badge: {
		width: BADGE,
		height: BADGE,
		borderRadius: BADGE / 2,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.lilac,
		backgroundImage: SPARK,
	},
	text: { flex: 1 },
	close: {
		width: 28,
		height: 28,
		alignItems: "center",
		justifyContent: "center",
	},
});
