import type {
	BankConnection,
	BankListItem,
	HabitSummary,
	NoticedHabit,
	NoticedHabitAnswer,
} from "@moosa/shared";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import * as Linking from "expo-linking";
import { useNavigation } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { type ReactNode, useEffect, useReducer, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { BankLogo, BankRow } from "@/components/onboarding/BankRow";
import { Field } from "@/components/onboarding/Field";
import { HabitCard } from "@/components/onboarding/HabitCard";
import {
	StepScreen,
	type StepScreenProps,
} from "@/components/onboarding/StepScreen";
import {
	Button,
	Card,
	Empty,
	ErrorState,
	Loading,
	Text,
} from "@/components/ui";
import { onboardingApi } from "@/lib/onboarding/api";
import {
	type AuthReturn,
	accountLine,
	activeConnection,
	authOutcome,
	type BankOutcome,
	type BankProblem,
	bankProblem,
	filterBanks,
	linkedLine,
	problemText,
	resolveComplete,
} from "@/lib/onboarding/bank";
import {
	bankAiSetting,
	bankConsent,
	beforeRows,
} from "@/lib/onboarding/bank-consent";
import {
	finishOnce,
	markHandled,
	onReturn,
	takeReturn,
} from "@/lib/onboarding/bank-return";
import {
	foundSummary,
	importErrorText,
	pickedFileError,
} from "@/lib/onboarding/purchases";
import { flowStep, initialFlow } from "@/lib/onboarding/purchases-flow";
import { useOnboarding, useStep } from "@/lib/onboarding/store";
import { useSavePrivacySettings } from "@/lib/settings";
import { space } from "@/lib/theme";

const CSV_TYPES = [
	"text/csv",
	"text/comma-separated-values",
	"application/csv",
	"application/vnd.ms-excel",
	"text/plain",
	"public.comma-separated-values-text",
];

const HEAD_START_WHY =
	"Optional. With about four weeks of history, your first score is ready straight away.";

/** The calendar step's calm line, for a bank choice that didn't save. */
const CHOICE_FAILED =
	"Moosa couldn't connect just now. You could try again later.";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type BanksLoad =
	| { status: "idle" }
	| { status: "loading" }
	| { status: "error"; problem: BankProblem }
	| { status: "ready"; banks: BankListItem[] };

// "Your purchases" (#12, #46): connect a bank (primary) or upload a statement
// file, confirm what was found, then the habits Moosa noticed. All of it is
// one step; the phases and their transitions live in purchases-flow.ts.
export default function PurchasesStep() {
	const { answers, setAnswers } = useOnboarding();
	const step = useStep("purchases");
	const [state, dispatch] = useReducer(flowStep, undefined, () =>
		initialFlow({
			imported: answers.imported,
			connection: answers.bank,
			pending: answers.bankPending,
		}),
	);
	const [banks, setBanks] = useState<BanksLoad>({ status: "idle" });
	const [query, setQuery] = useState("");
	const [habitMessage, setHabitMessage] = useState<string | null>(null);
	const saveSettings = useSavePrivacySettings();
	// The bank button whose AI choice is being saved, and a failed save.
	const [choosing, setChoosing] = useState<boolean | null>(null);
	const [choiceError, setChoiceError] = useState<string | null>(null);
	// The bank login window is open: a return through the link waits for it.
	const inFlight = useRef(false);
	const live = useRef(true);
	useEffect(() => {
		live.current = true;
		return () => {
			live.current = false;
		};
	}, []);

	const { phase } = state;
	const available = state.bank === "available";

	// No swipe back while the bank login runs or its purchases are read:
	// leaving then would lose "Not my account" for a connection being made.
	const navigation = useNavigation();
	const locked =
		phase.kind === "reading" || (phase.kind === "before" && phase.busy);
	useEffect(() => {
		navigation.setOptions({ gestureEnabled: !locked });
	}, [navigation, locked]);

	// Can this user connect a bank? Any failure keeps the statement file only.
	// A connection made before the step was left (swipe back, reopen) is shown
	// again, so "Not my account" stays in reach until "Looks right".
	const confirmedAtOpen = useRef(state.imported !== null);
	useEffect(() => {
		let on = true;
		(async () => {
			const res = await onboardingApi.bankConnections();
			if (!on) return;
			dispatch({
				type: "availability",
				available: res.ok && res.data.available,
			});
			const active = res.ok ? activeConnection(res.data.connections) : null;
			if (!active || confirmedAtOpen.current) return;
			const summary = active.syncing
				? null
				: await onboardingApi.importSummary();
			if (!on) return;
			dispatch({
				type: "adopt",
				connection: active,
				summary: summary?.ok ? summary.data : null,
			});
		})();
		return () => {
			on = false;
		};
	}, []);

	// The bank list, loaded the first time it is shown (and on "Try again").
	const needBanks = phase.kind === "banks" && banks.status === "idle";
	useEffect(() => {
		if (!needBanks) return;
		// Not cancelled when needBanks flips to false: that is this load starting.
		setBanks({ status: "loading" });
		onboardingApi.banks("HU").then((res) => {
			if (!live.current) return;
			setBanks(
				res.ok
					? { status: "ready", banks: res.data.banks }
					: { status: "error", problem: bankProblem(res.status, res.body) },
			);
		});
	}, [needBanks]);

	// ---- File ----------------------------------------------------------------

	async function pick() {
		let result: DocumentPicker.DocumentPickerResult;
		try {
			result = await DocumentPicker.getDocumentAsync({
				type: CSV_TYPES,
				copyToCacheDirectory: true,
				multiple: false,
			});
		} catch {
			dispatch({
				type: "file_problem",
				message: "The file picker didn't open. You could try again.",
			});
			return;
		}
		const asset = result.canceled ? null : result.assets[0];
		if (!asset) return;
		const problem = pickedFileError(asset);
		if (problem) {
			dispatch({ type: "file_problem", message: problem });
			return;
		}
		dispatch({ type: "file_scanning" });
		let base64: string;
		try {
			base64 = await new File(asset.uri).base64();
		} catch {
			dispatch({
				type: "file_problem",
				message:
					"Moosa couldn't open that file. You could try exporting it again.",
			});
			return;
		}
		const file = { name: asset.name, base64 };
		const res = await onboardingApi.importFile(file.name, file.base64, true);
		if (!res.ok) {
			dispatch({
				type: "file_problem",
				message: importErrorText(res.status, res.body),
			});
			return;
		}
		dispatch({ type: "file_found", file, summary: res.data.summary });
	}

	// ---- Bank ----------------------------------------------------------------

	/**
	 * A bank button: saves whether the AI may read the purchases (#65) before
	 * the bank list, so no bank login happens against the user's choice.
	 */
	async function chooseBank(ai: boolean) {
		if (choosing !== null) return;
		setChoiceError(null);
		setChoosing(ai);
		try {
			await saveSettings.mutateAsync(bankAiSetting(ai));
		} catch {
			if (live.current) {
				setChoosing(null);
				setChoiceError(CHOICE_FAILED);
			}
			return;
		}
		if (!live.current) return;
		setChoosing(null);
		dispatch({ type: "open_banks", ai });
	}

	function finishLogin(code: string, loginState: string): Promise<BankOutcome> {
		return finishOnce(loginState, async () =>
			resolveComplete(await onboardingApi.completeBank(code, loginState), {
				connections: onboardingApi.bankConnections,
				summary: onboardingApi.importSummary,
				sleep,
				cancelled: () => !live.current,
				onSyncing: () => dispatch({ type: "reading_slow" }),
			}),
		);
	}

	async function handleReturn(r: AuthReturn, bank: string | null) {
		markHandled(r.state);
		if (r.kind === "problem") {
			dispatch({ type: "bank_problem", problem: r.problem, bank });
			return;
		}
		dispatch({ type: "reading", bank: bank ?? "" });
		const outcome = await finishLogin(r.code, r.state);
		if (!live.current) return;
		if (outcome.kind === "problem")
			dispatch({ type: "bank_problem", problem: outcome.problem, bank });
		else if (outcome.kind === "later") {
			dispatch({ type: "bank_later", connection: outcome.connection });
			setAnswers({ bank: outcome.connection });
		} else {
			dispatch({ type: "bank_found", ...outcome });
			if (outcome.connection) setAnswers({ bank: outcome.connection });
		}
	}

	// A login that came back through moosa://bank (app/bank.tsx), including
	// after the app was reopened by it.
	const handleRef = useRef(handleReturn);
	handleRef.current = handleReturn;
	useEffect(() => {
		const check = () => {
			if (inFlight.current) return;
			const r = takeReturn();
			if (r) void handleRef.current(r, null);
		};
		check();
		return onReturn(check);
	}, []);

	async function connect(bank: BankListItem) {
		dispatch({ type: "connect_start" });
		// moosa://bank in a build, exp://…/--/bank in Expo Go.
		const returnUrl = Linking.createURL("bank");
		const res = await onboardingApi.connectBank({
			bank: bank.name,
			country: bank.country,
			returnUrl,
		});
		if (!live.current) return;
		if (!res.ok) {
			dispatch({
				type: "bank_problem",
				problem: bankProblem(res.status, res.body),
				bank: bank.name,
			});
			return;
		}
		inFlight.current = true;
		let outcome: AuthReturn;
		try {
			const result = await WebBrowser.openAuthSessionAsync(
				res.data.url,
				returnUrl,
				// No shared cookies with the browser, and no "wants to use … to sign in" prompt on iOS.
				{ preferEphemeralSession: true },
			);
			outcome = authOutcome(result);
		} catch {
			outcome = { kind: "problem", problem: "failed", state: null };
		}
		inFlight.current = false;
		// On some phones the link reaches the app and the window only closes.
		const viaLink = takeReturn();
		if (viaLink && outcome.kind === "problem") outcome = viaLink;
		await handleReturn(outcome, bank.name);
	}

	async function removeConnection(connection: BankConnection) {
		dispatch({ type: "remove_start" });
		const res = await onboardingApi.removeBank(connection.id);
		if (!live.current) return;
		// 404: already gone, which is what was asked for.
		if (!res.ok && res.status !== 404) {
			dispatch({
				type: "remove_problem",
				message: "Moosa couldn't disconnect just now. You could try again.",
			});
			return;
		}
		dispatch({ type: "removed" });
		setAnswers({ bank: null, bankPending: false });
	}

	function continueLater() {
		if (phase.kind !== "later") return;
		dispatch({ type: "continue_later" });
		setAnswers({ bank: phase.connection, bankPending: true });
		void step.goNext();
	}

	// ---- Confirm, then the habits Moosa noticed -----------------------------

	async function confirm() {
		if (phase.kind !== "found") return;
		let summary: HabitSummary = phase.summary;
		if (phase.source.kind === "file") {
			dispatch({ type: "confirm_start" });
			const res = await onboardingApi.importFile(
				phase.source.file.name,
				phase.source.file.base64,
				false,
			);
			if (!res.ok) {
				dispatch({
					type: "confirm_problem",
					message: importErrorText(res.status, res.body),
				});
				return;
			}
			summary = res.data.summary;
		}
		const connection =
			phase.source.kind === "bank" ? phase.source.connection : state.connection;
		dispatch({ type: "confirmed", summary });
		setAnswers({
			imported: summary,
			importStage: summary.learning.stage,
			bank: connection,
			bankPending: false,
		});
		// Optional and quiet: no habits or an error just moves on.
		const res = await onboardingApi.noticedHabits();
		if (!live.current) return;
		const items = res.ok ? res.data.items : [];
		setAnswers({ habits: items });
		dispatch({ type: "habits_loaded", items });
		if (items.length === 0) await step.goNext();
	}

	async function answerHabit(item: NoticedHabit, answer: NoticedHabitAnswer) {
		if (item.answer === answer) return;
		setHabitMessage(null);
		// Shown at once; put back only if the save fails.
		dispatch({ type: "habit_answered", item: { ...item, answer } });
		const res = await onboardingApi.answerHabit(item.id, answer);
		if (!live.current) return;
		if (!res.ok) {
			dispatch({ type: "habit_answered", item });
			setHabitMessage("That didn't save. You could tap it again.");
		}
	}

	// Keep the answers in the store, so the last screen can show them.
	const habitItems = phase.kind === "habits" ? phase.items : null;
	useEffect(() => {
		if (habitItems) setAnswers({ habits: habitItems });
	}, [habitItems, setAnswers]);

	// ---- Screens -------------------------------------------------------------

	const skip = () => step.goNext();
	const notice = (text: string | null) =>
		text ? (
			<Text
				variant="body"
				tone="muted"
				accessibilityLiveRegion="polite"
				style={styles.center}
			>
				{text}
			</Text>
		) : null;
	const frame = (
		props: Omit<StepScreenProps, "progress" | "error" | "notice">,
		children: ReactNode,
	) => (
		<StepScreen
			progress={step.progress}
			error={step.error}
			notice={notice(state.message)}
			{...props}
		>
			{children}
		</StepScreen>
	);

	switch (phase.kind) {
		case "main":
			return frame(
				{
					title: "Give Moosa a head start",
					why: HEAD_START_WHY,
					onBack: state.imported
						? () => dispatch({ type: "back" })
						: step.goBack,
					onSkip: skip,
					secondary:
						state.bank === "checking"
							? undefined
							: {
									label: "Upload a statement file instead",
									onPress: () => dispatch({ type: "open_file" }),
								},
				},
				state.bank === "checking" ? (
					<Loading delay={400} />
				) : (
					<Card style={styles.gap}>
						<Text variant="amount">{bankConsent.connectCardTitle}</Text>
						<Text variant="body" tone="muted">
							{bankConsent.connectCardBody}
						</Text>
						<View style={styles.choice}>
							<Button
								label={bankConsent.connectButton}
								onPress={() => chooseBank(true)}
								loading={choosing === true}
								disabled={choosing === false}
							/>
							<Button
								variant="ghost"
								label={bankConsent.connectPlainButton}
								onPress={() => chooseBank(false)}
								loading={choosing === false}
								disabled={choosing === true}
							/>
						</View>
						{choiceError ? (
							<Text
								variant="body"
								tone="danger"
								accessibilityLiveRegion="polite"
							>
								{choiceError}
							</Text>
						) : null}
					</Card>
				),
			);

		case "file":
		case "scanning":
			return frame(
				{
					title: available
						? "Upload a statement file"
						: "Give Moosa a head start",
					why: available
						? "Most banks let you save your purchases as a file. It takes about a minute."
						: HEAD_START_WHY,
					onBack:
						phase.kind === "scanning"
							? undefined
							: available
								? () => dispatch({ type: "back" })
								: step.goBack,
					onSkip: phase.kind === "scanning" ? undefined : skip,
					primary: {
						label: "Choose the file",
						onPress: pick,
						loading: phase.kind === "scanning",
					},
					secondary:
						available && phase.kind === "file"
							? {
									label: "Connect your bank instead",
									onPress: () => dispatch({ type: "choose_bank" }),
								}
							: undefined,
				},
				phase.kind === "scanning" ? (
					<Loading label="Reading your purchases. This takes a few seconds." />
				) : (
					<FileHowTo />
				),
			);

		case "banks":
			return frame(
				{
					title: "Pick your bank",
					why: "Search or scroll to find yours.",
					onBack: () => dispatch({ type: "back" }),
					onSkip: skip,
					secondary: {
						label: "Upload a statement file instead",
						onPress: () => dispatch({ type: "open_file" }),
					},
				},
				<BankList
					load={banks}
					query={query}
					onQuery={setQuery}
					onRetry={() => setBanks({ status: "idle" })}
					onPick={(bank) => dispatch({ type: "pick_bank", bank })}
					onFile={() => dispatch({ type: "open_file" })}
				/>,
			);

		case "before":
			return frame(
				{
					title: bankConsent.beforeTitle,
					why: bankConsent.beforeWhy,
					onBack: phase.busy ? undefined : () => dispatch({ type: "back" }),
					onSkip: phase.busy ? undefined : skip,
					primary: {
						label: bankConsent.continueLabel(phase.bank.name),
						onPress: () => connect(phase.bank),
						loading: phase.busy,
					},
					secondary: phase.busy
						? undefined
						: {
								label: "Pick a different bank",
								onPress: () => dispatch({ type: "back" }),
							},
				},
				<BeforeYouGo bank={phase.bank} ai={state.ai} />,
			);

		case "reading":
			return frame(
				{
					title: phase.bank
						? `Connecting ${phase.bank}`
						: "Connecting your bank",
				},
				<Loading
					label={
						phase.slow
							? "Still bringing them in. Your bank is sending a lot, so this can take a minute."
							: bankConsent.connecting
					}
				/>,
			);

		case "found": {
			const source = phase.source;
			const fromBank = source.kind === "bank";
			const empty = phase.summary.purchases === 0;
			return frame(
				{
					title: "Here's what we found",
					why: fromBank
						? "Only patterns are shown here. If this isn't your account, Moosa disconnects it and deletes what it brought in."
						: "Only patterns are shown here. Nothing is saved until you say it looks right.",
					onBack:
						fromBank || phase.busy
							? undefined
							: () => dispatch({ type: "back" }),
					onSkip: fromBank || phase.busy ? undefined : skip,
					primary: {
						label: empty ? "Continue" : "Looks right",
						onPress: confirm,
						loading: phase.busy !== null || step.saving,
					},
					secondary:
						phase.busy !== null
							? undefined
							: source.kind === "file"
								? {
										label: "That's not right",
										onPress: () => dispatch({ type: "not_right" }),
									}
								: source.connection
									? {
											label: "Not my account",
											onPress: () =>
												source.connection &&
												removeConnection(source.connection),
										}
									: undefined,
				},
				<>
					{source.kind === "bank" && source.connection ? (
						<AccountCard connection={source.connection} />
					) : null}
					{empty ? (
						<Card style={styles.gap}>
							<Text variant="body">
								This account has no purchases from the last 3 months yet. New
								ones will come in as you spend.
							</Text>
						</Card>
					) : (
						<Found summary={phase.summary} />
					)}
					{source.kind === "bank" && linkedLine(source.linked) ? (
						<Text variant="label">{linkedLine(source.linked)}</Text>
					) : null}
				</>,
			);
		}

		case "later":
			return frame(
				{
					title: "Your bank is connected",
					why: "Your purchases will come in shortly. You could carry on meanwhile.",
					primary: {
						label: "Continue",
						onPress: continueLater,
						loading: phase.busy || step.saving,
					},
					secondary: phase.busy
						? undefined
						: {
								label: "Not my account",
								onPress: () => removeConnection(phase.connection),
							},
				},
				<AccountCard connection={phase.connection} />,
			);

		case "noticing":
			return frame(
				{ title: "Your history is in" },
				<Loading label="Moosa is looking for a few habits in your purchases." />,
			);

		case "habits":
			return (
				<StepScreen
					title="Here's what Moosa noticed"
					why="From your purchases. Tell Moosa what fits, or just carry on."
					progress={step.progress}
					onBack={() => dispatch({ type: "back" })}
					primary={{
						label: "Continue",
						onPress: () => step.goNext(),
						loading: step.saving,
					}}
					error={step.error}
					notice={notice(habitMessage)}
				>
					{phase.items.map((h) => (
						<HabitCard
							key={h.id}
							habit={h}
							onAnswer={(a) => answerHabit(h, a)}
						/>
					))}
				</StepScreen>
			);

		case "imported":
			return frame(
				{
					title: "Your history is in",
					why: "Moosa will use it to learn your usual rhythm.",
					onBack: step.goBack,
					onSkip: skip,
					primary: {
						label: "Continue",
						onPress: () => step.goNext(),
						loading: step.saving,
					},
					secondary:
						available && !state.connection
							? {
									label: "Connect your bank too",
									onPress: () => dispatch({ type: "choose_bank" }),
								}
							: { label: "Import another file", onPress: pick },
				},
				<>
					{state.connection ? (
						<AccountCard connection={state.connection} />
					) : null}
					{state.imported ? <Found summary={state.imported} /> : null}
				</>,
			);
	}
}

function FileHowTo() {
	return (
		<>
			<Card style={styles.gap}>
				<Text variant="amount">How to get the file</Text>
				<Text variant="body">1. Open your bank's app or website.</Text>
				<Text variant="body">
					2. Find your statements, or the option to export them.
				</Text>
				<Text variant="body">
					3. Pick the last 3 months, and CSV as the format.
				</Text>
				<Text variant="body">4. Save the file, then choose it here.</Text>
			</Card>
			<Card variant="alt" style={styles.gap}>
				<Text variant="body" tone="muted">
					Moosa keeps only your purchases: when, how much and where. Income and
					transfers are left out, and the file itself isn't kept. An AI
					(Mistral) reads your purchases to find your habits. You can turn this
					off in Settings.
				</Text>
			</Card>
		</>
	);
}

function BankList({
	load,
	query,
	onQuery,
	onRetry,
	onPick,
	onFile,
}: {
	load: BanksLoad;
	query: string;
	onQuery: (q: string) => void;
	onRetry: () => void;
	onPick: (bank: BankListItem) => void;
	onFile: () => void;
}) {
	if (load.status === "idle" || load.status === "loading")
		return <Loading label="Finding banks…" delay={300} />;
	if (load.status === "error")
		return <ErrorState message={problemText(load.problem)} onRetry={onRetry} />;
	if (load.banks.length === 0)
		return (
			<Empty
				title="No banks are available right now. You could upload a statement file instead."
				action={{ label: "Upload a statement file", onPress: onFile }}
			/>
		);
	const shown = filterBanks(load.banks, query);
	return (
		<>
			<Field
				label="Find your bank"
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
				<View style={styles.list}>
					{shown.map((bank) => (
						<BankRow
							key={`${bank.country}:${bank.name}`}
							bank={bank}
							onPress={() => onPick(bank)}
						/>
					))}
				</View>
			)}
		</>
	);
}

function BeforeYouGo({ bank, ai }: { bank: BankListItem; ai: boolean | null }) {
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
			<Text variant="label">{bankConsent.footnote}</Text>
		</>
	);
}

function AccountCard({ connection }: { connection: BankConnection }) {
	return (
		<Card style={[styles.row, styles.gapMd]}>
			<BankLogo bank={{ name: connection.bank, logo: null }} />
			<Text variant="amount" style={styles.flex}>
				{accountLine(connection)}
			</Text>
		</Card>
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
	gapXs: { gap: space.xs },
	gapMd: { gap: space.md },
	gapLg: { gap: space.lg },
	row: { flexDirection: "row", alignItems: "center" },
	flex: { flex: 1 },
	list: { gap: space.rowGap },
	center: { textAlign: "center" },
	choice: { gap: space.xs, marginTop: space.sm },
});
