import type { PeriodRow, PeriodSummary } from "@moosa/shared";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { PersonPicker } from "@/components/money/PersonPicker";
import { Card, ListRow, Tag, Text } from "@/components/ui";
import { splitMoney } from "@/lib/display";
import { moneyCopy } from "@/lib/money";
import { dayTitle } from "@/lib/period-dates";
import { kindLabel } from "@/lib/purchase-context-copy";
import { base, colors, radius, space, type } from "@/lib/theme";

const sub = (...parts: (string | null | undefined)[]) =>
	parts.filter(Boolean).join(", ");

/** A purchase opens its detail; money in opens "Who's this?" in place. */
export function Row({
	row,
	note,
	today,
	withDay = false,
}: {
	row: PeriodRow;
	/** A line instead of the category and time: an impulse's reason. */
	note?: string;
	today: string;
	withDay?: boolean;
}) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const when = withDay ? dayTitle(row.date, today) : row.time;
	if (row.kind === "purchase") {
		return (
			<ListRow
				title={row.title}
				subtitle={
					note
						? sub(note, when)
						: sub(
								row.detail ?? (row.person ? "To a person" : null),
								row.said ? kindLabel(row.said) : null,
								when,
							)
				}
				money={row.money}
				onPress={() =>
					router.push({ pathname: "/transaction/[id]", params: { id: row.id } })
				}
			/>
		);
	}
	const amount = splitMoney(row.money);
	return (
		<View>
			<ListRow
				title={row.title}
				subtitle={sub(
					row.unknown ? moneyCopy.timelineUnknown : row.detail,
					when,
				)}
				money={row.money}
				onPress={row.key ? () => setOpen((v) => !v) : undefined}
				trailing={<Tag label="In" variant="soft" />}
			/>
			{open && row.key ? (
				<Card style={styles.picker}>
					<Text variant="label" tone="muted">
						{`Who sent ${amount.value} ${amount.unit}?`}
					</Text>
					<PersonPicker
						personKey={row.key}
						direction="in"
						saved={null}
						onSaved={() => setOpen(false)}
					/>
				</Card>
			) : null}
		</View>
	);
}

export function RowList({
	rows,
	today,
	empty,
}: {
	rows: { row: PeriodRow; note?: string }[];
	today: string;
	empty?: string;
}) {
	if (rows.length === 0)
		return empty ? (
			<Text variant="body" tone="muted" style={styles.empty}>
				{empty}
			</Text>
		) : null;
	return (
		<View style={styles.rows}>
			{rows.map(({ row, note }) => (
				<Row key={row.id} row={row} note={note} today={today} withDay />
			))}
		</View>
	);
}

/** Money out to friends against what came back, person by person. */
export function Friends({ friends }: { friends: PeriodSummary["friends"] }) {
	return (
		<Card style={styles.friends}>
			{friends.people.slice(0, 6).map((p) => {
				const sent = Number(p.sent.amount);
				const back = Number(p.back.amount);
				return (
					<View key={p.key} style={base.row}>
						<Text variant="amount" numberOfLines={1} style={styles.flex}>
							{p.name}
						</Text>
						<Text variant="label" tone="muted">
							{[
								sent > 0 ? `sent ${fmt(p.sent)}` : null,
								back > 0 ? `back ${fmt(p.back)}` : null,
							]
								.filter(Boolean)
								.join(" · ")}
						</Text>
					</View>
				);
			})}
		</Card>
	);
}

const fmt = (m: PeriodRow["money"]) => {
	const s = splitMoney(m);
	return `${s.value} ${s.unit}`;
};

const OPEN_FIRST = 2;

/**
 * Every purchase and payment in, by day, newest first. The first days are
 * open; the rest open with a tap. Typing filters by shop, person or category.
 */
export function DaysList({
	days,
	today,
}: {
	days: PeriodSummary["days"];
	today: string;
}) {
	const [query, setQuery] = useState("");
	const [toggled, setToggled] = useState<Set<string>>(new Set());
	const q = query.trim().toLowerCase();
	const shown = useMemo(
		() =>
			q
				? days
						.map((d) => ({
							...d,
							rows: d.rows.filter((r) =>
								`${r.title} ${r.detail ?? ""}`.toLowerCase().includes(q),
							),
						}))
						.filter((d) => d.rows.length > 0)
				: days,
		[days, q],
	);
	const isOpen = (date: string, i: number) =>
		q !== "" || i < OPEN_FIRST !== toggled.has(date);
	return (
		<View style={styles.rows}>
			{days.length > 2 ? (
				<TextInput
					value={query}
					onChangeText={setQuery}
					placeholder="Search shops, people, categories"
					placeholderTextColor={colors.textFaint}
					clearButtonMode="while-editing"
					autoCorrect={false}
					returnKeyType="search"
					accessibilityLabel="Search this period"
					style={styles.search}
				/>
			) : null}
			{shown.length === 0 ? (
				<Text variant="body" tone="muted" style={styles.empty}>
					{q ? `Nothing matches “${query.trim()}”.` : "Nothing in this period."}
				</Text>
			) : null}
			{shown.map((d, i) => {
				const open = isOpen(d.date, i);
				const spent = Number(d.spent.amount);
				const came = Number(d.in.amount);
				return (
					<View key={d.date} style={styles.day}>
						<Pressable
							onPress={() =>
								setToggled((s) => {
									const next = new Set(s);
									if (next.has(d.date)) next.delete(d.date);
									else next.add(d.date);
									return next;
								})
							}
							disabled={q !== ""}
							accessibilityRole="button"
							accessibilityState={{ expanded: open }}
							style={({ pressed }) => [
								styles.dayHead,
								pressed && styles.pressed,
							]}
						>
							<View style={styles.flex}>
								<Text variant="amount">{dayTitle(d.date, today)}</Text>
								{d.context ? (
									<Text variant="label" tone="muted" numberOfLines={2}>
										{d.context}
									</Text>
								) : null}
							</View>
							<View style={styles.dayTotals}>
								{spent > 0 ? (
									<Text variant="amount">{fmt(d.spent)}</Text>
								) : null}
								{came > 0 ? (
									<Text variant="label" tone="muted">{`+${fmt(d.in)} in`}</Text>
								) : null}
							</View>
							<Text variant="title" tone="muted" style={styles.chev}>
								{open ? "⌃" : "⌄"}
							</Text>
						</Pressable>
						{open ? (
							<View style={styles.rows}>
								{d.rows.map((r) => (
									<Row key={r.id} row={r} today={today} />
								))}
							</View>
						) : null}
					</View>
				);
			})}
		</View>
	);
}

const styles = StyleSheet.create({
	rows: { gap: space.rowGap },
	empty: { paddingVertical: space.sm },
	picker: { marginTop: space.rowGap, gap: space.sm },
	friends: { gap: space.md },
	flex: { flex: 1 },
	search: {
		...type.body,
		color: colors.text,
		backgroundColor: colors.surface,
		borderRadius: radius.md,
		paddingHorizontal: 14,
		paddingVertical: 12,
		marginBottom: space.xs,
	},
	day: { gap: space.rowGap, marginBottom: space.sm },
	dayHead: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		paddingVertical: space.xs,
		paddingHorizontal: 2,
	},
	dayTotals: { alignItems: "flex-end" },
	chev: { width: 16, textAlign: "center" },
	pressed: { opacity: 0.6 },
});
