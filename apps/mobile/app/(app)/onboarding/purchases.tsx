import type {
	BankConnection,
	BankListItem,
	HabitSummary,
	NoticedHabit,
	NoticedHabitAnswer,
} from "@moosa/shared";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useNavigation, useRouter } from "expo-router";
import { type ReactNode, useEffect, useReducer, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { BankList, type BanksLoad } from "@/components/onboarding/BankPicker";
import { BankLogo } from "@/components/onboarding/BankRow";
import { HabitCard } from "@/components/onboarding/HabitCard";
import { LoadingStep } from "@/components/onboarding/LoadingStep";
import {
	StepScreen,
	type StepScreenProps,
} from "@/components/onboarding/StepScreen";
import { Card, Icon, OnDark, Text } from "@/components/ui";
import { onboardingApi } from "@/lib/onboarding/api";
import {
	type AuthReturn,
	accountEnding,
	activeConnection,
	type BankOutcome,
	bankProblem,
	linkedLine,
} from "@/lib/onboarding/bank";
import { bankAiSetting, bankConsent } from "@/lib/onboarding/bank-consent";
import {
	type BankLoginHooks,
	bankLoginOpen,
	finishBankLogin,
	loginToBank,
} from "@/lib/onboarding/bank-login";
import { onReturn, takeReturn } from "@/lib/onboarding/bank-return";
import {
	foundSummary,
	importErrorText,
	pickedFileError,
} from "@/lib/onboarding/purchases";
import { flowStep, initialFlow } from "@/lib/onboarding/purchases-flow";
import { useOnboarding, useStep } from "@/lib/onboarding/store";
import { useSavePrivacySettings } from "@/lib/settings";
import { colors, space } from "@/lib/theme";

const CSV_TYPES = [
	"text/csv",
	"text/comma-separated-values",
	"application/csv",
	"application/vnd.ms-excel",
	"text/plain",
	"public.comma-separated-values-text",
];

/** The calendar step's calm line, for a bank choice that didn't save. */
const CHOICE_FAILED =
	"Moosa couldn't connect just now. You could try again later.";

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
	const router = useRouter();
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

	/** The calls around one login, shared with Settings (bank-login.ts). */
	function loginHooks(bank: string | null): BankLoginHooks {
		return {
			cancelled: () => !live.current,
			onReading: () => dispatch({ type: "reading", bank: bank ?? "" }),
			onSlow: () => dispatch({ type: "reading_slow" }),
		};
	}

	function show(outcome: BankOutcome | null, bank: string | null) {
		if (!outcome || !live.current) return;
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

	async function handleReturn(r: AuthReturn) {
		show(await finishBankLogin(r, loginHooks(null)), null);
	}

	// A login that came back through moosa://bank (app/bank.tsx), including
	// after the app was reopened by it.
	const handleRef = useRef(handleReturn);
	handleRef.current = handleReturn;
	useEffect(() => {
		const check = () => {
			if (bankLoginOpen()) return;
			const r = takeReturn();
			if (r) void handleRef.current(r);
		};
		check();
		return onReturn(check);
	}, []);

	async function connect(bank: BankListItem) {
		dispatch({ type: "connect_start" });
		show(await loginToBank(bank, loginHooks(bank.name)), bank.name);
	}

	/** "What Moosa reads": the Before you go wording, in a pop-up over this step. */
	function openBankInfo(bank: BankListItem) {
		router.push({
			pathname: "/onboarding/bank-info",
			params: { ai: String(state.ai), sandbox: String(Boolean(bank.sandbox)) },
		});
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
		props: Omit<StepScreenProps, "progress" | "notice">,
		children: ReactNode,
	) => (
		<StepScreen
			scene={3}
			progress={step.progress}
			error={step.error}
			notice={notice(state.message)}
			{...props}
		>
			{children}
		</StepScreen>
	);

	switch (phase.kind) {
		case "main": {
			const checking = state.bank === "checking";
			if (checking) {
				return (
					<LoadingStep
						scene={3}
						label={bankConsent.connecting}
						delay={400}
						onBack={
							state.imported ? () => dispatch({ type: "back" }) : step.goBack
						}
						onSkip={skip}
					/>
				);
			}
			return frame(
				{
					title: "Connect your bank",
					why: "Read-only. Moosa can't move money.",
					centered: true,
					icon: "building.columns",
					onBack: state.imported
						? () => dispatch({ type: "back" })
						: step.goBack,
					onSkip: skip,
					error: [step.error, choiceError].filter(Boolean).join(" ") || null,
					primary: {
						label: bankConsent.onboardingConnectButton,
						onPress: () => chooseBank(true),
						loading: choosing === true,
						disabled: choosing === false,
					},
					secondary: {
						label: bankConsent.connectPlainButton,
						onPress: () => chooseBank(false),
						loading: choosing === false,
						disabled: choosing === true,
					},
				},
				null,
			);
		}

		case "scanning":
			return (
				<LoadingStep
					scene={3}
					label="Reading your purchases. This takes a few seconds."
				/>
			);

		case "file":
			return frame(
				{
					title: available
						? "Upload a statement file"
						: "Your first score could be ready today",
					why: "Most banks let you save your purchases as a file. It takes about a minute.",
					onBack: available ? () => dispatch({ type: "back" }) : step.goBack,
					onSkip: skip,
					primary: {
						label: "Choose the file",
						onPress: pick,
					},
					secondary: available
						? {
								label: "Connect your bank instead",
								onPress: () => dispatch({ type: "choose_bank" }),
							}
						: undefined,
				},
				<FileHowTo />,
			);

		case "banks":
			return frame(
				{
					title: "Pick your bank",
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
					quiet
				/>,
			);

		case "before":
			return frame(
				{
					title: bankConsent.beforeTitle,
					centered: true,
					visual: <BankVisual bank={phase.bank} />,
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
				// Gone while the login runs, with Back, Skip and the second button.
				phase.busy ? null : (
					<InfoLink
						label={bankConsent.detailsLink}
						onPress={() => openBankInfo(phase.bank)}
					/>
				),
			);

		case "reading":
			return (
				<LoadingStep
					scene={3}
					label={
						phase.slow
							? "Still bringing them in. Your bank is sending a lot, so this can take a minute."
							: bankConsent.connecting
					}
				/>
			);

		case "found": {
			const source = phase.source;
			const fromBank = source.kind === "bank";
			const empty = phase.summary.purchases === 0;
			return frame(
				{
					title: "Here's what we found",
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
						<BankHeader connection={source.connection} />
					) : null}
					{empty ? (
						<Card>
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
				<BankHeader connection={phase.connection} />,
			);

		case "noticing":
			return (
				<LoadingStep
					scene={3}
					label="Moosa is looking for a few habits in your purchases."
				/>
			);

		case "habits":
			return (
				<StepScreen
					scene={3}
					title="Here's what Moosa noticed"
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
						<BankHeader connection={state.connection} />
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
					Moosa keeps your purchases and money in: when, how much and where.
					Moves between your own accounts are left out, and the file itself
					isn't kept. An AI (Mistral) reads your purchases to find your habits.
					You can turn this off in Settings.
				</Text>
			</Card>
		</>
	);
}

// Where the purchases came from: the bank's logo, its name in white and the
// account line under it, straight on the night sky.
function BankHeader({ connection }: { connection: BankConnection }) {
	const ending = accountEnding(connection);
	return (
		<View style={[styles.row, styles.gapMd]}>
			{/* The logo's tile is light, so its letter draws in ink. */}
			<OnDark.Provider value={false}>
				<BankLogo bank={{ name: connection.bank, logo: null }} />
			</OnDark.Provider>
			<View style={styles.flex}>
				<Text variant="amount" tone="onDark" accessibilityRole="header">
					{connection.bank}
				</Text>
				{ending ? (
					<Text variant="body" tone="onDarkMuted">
						{ending}
					</Text>
				) : null}
			</View>
		</View>
	);
}

// What the import found: ONE white card, the headline large, then the top
// line, the usual month and each pattern as rows under hairlines. Ink on white
// is the highest contrast on the night sky.
function Found({ summary }: { summary: HabitSummary }) {
	const found = foundSummary(summary);
	const rows = [
		found.topLine,
		found.usualMonthly
			? `Your everyday spending is usually about ${found.usualMonthly} a month, rent and bills left out.`
			: null,
		...found.patterns,
	]
		.filter((r): r is string => Boolean(r))
		// A key that stays unique even if two rows read the same.
		.map((text, i, all) => ({
			text,
			key: `${text}-${all.slice(0, i).filter((t) => t === text).length}`,
		}));
	return (
		<Card style={styles.foundCard}>
			<View style={styles.foundHead}>
				<Text variant="stat">{found.headline}</Text>
			</View>
			{rows.map(({ key, text }) => (
				<View key={key} style={styles.foundRow}>
					<Text variant="body">{text}</Text>
				</View>
			))}
		</Card>
	);
}

/** "Before you go": the picked bank's logo, large, above the title. */
function BankVisual({ bank }: { bank: BankListItem }) {
	return (
		// The logo's tile is light, so its letter draws in ink, not white.
		<OnDark.Provider value={false}>
			<View accessible accessibilityRole="image" accessibilityLabel={bank.name}>
				<BankLogo bank={bank} size={LOGO_LARGE} />
			</View>
		</OnDark.Provider>
	);
}

/** A quiet link on the night sky with an info icon, opening a pop-up. */
function InfoLink({ label, onPress }: { label: string; onPress: () => void }) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityHint="Opens the details."
			onPress={onPress}
			style={({ pressed }) => [styles.link, pressed && styles.pressed]}
		>
			<Icon name="info.circle" size={18} color={colors.onDark} />
			<Text variant="amount" tone="onDark">
				{label}
			</Text>
		</Pressable>
	);
}

// The bank's logo on "Before you go": as large as the step's icon tile.
const LOGO_LARGE = 88;

const styles = StyleSheet.create({
	gap: { gap: space.sm },
	gapMd: { gap: space.md },
	row: { flexDirection: "row", alignItems: "center" },
	flex: { flex: 1 },
	center: { textAlign: "center" },
	// The one found card: no padding of its own, rows divided by a hairline.
	foundCard: { padding: 0, overflow: "hidden" },
	foundHead: { padding: space.lg },
	foundRow: {
		padding: space.lg,
		borderTopWidth: 1,
		borderTopColor: colors.line,
	},
	// At least 44pt tall, and wider than its words, centred under the title.
	link: {
		flexDirection: "row",
		alignItems: "center",
		alignSelf: "center",
		gap: space.sm,
		minHeight: 44,
		paddingHorizontal: space.md,
	},
	pressed: { opacity: 0.6 },
});
