import type { HabitSummary } from "@moosa/shared";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { Card, Loading, Tag, Text } from "@/components/ui";
import { onboardingApi } from "@/lib/onboarding/api";
import {
	foundSummary,
	importErrorText,
	pickedFileError,
} from "@/lib/onboarding/purchases";
import { useOnboarding, useStep } from "@/lib/onboarding/store";
import { space } from "@/lib/theme";

type Picked = { name: string; base64: string };

type Phase =
	| { kind: "intro" }
	| { kind: "scanning" }
	| { kind: "found"; file: Picked; summary: HabitSummary }
	| { kind: "importing"; file: Picked; summary: HabitSummary }
	| { kind: "imported"; summary: HabitSummary };

const CSV_TYPES = [
	"text/csv",
	"text/comma-separated-values",
	"application/csv",
	"application/vnd.ms-excel",
	"text/plain",
	"public.comma-separated-values-text",
];

export default function PurchasesStep() {
	const { answers, setAnswers } = useOnboarding();
	const step = useStep("purchases");
	const [phase, setPhase] = useState<Phase>(
		answers.imported
			? { kind: "imported", summary: answers.imported }
			: { kind: "intro" },
	);
	const [message, setMessage] = useState<string | null>(null);

	async function pick() {
		setMessage(null);
		let result: DocumentPicker.DocumentPickerResult;
		try {
			result = await DocumentPicker.getDocumentAsync({
				type: CSV_TYPES,
				copyToCacheDirectory: true,
				multiple: false,
			});
		} catch {
			setMessage("The file picker didn't open. You could try again.");
			return;
		}
		const asset = result.canceled ? null : result.assets[0];
		if (!asset) return;
		const problem = pickedFileError(asset);
		if (problem) {
			setMessage(problem);
			return;
		}
		setPhase({ kind: "scanning" });
		let base64: string;
		try {
			base64 = await new File(asset.uri).base64();
		} catch {
			setPhase({ kind: "intro" });
			setMessage(
				"Moosa couldn't open that file. You could try exporting it again.",
			);
			return;
		}
		const file = { name: asset.name, base64 };
		const res = await onboardingApi.importFile(file.name, file.base64, true);
		if (!res.ok) {
			setPhase({ kind: "intro" });
			setMessage(importErrorText(res.status, res.body));
			return;
		}
		setPhase({ kind: "found", file, summary: res.data.summary });
	}

	async function confirm() {
		if (phase.kind !== "found") return;
		setPhase({ ...phase, kind: "importing" });
		const res = await onboardingApi.importFile(
			phase.file.name,
			phase.file.base64,
			false,
		);
		if (!res.ok) {
			setPhase({ ...phase, kind: "found" });
			setMessage(importErrorText(res.status, res.body));
			return;
		}
		const summary = res.data.summary;
		setAnswers({ imported: summary, importStage: summary.learning.stage });
		setPhase({ kind: "imported", summary });
		await step.goNext();
	}

	function notRight() {
		setPhase({ kind: "intro" });
		setMessage(
			"No problem. You could try a different export, or skip this for now.",
		);
	}

	const common = {
		title: "Give Moosa a head start",
		progress: step.progress,
		onBack: step.goBack,
		onSkip: () => step.goNext(),
	};

	if (phase.kind === "found" || phase.kind === "importing") {
		return (
			<StepScreen
				{...common}
				title="Here's what we found"
				why="Only patterns are shown here. Nothing is saved until you say it looks right."
				primary={{
					label: "Looks right",
					onPress: confirm,
					loading: phase.kind === "importing" || step.saving,
				}}
				secondary={{ label: "That's not right", onPress: notRight }}
				error={message ?? step.error}
			>
				<Found summary={phase.summary} />
			</StepScreen>
		);
	}

	if (phase.kind === "imported") {
		return (
			<StepScreen
				{...common}
				title="Your history is in"
				why="Moosa will use it to learn your usual rhythm."
				primary={{
					label: "Continue",
					onPress: () => step.goNext(),
					loading: step.saving,
				}}
				secondary={{ label: "Import another file", onPress: pick }}
				error={message ?? step.error}
			>
				<Found summary={phase.summary} />
			</StepScreen>
		);
	}

	return (
		<StepScreen
			{...common}
			why="Optional. With about four weeks of history, your first score is ready straight away."
			primary={{
				label: "Choose a CSV file",
				onPress: pick,
				loading: phase.kind === "scanning",
			}}
			error={message ?? step.error}
		>
			{phase.kind === "scanning" ? (
				<Loading label="Reading your purchases. This takes a few seconds." />
			) : (
				<>
					<Card style={styles.gap}>
						<Text variant="amount">Import your spending history</Text>
						<Text variant="body" tone="muted">
							Export a CSV file from your bank's app or website, then choose it
							here. Moosa keeps only your purchases: when, how much and where.
							Income and transfers are left out, and the file itself isn't kept.
						</Text>
					</Card>
					{/* TODO(#39): live purchases (payments arriving by themselves) is not
					    built or tested. Keep this a "Coming soon" row with no claim about
					    how it will work until the Shortcut route is tested. */}
					<Card variant="alt" style={styles.gap}>
						<View style={styles.row}>
							<Text variant="amount" style={styles.flex}>
								Live purchases
							</Text>
							<Tag label="Coming soon" variant="soft" />
						</View>
						<Text variant="body" tone="muted">
							New purchases showing up by themselves, without exporting files.
						</Text>
					</Card>
				</>
			)}
		</StepScreen>
	);
}

function Found({ summary }: { summary: HabitSummary }) {
	const found = foundSummary(summary);
	return (
		<>
			<Card style={styles.gap}>
				<Text variant="stat">{found.headline}</Text>
				{found.period ? <Text variant="label">{found.period}</Text> : null}
				{found.topLine ? <Text variant="body">{found.topLine}</Text> : null}
				{found.usualMonthly ? (
					<Text variant="body">
						{`Your everyday spending is usually about ${found.usualMonthly} a month, rent and bills left out.`}
					</Text>
				) : null}
			</Card>
			{found.patterns.map((p) => (
				<Card key={p} variant="alt">
					<Text variant="body">{p}</Text>
				</Card>
			))}
		</>
	);
}

const styles = StyleSheet.create({
	gap: { gap: space.sm },
	row: { flexDirection: "row", alignItems: "center", gap: space.sm },
	flex: { flex: 1 },
});
