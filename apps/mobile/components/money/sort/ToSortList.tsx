import type { SortChoice, ToSortItem } from "@moosa/shared";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, View } from "react-native";
import Animated, {
	FadeIn,
	FadeOut,
	LinearTransition,
} from "react-native-reanimated";
import { Icon, MerchantMark, OnDark, Text } from "@/components/ui";
import { formatMoney } from "@/lib/display";
import { settled } from "@/lib/haptics";
import { timing, useReduceMotion } from "@/lib/motion";
import { dayTitle } from "@/lib/period-dates";
import { useSaveSort, useSortAll } from "@/lib/sort";
import {
	ALL_CATEGORIES,
	answerLabel,
	RECEIPT_MS,
	sortCopy,
	whyLine,
} from "@/lib/sort-core";
import { colors, radius, space } from "@/lib/theme";
import { SortChips } from "./SortChips";

type Receipt = {
	item: ToSortItem;
	choice: SortChoice;
	before: { category: string | null; note: string | null } | null;
	/** "Same for all" was tapped: what was said for them before. */
	all?: { before: string | null };
	failed?: boolean;
};

const move = LinearTransition.duration(timing.enter.duration).easing(
	timing.enter.easing,
);

/**
 * The payments still to sort (#317), each a white row with one-tap answers.
 * A tap saves at once: the row turns into "Filed as Transport · Undo" for a
 * few seconds (with "Same for all payments to them?"), then leaves, and the
 * tiles above move with the refetch.
 */
export function ToSortList({
	items,
	today,
	onSorted,
}: {
	items: readonly ToSortItem[];
	today: string;
	/** A row was filed (+1) or taken back (-1), for the counter above. */
	onSorted?: (change: 1 | -1) => void;
}) {
	const router = useRouter();
	const reduced = useReduceMotion();
	const save = useSaveSort();
	const all = useSortAll();
	const [receipts, setReceipts] = useState<Map<string, Receipt>>(new Map());
	const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
	useEffect(
		() => () => {
			for (const t of timers.current.values()) clearTimeout(t);
		},
		[],
	);

	const drop = (id: string, ms = RECEIPT_MS) => {
		const old = timers.current.get(id);
		if (old) clearTimeout(old);
		timers.current.set(
			id,
			setTimeout(() => {
				timers.current.delete(id);
				setReceipts((r) => {
					const next = new Map(r);
					next.delete(id);
					return next;
				});
			}, ms),
		);
	};
	const put = (id: string, r: Receipt | null) =>
		setReceipts((m) => {
			const next = new Map(m);
			if (r) next.set(id, r);
			else next.delete(id);
			return next;
		});

	// mutateAsync, not mutate: each row's save resolves on its own, however
	// fast the taps come.
	const pick = (item: ToSortItem, choice: SortChoice) => {
		const receipt: Receipt = { item, choice, before: null };
		put(item.id, receipt);
		onSorted?.(1);
		AccessibilityInfo.announceForAccessibility(sortCopy.filed(choice.label));
		save.mutateAsync({ id: item.id, category: choice.id }).then(
			(out) => {
				settled();
				put(item.id, { ...receipt, before: out.before });
				drop(item.id);
			},
			() => {
				onSorted?.(-1);
				put(item.id, { ...receipt, failed: true });
			},
		);
	};

	const undo = (r: Receipt) => {
		const t = timers.current.get(r.item.id);
		if (t) clearTimeout(t);
		put(r.item.id, null);
		onSorted?.(-1);
		if (r.all) all.mutateAsync({ id: r.item.id, category: r.all.before });
		save
			.mutateAsync({
				id: r.item.id,
				category: r.before?.category ?? null,
				note: r.before?.note ?? null,
			})
			.catch(() => {});
	};

	const sameForAll = (r: Receipt) => {
		const next: Receipt = { ...r, all: { before: null } };
		put(r.item.id, next);
		all.mutateAsync({ id: r.item.id, category: r.choice.id }).then(
			(out) => {
				settled();
				put(r.item.id, { ...next, all: { before: out.before } });
				drop(r.item.id);
			},
			() => put(r.item.id, { ...r, failed: true }),
		);
		drop(r.item.id, RECEIPT_MS * 2);
	};

	// Rows filed in this visit stay as receipts until their time is up, even
	// after the refetch has dropped them from the list.
	const live = items.filter((i) => !receipts.has(i.id));
	const shown: (ToSortItem | Receipt)[] = [...[...receipts.values()], ...live];
	return (
		<OnDark.Provider value={false}>
			<View style={styles.list}>
				{shown.map((x) =>
					"choice" in x ? (
						<Animated.View
							key={x.item.id}
							layout={reduced ? undefined : move}
							entering={reduced ? undefined : FadeIn}
							exiting={reduced ? undefined : FadeOut}
							style={[styles.row, styles.receipt]}
						>
							<View style={styles.tick}>
								<Icon
									name={x.failed ? "exclamationmark" : "checkmark"}
									size={13}
									weight="bold"
									color={colors.onDark}
								/>
							</View>
							<View style={styles.flex}>
								<Text variant="amount" numberOfLines={1}>
									{x.failed ? sortCopy.failed : sortCopy.filed(x.choice.label)}
								</Text>
								<Text variant="label" numberOfLines={1}>
									{x.all
										? sortCopy.scopeDone(x.item)
										: `${x.item.title}, ${formatMoney(x.item.money)}`}
								</Text>
								{!x.all && !x.failed && x.choice.id !== "testing" ? (
									<Pressable
										hitSlop={8}
										accessibilityRole="button"
										onPress={() => sameForAll(x)}
									>
										<Text variant="label" style={styles.link}>
											{sortCopy.scope(x.item)}
										</Text>
									</Pressable>
								) : null}
							</View>
							<Pressable
								hitSlop={12}
								accessibilityRole="button"
								accessibilityLabel={x.failed ? "Try again" : sortCopy.undo}
								onPress={() => (x.failed ? pick(x.item, x.choice) : undo(x))}
								style={styles.undo}
							>
								<Text variant="amount" style={styles.undoText}>
									{x.failed ? "Retry" : sortCopy.undo}
								</Text>
							</Pressable>
						</Animated.View>
					) : (
						<Animated.View
							key={x.id}
							layout={reduced ? undefined : move}
							exiting={reduced ? undefined : FadeOut}
							style={styles.row}
						>
							<Pressable
								accessibilityRole="button"
								accessibilityHint="Opens the payment"
								onPress={() => router.push(`/transaction/${x.id}`)}
								style={styles.head}
							>
								<MerchantMark
									logo={x.logo}
									initials={x.initials}
									category={x.category}
									kind="out"
									person={x.person}
									size={38}
								/>
								<View style={styles.flex}>
									<Text variant="amount" numberOfLines={1}>
										{x.title}
									</Text>
									<Text variant="label" numberOfLines={1}>
										{[
											dayTitle(x.date, today),
											whyLine(x),
											x.group ? `Part of ${x.group.name}` : null,
										]
											.filter(Boolean)
											.join(" · ")}
									</Text>
								</View>
								<Text variant="amount" style={styles.tabular}>
									{formatMoney(x.money)}
								</Text>
							</Pressable>
							<SortChips
								label={`What was ${x.title}?`}
								choices={x.choices}
								more={ALL_CATEGORIES}
								picked={null}
								suggested={x.suggestion?.category ?? null}
								onPick={(c) => pick(x, c)}
							/>
						</Animated.View>
					),
				)}
			</View>
		</OnDark.Provider>
	);
}

const styles = StyleSheet.create({
	list: { gap: space.sm },
	row: {
		backgroundColor: colors.surface,
		borderRadius: radius.md,
		padding: space.md,
		gap: space.md,
	},
	head: { flexDirection: "row", alignItems: "center", gap: space.md },
	flex: { flex: 1, gap: 2 },
	tabular: { fontVariant: ["tabular-nums"] },
	receipt: { flexDirection: "row", alignItems: "center" },
	tick: {
		width: 26,
		height: 26,
		borderRadius: 13,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.text,
	},
	link: { color: colors.violet, marginTop: 2 },
	undo: { minHeight: 44, justifyContent: "center", paddingLeft: space.sm },
	undoText: { textDecorationLine: "underline" },
});
