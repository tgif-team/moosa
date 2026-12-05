import type { HabitSummary } from "@moosa/shared";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Group, GroupRow, Loading, Text, useOnDark } from "@/components/ui";
import { historyLine } from "@/lib/connections";
import {
	pickStatement,
	type StatementFile,
	useHistory,
	useImportStatement,
} from "@/lib/connections-data";
import { foundSummary, importErrorText } from "@/lib/onboarding/purchases";
import { colors, radius, space } from "@/lib/theme";
import { Sheet, SheetNote } from "./Sheet";

type Phase =
	| { kind: "idle" }
	| { kind: "reading" }
	| { kind: "found"; file: StatementFile; summary: HabitSummary }
	| { kind: "done"; imported: number };

function failure(e: unknown): string {
	const err = e as { statusCode?: number; detail?: { data?: unknown } };
	return importErrorText(err.statusCode ?? 0, err.detail?.data ?? null);
}

// Importing a bank statement (CSV), with onboarding's "Here's what we found"
// in the sheet: nothing is saved until the user says it looks right.
export function StatementSheet() {
	const history = useHistory();
	const importer = useImportStatement();
	const [phase, setPhase] = useState<Phase>({ kind: "idle" });
	const [message, setMessage] = useState<string | null>(null);
	const have = history.data ? historyLine(history.data) : null;

	async function choose() {
		setMessage(null);
		const picked = await pickStatement();
		if (!picked) return;
		if ("error" in picked) {
			setMessage(picked.error);
			return;
		}
		setPhase({ kind: "reading" });
		importer.mutate(
			{ file: picked, dryRun: true },
			{
				onSuccess: (res) =>
					setPhase({ kind: "found", file: picked, summary: res.summary }),
				onError: (e) => {
					setPhase({ kind: "idle" });
					setMessage(failure(e));
				},
			},
		);
	}

	function confirm() {
		if (phase.kind !== "found") return;
		importer.mutate(
			{ file: phase.file, dryRun: false },
			{
				onSuccess: (res) => setPhase({ kind: "done", imported: res.imported }),
				onError: (e) => setMessage(failure(e)),
			},
		);
	}

	const found = phase.kind === "found";
	return (
		<Sheet
			icon="doc.text"
			title="Bank statement"
			status={have ? "Has history" : "Optional"}
			on={have !== null}
			about={
				found
					? "Here's what we found. Nothing is saved until you say it looks right."
					: (have ??
						"Export a CSV file from your bank's app or website. Moosa keeps only your purchases: when, how much and where.")
			}
		>
			{phase.kind === "reading" ? (
				<Loading
					label="Reading your purchases. This takes a few seconds."
					delay={0}
				/>
			) : found ? (
				<>
					<Found summary={phase.summary} />
					<Group>
						<GroupRow
							icon="checkmark"
							title="Looks right"
							onPress={confirm}
							busy={importer.isPending}
						/>
						<GroupRow
							icon="xmark"
							title="That's not right"
							onPress={() => {
								setPhase({ kind: "idle" });
								setMessage("No problem. You could try a different export.");
							}}
						/>
					</Group>
				</>
			) : (
				<Group>
					<GroupRow
						icon="doc.badge.plus"
						title={have ? "Import another file" : "Choose a CSV file"}
						detail="The file itself isn't kept."
						onPress={choose}
					/>
				</Group>
			)}
			{phase.kind === "done" ? (
				<SheetNote
					text={
						phase.imported === 1
							? "Done. 1 purchase added."
							: `Done. ${phase.imported} purchases added.`
					}
				/>
			) : null}
			<SheetNote text={message} error />
		</Sheet>
	);
}

function Found({ summary }: { summary: HabitSummary }) {
	const found = foundSummary(summary);
	const dark = useOnDark();
	return (
		<View style={[styles.found, dark && styles.foundDark]}>
			<Text variant="stat">{found.headline}</Text>
			{found.period ? <Text variant="label">{found.period}</Text> : null}
			{found.topLine ? <Text variant="body">{found.topLine}</Text> : null}
			{found.usualMonthly ? (
				<Text variant="body">
					{`Your everyday spending is usually about ${found.usualMonthly} a month, rent and bills left out.`}
				</Text>
			) : null}
			{found.patterns.map((p) => (
				<Text key={p} variant="body">
					{p}
				</Text>
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	found: {
		backgroundColor: colors.surface,
		borderRadius: radius.md,
		padding: space.lg,
		gap: space.xs,
	},
	foundDark: { backgroundColor: colors.onDarkTrack },
});
