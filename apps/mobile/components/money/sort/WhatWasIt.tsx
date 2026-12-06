import type { PaymentDetail, SortChoice } from "@moosa/shared";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
	AccessibilityInfo,
	Pressable,
	StyleSheet,
	TextInput,
	View,
} from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { Card, CategoryIcon, Icon, Text } from "@/components/ui";
import { settled } from "@/lib/haptics";
import { useReduceMotion } from "@/lib/motion";
import { useSaveSort, useSortAll, useSortGroups } from "@/lib/sort";
import {
	ALL_CATEGORIES,
	answerLabel,
	groupLine,
	RECEIPT_MS,
	sortCopy,
	stateLine,
	TESTING,
} from "@/lib/sort-core";
import { colors, radius, space, type } from "@/lib/theme";
import { SortChips } from "./SortChips";

type Props = {
	transactionId: string;
	title: string;
	person: boolean;
	/** What it counts as now (the purchase's category). */
	category: string | null;
	guessed: boolean;
	payment: PaymentDetail;
};

type Receipt = {
	label: string;
	before: { category: string | null; note: string | null } | null;
	all?: { before: string | null } | "saving";
};

/**
 * "What was it?" (#317), right under the hero: what this payment counts as
 * and how sure that is, the answers (a tap saves at once, with Undo), then
 * "Same for all payments to them?", the trip or event it was part of, and a
 * note. Every save says "Saved"; there is no Done to find.
 */
export function WhatWasIt({
	transactionId,
	title,
	person,
	category,
	guessed,
	payment,
}: Props) {
	const save = useSaveSort();
	const all = useSortAll();
	const reduced = useReduceMotion();
	const own = payment.purpose?.category ?? null;
	const testing =
		own === "transfer" && payment.purpose?.note === "Just testing";
	const choices: SortChoice[] = [
		...payment.choices.filter((c) => c.id !== "gift" || !person),
		...(person ? [{ id: TESTING, label: "Just testing" }] : []),
	];
	const unsorted =
		category === null ||
		category === "other" ||
		(person && category === "transfer" && own === null);
	const current = testing ? TESTING : (own ?? (unsorted ? null : category));
	const [picked, setPicked] = useState<string | null>(current);
	useEffect(() => setPicked(current), [current]);
	const [receipt, setReceipt] = useState<Receipt | null>(null);
	const [failed, setFailed] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	useEffect(
		() => () => {
			if (timer.current) clearTimeout(timer.current);
		},
		[],
	);
	const later = (ms = RECEIPT_MS * 2) => {
		if (timer.current) clearTimeout(timer.current);
		timer.current = setTimeout(() => setReceipt(null), ms);
	};
	const label = answerLabel(picked, [...choices, ...ALL_CATEGORIES]);
	const state = stateLine({
		category,
		own: own !== null,
		guessed,
		person,
		label,
	});

	const pick = (c: SortChoice) => {
		const was = picked;
		setPicked(c.id);
		setFailed(false);
		AccessibilityInfo.announceForAccessibility(sortCopy.filed(c.label));
		save.mutate(
			{ id: transactionId, category: c.id },
			{
				onSuccess: (out) => {
					settled();
					setReceipt({ label: c.label, before: out.before });
					later();
				},
				onError: () => {
					setPicked(was);
					setFailed(true);
				},
			},
		);
	};
	const undo = () => {
		if (!receipt) return;
		if (timer.current) clearTimeout(timer.current);
		const r = receipt;
		setReceipt(null);
		if (r.all && r.all !== "saving")
			all.mutate({ id: transactionId, category: r.all.before });
		save.mutate({
			id: transactionId,
			category: r.before?.category ?? null,
			note: r.before?.note ?? null,
		});
	};
	const sameForAll = () => {
		if (!receipt || !picked) return;
		setReceipt({ ...receipt, all: "saving" });
		all.mutate(
			{ id: transactionId, category: picked },
			{
				onSuccess: (out) => {
					settled();
					setReceipt((r) => r && { ...r, all: { before: out.before } });
					later();
				},
				onError: () => setFailed(true),
			},
		);
	};

	return (
		<Card style={styles.card}>
			<View style={styles.head}>
				<CategoryIcon
					category={picked === TESTING ? "transfer" : picked}
					kind="out"
					size={40}
				/>
				<View style={styles.flex}>
					<Text variant="title">{sortCopy.whatTitle}</Text>
					<Text variant="label">{state}</Text>
				</View>
			</View>
			<SortChips
				label={sortCopy.whatTitle}
				choices={choices}
				more={ALL_CATEGORIES}
				picked={picked}
				suggested={payment.suggested?.category ?? null}
				onPick={pick}
			/>
			{failed ? (
				<Text variant="label" tone="danger">
					{sortCopy.failed}
				</Text>
			) : null}
			{receipt ? (
				<Animated.View
					entering={reduced ? undefined : FadeIn}
					exiting={reduced ? undefined : FadeOut}
					style={styles.receipt}
				>
					<View style={styles.tick}>
						<Icon
							name="checkmark"
							size={13}
							weight="bold"
							color={colors.onDark}
						/>
					</View>
					<View style={styles.flex}>
						<Text variant="amount">{sortCopy.filed(receipt.label)}</Text>
						{receipt.all ? (
							<Text variant="label">
								{receipt.all === "saving"
									? sortCopy.saving
									: sortCopy.scopeDone({ title, person })}
							</Text>
						) : picked !== TESTING ? (
							<Pressable
								hitSlop={8}
								accessibilityRole="button"
								onPress={sameForAll}
							>
								<Text variant="label" style={styles.link}>
									{sortCopy.scope({ title, person })}
								</Text>
							</Pressable>
						) : null}
					</View>
					<Pressable
						hitSlop={12}
						accessibilityRole="button"
						onPress={undo}
						style={styles.undo}
					>
						<Text variant="amount" style={styles.underline}>
							{sortCopy.undo}
						</Text>
					</Pressable>
				</Animated.View>
			) : null}
			<View style={styles.rule} />
			<TripRow
				transactionId={transactionId}
				group={payment.purpose?.group ?? null}
			/>
			<View style={styles.rule} />
			<NoteField
				transactionId={transactionId}
				note={testing ? null : (payment.purpose?.note ?? null)}
			/>
		</Card>
	);
}

/** "Part of Skiing · 3 payments, 259 418 Ft", or the picker to add it to one. */
function TripRow({
	transactionId,
	group,
}: {
	transactionId: string;
	group: { id: string; name: string } | null;
}) {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const groups = useSortGroups(true).data ?? [];
	const save = useSaveSort();
	const [name, setName] = useState("");
	const [adding, setAdding] = useState(false);
	const mine = group ? groups.find((g) => g.id === group.id) : undefined;
	const put = (value: string | null) =>
		save.mutate(
			{ id: transactionId, group: value },
			{
				onSuccess: () => {
					settled();
					setOpen(false);
					setAdding(false);
					setName("");
				},
			},
		);
	return (
		<View style={styles.trip}>
			<Pressable
				accessibilityRole="button"
				accessibilityHint={group ? "Opens the trip or event" : undefined}
				onPress={() =>
					group
						? router.push({ pathname: "/group/[id]", params: { id: group.id } })
						: setOpen((x) => !x)
				}
				style={styles.tripHead}
			>
				<View style={styles.tripIcon}>
					<Icon
						name={group ? "airplane" : "plus"}
						size={15}
						color={colors.violet}
					/>
				</View>
				<View style={styles.flex}>
					<Text variant="amount">
						{group ? `Part of ${group.name}` : sortCopy.tripAdd}
					</Text>
					{mine ? <Text variant="label">{groupLine(mine)}</Text> : null}
				</View>
				{group ? (
					<Pressable
						hitSlop={10}
						accessibilityRole="button"
						onPress={() => setOpen((x) => !x)}
					>
						<Text variant="label" style={styles.link}>
							{open ? "Close" : "Change"}
						</Text>
					</Pressable>
				) : (
					<Icon
						name={open ? "chevron.up" : "chevron.down"}
						size={13}
						color={colors.textFaint}
					/>
				)}
			</Pressable>
			{open ? (
				<View style={styles.picker}>
					{groups
						.filter((g) => g.id !== group?.id)
						.map((g) => (
							<Pressable
								key={g.id}
								accessibilityRole="button"
								onPress={() => put(g.name)}
								style={({ pressed }) => [
									styles.option,
									pressed && styles.pressed,
								]}
							>
								<View style={styles.flex}>
									<Text variant="amount">{g.name}</Text>
									<Text variant="label">{groupLine(g)}</Text>
								</View>
							</Pressable>
						))}
					{adding ? (
						<View style={styles.newRow}>
							<TextInput
								autoFocus
								value={name}
								onChangeText={setName}
								maxLength={60}
								placeholder={sortCopy.tripNewPlaceholder}
								placeholderTextColor={colors.textFaint}
								returnKeyType="done"
								onSubmitEditing={() => name.trim() && put(name.trim())}
								style={[styles.input, styles.flex]}
							/>
							<Pressable
								accessibilityRole="button"
								accessibilityLabel="Add"
								disabled={!name.trim()}
								onPress={() => put(name.trim())}
								style={[styles.add, !name.trim() && styles.off]}
							>
								<Icon
									name="arrow.up"
									size={15}
									weight="bold"
									color={colors.onDark}
								/>
							</Pressable>
						</View>
					) : (
						<Pressable
							accessibilityRole="button"
							onPress={() => setAdding(true)}
							style={({ pressed }) => [
								styles.option,
								pressed && styles.pressed,
							]}
						>
							<Text variant="amount" style={styles.link}>
								{`+ ${sortCopy.tripNew}`}
							</Text>
						</Pressable>
					)}
					{group ? (
						<Pressable
							accessibilityRole="button"
							onPress={() => put(null)}
							style={({ pressed }) => [
								styles.option,
								pressed && styles.pressed,
							]}
						>
							<Text variant="amount" tone="muted">
								{sortCopy.tripRemove}
							</Text>
						</Pressable>
					) : null}
				</View>
			) : null}
		</View>
	);
}

/** One note with a visible label, saved when you leave the field. */
function NoteField({
	transactionId,
	note,
}: {
	transactionId: string;
	note: string | null;
}) {
	const save = useSaveSort();
	const [value, setValue] = useState(note ?? "");
	const [saved, setSaved] = useState(false);
	useEffect(() => setValue(note ?? ""), [note]);
	const commit = () => {
		const next = value.trim();
		if (next === (note ?? "")) return;
		save.mutate(
			{ id: transactionId, note: next || null },
			{
				onSuccess: () => {
					setSaved(true);
					setTimeout(() => setSaved(false), RECEIPT_MS);
				},
			},
		);
	};
	return (
		<View style={styles.note}>
			<View style={styles.noteHead}>
				<Text variant="label" tone="default">
					{sortCopy.noteLabel}
				</Text>
				{save.isPending ? (
					<Text variant="label">{sortCopy.saving}</Text>
				) : saved ? (
					<View style={styles.savedRow}>
						<Icon
							name="checkmark"
							size={11}
							weight="bold"
							color={colors.text}
						/>
						<Text variant="label" tone="default">
							{sortCopy.saved}
						</Text>
					</View>
				) : save.isError ? (
					<Text variant="label" tone="danger">
						{sortCopy.failed}
					</Text>
				) : null}
			</View>
			<TextInput
				value={value}
				onChangeText={setValue}
				onBlur={commit}
				onSubmitEditing={commit}
				submitBehavior="blurAndSubmit"
				returnKeyType="done"
				multiline
				maxLength={280}
				accessibilityLabel={sortCopy.noteLabel}
				placeholder={sortCopy.notePlaceholder}
				placeholderTextColor={colors.textFaint}
				style={styles.input}
			/>
		</View>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.md },
	head: { flexDirection: "row", alignItems: "center", gap: space.md },
	flex: { flex: 1, gap: 2 },
	receipt: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		padding: space.md,
		borderRadius: radius.md,
		backgroundColor: colors.bg,
	},
	tick: {
		width: 26,
		height: 26,
		borderRadius: 13,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.text,
	},
	link: { color: colors.violet },
	undo: { minHeight: 44, justifyContent: "center", paddingLeft: space.sm },
	underline: { textDecorationLine: "underline" },
	rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.line },
	trip: { gap: space.sm },
	tripHead: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		minHeight: 44,
	},
	tripIcon: {
		width: 32,
		height: 32,
		borderRadius: 16,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: "rgba(110, 91, 255, 0.10)",
	},
	picker: {
		borderRadius: radius.md,
		backgroundColor: colors.bg,
		overflow: "hidden",
	},
	option: {
		minHeight: 52,
		justifyContent: "center",
		paddingHorizontal: space.md,
		paddingVertical: space.sm,
		borderBottomWidth: StyleSheet.hairlineWidth,
		borderBottomColor: colors.line,
	},
	pressed: { opacity: 0.6 },
	newRow: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.sm,
		padding: space.sm,
	},
	add: {
		width: 36,
		height: 36,
		borderRadius: 18,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.violet,
	},
	off: { opacity: 0.4 },
	note: { gap: space.xs },
	noteHead: {
		flexDirection: "row",
		justifyContent: "space-between",
		alignItems: "center",
	},
	savedRow: { flexDirection: "row", alignItems: "center", gap: 4 },
	input: {
		minHeight: 44,
		maxHeight: 140,
		paddingHorizontal: 14,
		paddingTop: 12,
		paddingBottom: 12,
		borderRadius: radius.md,
		fontSize: type.body.fontSize,
		lineHeight: 20,
		color: colors.text,
		backgroundColor: colors.bg,
	},
});
