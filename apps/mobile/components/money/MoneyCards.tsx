import type {
	Balance,
	FeedFilter,
	PeriodAction,
	PeriodSummary,
} from "@moosa/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
	Button,
	Card,
	CategoryIcon,
	Icon,
	Text,
	Unfold,
} from "@/components/ui";
import { api } from "@/lib/api";
import { formatSigned, useSetBalance } from "@/lib/balance";
import { formatMoney } from "@/lib/display";
import { goalsKey } from "@/lib/goals";
import { settled, tap } from "@/lib/haptics";
import { colors, radius, space } from "@/lib/theme";

export type Panel = "where" | "in" | "friends";

const PANEL_WORDS: Record<Panel, string> = {
	where: "See where it went",
	in: "See what came in",
	friends: "See who",
};

/** The button's words for an action: what will happen, plainly. */
export function actionLabel(a: PeriodAction): string {
	if (a.kind === "limit") return "Set a limit";
	if (a.kind === "filter")
		return a.count === 1 ? "See the purchase" : `See the ${a.count} purchases`;
	return PANEL_WORDS[a.panel];
}

// The one insight (#267, D7): one sentence and the one thing to do about it.
// "Set a limit" drafts the goal right here; one tap saves it.
export function InsightCard({
	text,
	action,
	onFilter,
	onPanel,
}: {
	text: string;
	action: PeriodAction | null;
	onFilter: (f: FeedFilter) => void;
	onPanel: (p: Panel, category: string | null) => void;
}) {
	const qc = useQueryClient();
	const [drafting, setDrafting] = useState(false);
	const [saved, setSaved] = useState(false);
	const save = useMutation({
		mutationFn: (a: Extract<PeriodAction, { kind: "limit" }>) =>
			parseResponse(
				api.api.goals.$post({
					json: {
						type: "limit",
						originalWords: `Keep ${a.label.toLowerCase()} under ${formatMoney(a.cap)} a ${a.period}`,
						subject: a.category,
						cap: a.cap,
						period: a.period,
					},
				}),
			),
		onSuccess: () => {
			settled();
			setSaved(true);
			setDrafting(false);
			qc.invalidateQueries({ queryKey: goalsKey });
		},
	});
	const press = () => {
		if (!action) return;
		tap();
		if (action.kind === "limit") setDrafting(true);
		else if (action.kind === "filter") onFilter(action.filter);
		else onPanel(action.panel, action.category);
	};
	const limit = action?.kind === "limit" ? action : null;
	return (
		<Card variant="highlight" style={styles.insight}>
			<Text variant="body" style={styles.insightText}>
				{text}
			</Text>
			{saved && limit ? (
				<View style={styles.done}>
					<Icon name="checkmark.circle.fill" size={16} color={colors.text} />
					<Text variant="label" tone="default">
						{`Limit set: ${formatMoney(limit.cap)} a ${limit.period} on ${limit.label.toLowerCase()}`}
					</Text>
				</View>
			) : drafting && limit ? (
				<Unfold open gap={0}>
					<View style={styles.draft}>
						<Text variant="amount">
							{`${limit.label}: up to ${formatMoney(limit.cap)} a ${limit.period}`}
						</Text>
						<Text variant="label" tone="default">
							About your usual, so it holds without a squeeze. You can change it
							in Goals.
						</Text>
						<View style={styles.buttons}>
							<View style={styles.flex}>
								<Button
									label="Save limit"
									onPress={() => save.mutate(limit)}
									loading={save.isPending}
								/>
							</View>
							<View style={styles.flex}>
								<Button
									label="Not now"
									variant="secondary"
									onPress={() => setDrafting(false)}
								/>
							</View>
						</View>
						{save.isError ? (
							<Text variant="label" tone="danger">
								That didn't save. Try again?
							</Text>
						) : null}
					</View>
				</Unfold>
			) : action ? (
				<View style={styles.actionRow}>
					<Button label={actionLabel(action)} onPress={press} />
				</View>
			) : null}
		</Card>
	);
}

// After 14 days on the user's own number (#270): one gentle check.
export function BalanceCheck({
	balance,
	onFix,
}: {
	balance: Balance;
	onFix: () => void;
}) {
	const set = useSetBalance();
	if (!balance.checkDue || !balance.money) return null;
	const amount = Number(balance.money.amount);
	return (
		<Card style={styles.check}>
			<Text variant="body">
				{`Moosa thinks you have ${formatSigned(balance.money)}. Right?`}
			</Text>
			<View style={styles.buttons}>
				<View style={styles.flex}>
					<Button
						label="Yes, right"
						onPress={() => set.mutate(amount)}
						loading={set.isPending}
					/>
				</View>
				<View style={styles.flex}>
					<Button label="Fix it" variant="secondary" onPress={onFix} />
				</View>
			</View>
		</Card>
	);
}

function PanelTile({
	title,
	value,
	children,
	onPress,
}: {
	title: string;
	value: string;
	children?: React.ReactNode;
	onPress: () => void;
}) {
	return (
		<Pressable
			onPress={onPress}
			accessibilityRole="button"
			accessibilityLabel={`${title}, ${value}`}
			style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
		>
			<View style={styles.tileTop}>{children}</View>
			<Text variant="label" numberOfLines={1}>
				{title}
			</Text>
			<Text variant="amount" numberOfLines={1} style={styles.tileValue}>
				{value}
			</Text>
		</Pressable>
	);
}

// Three doors (#267): where it went, what came in, friends. Each opens a
// sheet with depth; the tile shows only the one number that makes it worth
// opening.
export function Panels({
	summary,
	onOpen,
}: {
	summary: PeriodSummary;
	onOpen: (p: Panel) => void;
}) {
	const top = summary.categories.slice(0, 3);
	const f = summary.friends;
	const net = Number(f.back.amount) - Number(f.sent.amount);
	return (
		<View style={styles.panels}>
			<PanelTile
				title="Where it went"
				value={formatMoney(summary.spent)}
				onPress={() => onOpen("where")}
			>
				<View style={styles.icons}>
					{top.map((c, i) => (
						<View key={c.category} style={i > 0 && styles.overlap}>
							<CategoryIcon category={c.category} size={26} />
						</View>
					))}
				</View>
			</PanelTile>
			<PanelTile
				title="Money in"
				value={formatMoney(summary.in)}
				onPress={() => onOpen("in")}
			>
				<CategoryIcon category={null} kind="in" size={26} />
			</PanelTile>
			<PanelTile
				title="With friends"
				value={
					f.people.length === 0
						? "Nobody yet"
						: formatSigned(
								{ amount: net.toFixed(2), currency: f.net.currency },
								{ plus: true },
							)
				}
				onPress={() => onOpen("friends")}
			>
				<View style={styles.people}>
					<Icon name="person.2.fill" size={14} color={colors.textMuted} />
				</View>
			</PanelTile>
		</View>
	);
}

const styles = StyleSheet.create({
	insight: { gap: space.md, padding: space.lg },
	insightText: { fontSize: 16, lineHeight: 22 },
	actionRow: { flexDirection: "row" },
	draft: { gap: space.sm },
	done: { flexDirection: "row", alignItems: "center", gap: space.sm },
	buttons: { flexDirection: "row", gap: space.sm, marginTop: space.xs },
	flex: { flex: 1 },
	check: { gap: space.md },
	panels: { flexDirection: "row", gap: space.sm },
	tile: {
		flex: 1,
		backgroundColor: colors.surface,
		borderRadius: radius.md,
		padding: space.md,
		gap: 2,
	},
	tileTop: { height: 30, justifyContent: "center", marginBottom: space.xs },
	tileValue: { fontVariant: ["tabular-nums"] },
	pressed: { opacity: 0.7 },
	icons: { flexDirection: "row" },
	overlap: { marginLeft: -6 },
	people: {
		width: 26,
		height: 26,
		borderRadius: 8,
		backgroundColor: colors.surfaceAlt,
		alignItems: "center",
		justifyContent: "center",
	},
});
