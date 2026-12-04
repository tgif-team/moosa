import type { Money } from "@moosa/shared";
import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { splitMoney } from "@/lib/display";
import { base, space } from "@/lib/theme";
import { Text } from "./Text";

export type ListRowProps = {
	title: string;
	subtitle?: string;
	money?: Money;
	trailing?: ReactNode;
	onPress?: () => void;
};

export function ListRow({
	title,
	subtitle,
	money,
	trailing,
	onPress,
}: ListRowProps) {
	const amount = money ? splitMoney(money) : null;
	// With money: "Merchant, context" on top, the amount below (mockup D).
	// Without: the subtitle on top, the title below.
	const top = amount ? [title, subtitle].filter(Boolean).join(", ") : subtitle;
	const end =
		trailing ??
		(onPress ? (
			<Text variant="title" tone="muted">
				›
			</Text>
		) : null);
	return (
		<Pressable
			disabled={!onPress}
			onPress={onPress}
			accessibilityRole={onPress ? "button" : undefined}
			style={({ pressed }) => [base.card, base.row, pressed && styles.pressed]}
		>
			<View style={styles.text}>
				{top ? (
					<Text variant="label" numberOfLines={1}>
						{top}
					</Text>
				) : null}
				<Text variant="amount" numberOfLines={1}>
					{amount ? (
						<>
							{amount.value}
							<Text tone="faint">{`\u00A0${amount.unit}`}</Text>
						</>
					) : (
						title
					)}
				</Text>
			</View>
			{end ? <View>{end}</View> : null}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	text: { flex: 1, gap: 2, marginRight: space.md },
	pressed: { opacity: 0.8 },
});
