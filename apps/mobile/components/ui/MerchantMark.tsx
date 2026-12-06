import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import { categoryLook, IN_GREEN, wash } from "@/lib/categories";
import { logoFor } from "@/lib/feed";
import { colors } from "@/lib/theme";
import { Icon } from "./Icon";
import { Text } from "./Text";

// Who's on the other side of a payment (#267, D4): the shop's logo when Moosa
// knows it, otherwise initials on the category's wash (people get a neutral
// one). The logo came inside the feed's answer (#308), so it draws at once;
// with logos switched off on the server, every row shows initials. Money in
// carries a small green arrow, like a bank app's thread.
export function MerchantMark({
	logo,
	initials,
	category,
	kind,
	person,
	size = 42,
	onDark = false,
}: {
	logo: string | null;
	initials: string;
	category: string | null;
	kind: "in" | "out";
	person: boolean;
	size?: number;
	/** On a dark hero: a person's initials draw white on a light wash. */
	onDark?: boolean;
}) {
	const [failed, setFailed] = useState(false);
	const uri = logoFor(logo);
	const look = categoryLook(category, kind);
	const tint = person ? colors.textMuted : look.color;
	const light = person && onDark;
	const ink = light ? colors.onDark : tint;
	const fill = light ? "rgba(255,255,255,0.18)" : wash(tint, 0.16);
	const round = { width: size, height: size, borderRadius: size / 2 };
	return (
		<View style={round}>
			{uri && !failed ? (
				<View style={[styles.logo, round]}>
					<Image
						source={{ uri }}
						style={{ width: size * 0.62, height: size * 0.62 }}
						resizeMode="contain"
						onError={() => setFailed(true)}
						accessibilityIgnoresInvertColors
					/>
				</View>
			) : (
				<View style={[styles.center, round, { backgroundColor: fill }]}>
					<Text
						style={[styles.initials, { color: ink, fontSize: size * 0.36 }]}
					>
						{initials}
					</Text>
				</View>
			)}
			{kind === "in" ? (
				<View style={styles.badge}>
					<Icon
						name="arrow.down.left"
						size={9}
						color={colors.surface}
						weight="bold"
					/>
				</View>
			) : null}
		</View>
	);
}

const styles = StyleSheet.create({
	logo: {
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.surface,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.line,
		overflow: "hidden",
	},
	center: { alignItems: "center", justifyContent: "center" },
	initials: { fontWeight: "600", letterSpacing: 0.2 },
	badge: {
		position: "absolute",
		right: -2,
		bottom: -2,
		width: 17,
		height: 17,
		borderRadius: 9,
		backgroundColor: IN_GREEN,
		borderWidth: 2,
		borderColor: colors.surface,
		alignItems: "center",
		justifyContent: "center",
	},
});
