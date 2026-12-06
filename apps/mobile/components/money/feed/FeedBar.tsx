import { FEED_FILTERS, type FeedFilter } from "@moosa/shared";
import { useState } from "react";
import {
	Pressable,
	ScrollView,
	StyleSheet,
	TextInput,
	View,
} from "react-native";
import { Icon, Text } from "@/components/ui";
import { colors, radius, space } from "@/lib/theme";
import { monthLabel } from "./rows";

export const FILTER_LABELS: Record<FeedFilter, string> = {
	unplanned: "Unplanned",
	biggest: "Biggest",
	in: "Money in",
	friends: "Friends",
	bills: "Bills",
};

function Chip({
	label,
	on,
	onPress,
}: {
	label: string;
	on: boolean;
	onPress: () => void;
}) {
	return (
		<Pressable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityState={{ selected: on }}
			hitSlop={{ top: 6, bottom: 6 }}
			style={({ pressed }) => [
				styles.chip,
				on && styles.chipOn,
				pressed && styles.pressed,
			]}
		>
			<Text variant="tag" style={on ? styles.chipTextOn : styles.chipText}>
				{label}
			</Text>
		</Pressable>
	);
}

// The feed's sticky bar (#267): the months, a search field, and filters.
// It stays under the top edge while the thread scrolls under it.
export function FeedBar({
	months,
	month,
	today,
	onMonth,
	query,
	onQuery,
	filter,
	onFilter,
}: {
	months: string[];
	month: string;
	today: string;
	onMonth: (m: string) => void;
	query: string;
	onQuery: (q: string) => void;
	filter: FeedFilter | null;
	onFilter: (f: FeedFilter | null) => void;
}) {
	const [filtering, setFiltering] = useState(filter !== null);
	const showFilters = filtering || filter !== null;
	return (
		<View style={styles.bar}>
			<View style={styles.top}>
				<View style={styles.search}>
					<Icon name="magnifyingglass" size={15} color={colors.textMuted} />
					<TextInput
						value={query}
						onChangeText={onQuery}
						placeholder="Search shops, people, amounts"
						placeholderTextColor={colors.textFaint}
						style={styles.input}
						returnKeyType="search"
						clearButtonMode="while-editing"
						autoCorrect={false}
						accessibilityLabel="Search your transactions"
					/>
				</View>
				<Pressable
					onPress={() => {
						if (showFilters) {
							setFiltering(false);
							onFilter(null);
						} else setFiltering(true);
					}}
					accessibilityRole="button"
					accessibilityLabel={showFilters ? "Close filters" : "Filters"}
					accessibilityState={{ expanded: showFilters }}
					style={({ pressed }) => [
						styles.toggle,
						showFilters && styles.chipOn,
						pressed && styles.pressed,
					]}
				>
					<Icon
						name={showFilters ? "xmark" : "line.3.horizontal.decrease"}
						size={15}
						color={showFilters ? colors.surface : colors.text}
					/>
				</Pressable>
			</View>
			{showFilters ? (
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerStyle={styles.months}
					keyboardShouldPersistTaps="handled"
				>
					{FEED_FILTERS.map((f) => (
						<Chip
							key={f}
							label={FILTER_LABELS[f]}
							on={filter === f}
							onPress={() => onFilter(filter === f ? null : f)}
						/>
					))}
				</ScrollView>
			) : query.length > 0 ? null : (
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerStyle={styles.months}
				>
					{months.map((m) => (
						<Chip
							key={m}
							label={monthLabel(m, today)}
							on={m === month}
							onPress={() => onMonth(m)}
						/>
					))}
				</ScrollView>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	bar: {
		backgroundColor: colors.bg,
		paddingTop: space.md,
		paddingBottom: space.xs,
		gap: space.sm,
	},
	top: {
		flexDirection: "row",
		gap: space.sm,
		marginHorizontal: space.screen,
	},
	toggle: {
		width: 40,
		height: 40,
		borderRadius: radius.pill,
		backgroundColor: colors.surface,
		alignItems: "center",
		justifyContent: "center",
	},
	search: {
		flex: 1,
		flexDirection: "row",
		alignItems: "center",
		gap: space.sm,
		backgroundColor: colors.surface,
		borderRadius: radius.pill,
		paddingHorizontal: 14,
		height: 40,
	},
	input: { flex: 1, fontSize: 15, color: colors.text, height: 40 },
	months: { paddingHorizontal: space.screen, gap: space.sm },
	chip: {
		paddingHorizontal: 14,
		height: 32,
		justifyContent: "center",
		borderRadius: radius.pill,
		backgroundColor: colors.surface,
	},
	chipOn: { backgroundColor: colors.text },
	chipText: { color: colors.text },
	chipTextOn: { color: colors.surface },
	pressed: { opacity: 0.7 },
});
