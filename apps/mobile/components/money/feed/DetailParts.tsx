import { CATEGORY_LABELS, type FeedDetail, type FeedItem } from "@moosa/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
	BackButton,
	BigNumber,
	Button,
	Card,
	CategoryIcon,
	Hero,
	MerchantMark,
	Screen,
	Section,
	Text,
} from "@/components/ui";
import { formatSigned } from "@/lib/balance";
import { localDate, splitMoney } from "@/lib/display";
import { useFeedDetail, useRecategorise, useSeenItem } from "@/lib/feed";
import { settled } from "@/lib/haptics";
import { useMoosaContext } from "@/lib/moosa-context";
import { dayTitle } from "@/lib/period-dates";
import { colors, HERO_HEIGHT, radius, space } from "@/lib/theme";
import { HistoryCard } from "../sort/HistoryCard";
import { FeedRow } from "./FeedRow";

/** The categories a purchase can be put in, in the order people think of them. */
const PICKABLE = [
	"groceries",
	"restaurant",
	"fast_food",
	"delivery",
	"coffee",
	"canteen",
	"bars",
	"transport",
	"shopping",
	"entertainment",
	"fitness",
	"health",
	"subscription",
	"rent",
	"utilities",
	"phone",
	"saved",
	"transfer",
	"other",
];

/** "84 236 Ft after this": the balance right after it (#270). */
export function BalanceAfter({ detail }: { detail: FeedDetail | undefined }) {
	const after = detail?.item.balanceAfter;
	if (!after) return null;
	return (
		<Text variant="label" tone="onDarkMuted">
			{`Balance after: ${formatSigned(after)}`}
		</Text>
	);
}

// Sort a purchase (#267, D9): pick a category, then say whether it is just
// this one or every purchase at this shop, past and future.
export function CategoryEditor({ detail }: { detail: FeedDetail }) {
	const item = detail.item;
	const [open, setOpen] = useState(false);
	const [pick, setPick] = useState<string | null>(null);
	const save = useRecategorise(item.id);
	const done = (scope: "one" | "shop") => {
		if (!pick) return;
		save.mutate(
			{ category: pick, scope },
			{
				onSuccess: () => {
					settled();
					setOpen(false);
					setPick(null);
				},
			},
		);
	};
	return (
		<View style={styles.editor}>
			<Pressable
				onPress={() => setOpen((x) => !x)}
				disabled={!detail.canRecategorise}
				accessibilityRole="button"
				accessibilityLabel={`Category, ${item.detail ?? "not sorted"}. Change it`}
				style={styles.current}
			>
				<CategoryIcon category={item.category} kind={item.kind} size={34} />
				<View style={styles.flex}>
					<Text variant="label">Category</Text>
					<Text variant="body">{item.detail ?? "Not sorted yet"}</Text>
				</View>
				{detail.canRecategorise ? (
					<Text variant="label" tone="default">
						{open ? "Close" : "Change"}
					</Text>
				) : null}
			</Pressable>
			{open ? (
				<>
					<View style={styles.chips}>
						{PICKABLE.filter((c) => c !== item.category).map((c) => (
							<Pressable
								key={c}
								onPress={() => setPick(c)}
								accessibilityRole="button"
								accessibilityState={{ selected: pick === c }}
								style={[styles.chip, pick === c && styles.chipOn]}
							>
								<Text
									variant="tag"
									style={pick === c ? styles.chipTextOn : undefined}
								>
									{CATEGORY_LABELS[c] ?? c}
								</Text>
							</Pressable>
						))}
					</View>
					{pick ? (
						<View style={styles.scope}>
							<Button
								label={`Always for ${item.title}`}
								onPress={() => done("shop")}
								loading={save.isPending}
							/>
							<Button
								label="Just this one"
								variant="secondary"
								onPress={() => done("one")}
							/>
						</View>
					) : null}
					{save.isError ? (
						<Text variant="label" tone="danger">
							That didn't save. Try again?
						</Text>
					) : null}
				</>
			) : null}
		</View>
	);
}

// The day around it (#267, D9): what else went out or came in that day.
export function ThatDay({ detail }: { detail: FeedDetail }) {
	const router = useRouter();
	if (detail.sameDay.length === 0 && !detail.dayLine) return null;
	return (
		<Section title="That day">
			{detail.dayLine ? (
				<Text variant="body" tone="muted">
					{detail.dayLine}
				</Text>
			) : null}
			<View>
				{detail.sameDay.map((item, i) => (
					<FeedRow
						key={item.id}
						item={item}
						first={i === 0}
						last={i === detail.sameDay.length - 1}
						inset={false}
						onOpen={(x) => router.push(`/transaction/${x.id}`)}
						onHold={() => {}}
						onRelease={() => {}}
					/>
				))}
			</View>
		</Section>
	);
}

/**
 * A detail screen's title with who is on the other side (#308): the shop's
 * logo or initials beside the name, like a bank app's transaction sheet.
 */
export function HeroTitle({
	item,
	children,
}: {
	item: FeedItem | undefined;
	children: string;
}) {
	return (
		<View style={styles.heroTitle}>
			{/* Its place is kept while loading, so the name never jumps. */}
			{item ? (
				<MerchantMark
					logo={item.logo}
					initials={item.initials}
					category={item.category}
					kind={item.kind}
					person={item.person}
					size={48}
					onDark
				/>
			) : (
				<View style={styles.markWait} />
			)}
			<Text
				variant="title"
				tone="onDark"
				accessibilityRole="header"
				numberOfLines={2}
				style={styles.titleText}
			>
				{children}
			</Text>
		</View>
	);
}

/**
 * Money in has no purchase behind it: its own simpler screen, with who sent
 * it, the balance after, and the day around it.
 */
export function MoneyInDetail({ id }: { id: string }) {
	const detail = useFeedDetail(id).data;
	const seen = useSeenItem(id);
	const item = detail?.item ?? seen;
	const amount = item ? splitMoney(item.money) : null;
	useMoosaContext(
		item
			? {
					screen: "purchase",
					label: `${item.title}, +${amount?.value} ${amount?.unit}`,
				}
			: null,
	);
	return (
		<Screen
			tabBar={false}
			hero={
				<Hero height={HERO_HEIGHT * 0.6}>
					<BackButton onDark />
					<HeroTitle item={item}>{item?.title ?? "Money in"}</HeroTitle>
					{amount ? (
						<BigNumber value={`+${amount.value}`} unit={amount.unit} onDark />
					) : (
						<BigNumber value="" onDark loading />
					)}
					{item ? (
						<Text variant="body" tone="onDarkMuted">
							{`${dayTitle(item.date, localDate(new Date()))}${item.time ? `, ${item.time}` : ""}`}
						</Text>
					) : null}
					<BalanceAfter detail={detail} />
				</Hero>
			}
		>
			{detail ? (
				<>
					<Card>
						<CategoryEditor detail={detail} />
					</Card>
					<HistoryCard counterparty={item?.key ?? null} current={id} />
				</>
			) : null}
		</Screen>
	);
}

const styles = StyleSheet.create({
	heroTitle: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		marginTop: space.xxl,
		marginBottom: space.sm,
	},
	titleText: { flex: 1 },
	markWait: {
		width: 48,
		height: 48,
		borderRadius: 24,
		backgroundColor: "rgba(255,255,255,0.12)",
	},
	editor: { gap: space.md },
	current: { flexDirection: "row", alignItems: "center", gap: space.md },
	flex: { flex: 1, gap: 2 },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	chip: {
		paddingHorizontal: 12,
		height: 32,
		justifyContent: "center",
		borderRadius: radius.pill,
		backgroundColor: colors.surfaceAlt,
	},
	chipOn: { backgroundColor: colors.text },
	chipTextOn: { color: colors.surface },
	scope: { gap: space.sm },
});
