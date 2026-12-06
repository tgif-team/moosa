import type { BankListItem } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { BankLogo, BankRow } from "@/components/onboarding/BankRow";
import { Field } from "@/components/onboarding/Field";
import {
	Card,
	Empty,
	ErrorState,
	Loading,
	OnDark,
	Text,
} from "@/components/ui";
import {
	type BankProblem,
	filterBanks,
	problemText,
} from "@/lib/onboarding/bank";
import { bankConsent, beforeRows } from "@/lib/onboarding/bank-consent";
import { space } from "@/lib/theme";

// "Pick your bank" and "Before you go" (#46), shared by onboarding's
// head-start step and Settings → Connections → Bank (#142).

export type BanksLoad =
	| { status: "idle" }
	| { status: "loading" }
	| { status: "error"; problem: BankProblem }
	| { status: "ready"; banks: BankListItem[] };

export function BankList({
	load,
	query,
	onQuery,
	onRetry,
	onPick,
	onFile,
	quiet,
}: {
	load: BanksLoad;
	query: string;
	onQuery: (q: string) => void;
	onRetry: () => void;
	onPick: (bank: BankListItem) => void;
	/** Offers the statement file when no bank is available. */
	onFile?: () => void;
	/** Onboarding: a text-free spinner and a search field without its label. */
	quiet?: boolean;
}) {
	if (load.status === "idle" || load.status === "loading")
		return <Loading label="Finding banks…" delay={300} quiet={quiet} />;
	if (load.status === "error")
		return <ErrorState message={problemText(load.problem)} onRetry={onRetry} />;
	if (load.banks.length === 0)
		return (
			<Empty
				title="No banks are available right now. You could upload a statement file instead."
				action={
					onFile
						? { label: "Upload a statement file", onPress: onFile }
						: undefined
				}
			/>
		);
	const shown = filterBanks(load.banks, query);
	return (
		<>
			<Field
				label="Find your bank"
				hideLabel={quiet}
				placeholder="Bank name"
				value={query}
				onChangeText={onQuery}
				autoCorrect={false}
				autoCapitalize="none"
				returnKeyType="search"
				clearButtonMode="while-editing"
			/>
			{shown.length === 0 ? (
				<Empty
					title={`No bank matches “${query.trim()}”. You could check the spelling.`}
				/>
			) : (
				// The rows are white cards: ink on them, even on dark glass.
				<OnDark.Provider value={false}>
					<View style={styles.list}>
						{shown.map((bank) => (
							<BankRow
								key={`${bank.country}:${bank.name}`}
								bank={bank}
								onPress={() => onPick(bank)}
							/>
						))}
					</View>
				</OnDark.Provider>
			)}
		</>
	);
}

export function BeforeYouGo({
	bank,
	ai,
}: {
	bank: BankListItem;
	ai: boolean | null;
}) {
	return (
		<>
			<Card style={[styles.row, styles.gapMd]}>
				<BankLogo bank={bank} />
				<Text variant="amount" style={styles.flex}>
					{bank.name}
				</Text>
			</Card>
			<Card style={styles.gapLg}>
				{beforeRows(ai).map((row) => (
					<View key={row.title} style={styles.gapXs}>
						<Text variant="amount">{row.title}</Text>
						<Text variant="body" tone="muted">
							{row.body}
						</Text>
					</View>
				))}
			</Card>
			{bank.sandbox ? (
				<Card variant="alt">
					<Text variant="body">{bankConsent.testBankNote}</Text>
				</Card>
			) : null}
			{/* A test bank has no login and no Enable Banking behind it. */}
			{bank.sandbox ? null : (
				<Text variant="label">{bankConsent.footnote}</Text>
			)}
		</>
	);
}

/**
 * Onboarding's "What Moosa reads" pop-up (bank-info): the same wording as
 * Before you go, as text on the glass with no cards. Settings keeps
 * BeforeYouGo above.
 */
export function BeforeYouGoDetails({
	ai,
	sandbox,
}: {
	ai: boolean | null;
	sandbox: boolean;
}) {
	return (
		<>
			<Text variant="body">{bankConsent.beforeWhy}</Text>
			{beforeRows(ai).map((row) => (
				<View key={row.title} style={styles.gapXs}>
					<Text variant="amount" accessibilityRole="header">
						{row.title}
					</Text>
					<Text variant="body" tone="muted">
						{row.body}
					</Text>
				</View>
			))}
			{sandbox ? <Text variant="body">{bankConsent.testBankNote}</Text> : null}
			<Text variant="label">{bankConsent.footnote}</Text>
		</>
	);
}

const styles = StyleSheet.create({
	gapXs: { gap: space.xs },
	gapMd: { gap: space.md },
	gapLg: { gap: space.lg },
	row: { flexDirection: "row", alignItems: "center" },
	flex: { flex: 1 },
	list: { gap: space.rowGap },
});
