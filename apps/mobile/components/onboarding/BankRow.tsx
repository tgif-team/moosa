import type { BankListItem } from "@moosa/shared";
import { useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { Tag, Text } from "@/components/ui";
import { bankInitial } from "@/lib/onboarding/bank";
import { base, colors, radius, space } from "@/lib/theme";

const LOGO = 36;

/**
 * A bank's logo, or its first letter when there is none or it won't load.
 * Draws ink on a light tile, so on dark glass wrap it in OnDark false.
 */
export function BankLogo({
	bank,
	size = LOGO,
}: {
	bank: Pick<BankListItem, "name" | "logo">;
	/** Larger on "Before you go" (88, the step's icon tile); the list keeps 36. */
	size?: number;
}) {
	const [broken, setBroken] = useState(false);
	const large = size > LOGO;
	// layout only: the tile, and the picture inset by a sixth of it
	const tile = { width: size, height: size };
	const inner = size - Math.round(size / 6);
	const frame = [styles.logo, tile, large && styles.logoLarge];
	if (bank.logo && !broken) {
		return (
			<View style={frame}>
				<Image
					source={{ uri: bank.logo }}
					style={{ width: inner, height: inner }}
					resizeMode="contain"
					onError={() => setBroken(true)}
					accessibilityIgnoresInvertColors
				/>
			</View>
		);
	}
	return (
		<View style={[frame, styles.initial]}>
			<Text variant={large ? "figure" : "amount"} tone="muted">
				{bankInitial(bank.name)}
			</Text>
		</View>
	);
}

// One bank in the "Pick your bank" list: logo, name, and a chevron. Tapping
// it is the answer, so the list needs no Continue button.
export function BankRow({
	bank,
	onPress,
}: {
	bank: BankListItem;
	onPress: () => void;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={bank.sandbox ? `${bank.name}, test bank` : bank.name}
			onPress={onPress}
			style={({ pressed }) => [
				base.card,
				base.row,
				styles.row,
				pressed && styles.pressed,
			]}
		>
			<BankLogo bank={bank} />
			<Text variant="amount" numberOfLines={2} style={styles.name}>
				{bank.name}
			</Text>
			{/* Tag aligns itself to the top; the wrapper centres it in the row. */}
			{bank.sandbox ? (
				<View>
					<Tag label="Test bank" variant="soft" />
				</View>
			) : null}
			<Text variant="title" tone="muted">
				›
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	row: { minHeight: 60, gap: space.md },
	pressed: { opacity: 0.8 },
	name: { flex: 1 },
	logo: {
		borderRadius: radius.sm,
		overflow: "hidden",
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.surface,
		borderWidth: 1,
		borderColor: colors.line,
	},
	logoLarge: { borderRadius: radius.md },
	initial: { backgroundColor: colors.surfaceAlt, borderColor: "transparent" },
});
