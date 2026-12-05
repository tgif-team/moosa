import type { BankConnection, BankListItem } from "@moosa/shared";
import { useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import {
	BankList,
	type BanksLoad,
	BeforeYouGo,
} from "@/components/onboarding/BankPicker";
import { Button, Group, GroupRow, Loading } from "@/components/ui";
import {
	bankAccountsLine,
	bankConnectedNote,
	bankDetail,
	bankStatusLine,
	disconnectMessage,
	syncedLine,
} from "@/lib/connections";
import {
	errorText,
	LATER,
	useBankConnected,
	useBankConnections,
	useBankDisconnect,
	useBankSync,
} from "@/lib/connections-data";
import { onboardingApi } from "@/lib/onboarding/api";
import { type BankOutcome, bankProblem } from "@/lib/onboarding/bank";
import { bankAiSetting, bankConsent } from "@/lib/onboarding/bank-consent";
import {
	type BankLoginHooks,
	bankLoginOpen,
	finishBankLogin,
	loginToBank,
} from "@/lib/onboarding/bank-login";
import { onReturn, takeReturn } from "@/lib/onboarding/bank-return";
import { useSavePrivacySettings } from "@/lib/settings";
import { Sheet, SheetNote } from "./Sheet";

const ABOUT =
	"With your bank connected, new purchases come in by themselves. No files to export.";

/** The calendar step's calm line, for an AI choice that didn't save. */
const CHOICE_FAILED =
	"Moosa couldn't connect just now. You could try again later.";

// Where "Connect a bank" or "Reconnect" is: the AI choice, the bank list,
// "Before you go", then the bank's own page. The same steps, wording and
// login as onboarding's head start (bank-login.ts, BankPicker).
type Phase =
	| { kind: "list" }
	| { kind: "choose"; search: string }
	| { kind: "banks"; ai: boolean }
	| { kind: "before"; ai: boolean; bank: BankListItem; busy: boolean }
	| { kind: "reading"; bank: string; slow: boolean };

export function BankSheet() {
	const query = useBankConnections();
	const sync = useBankSync();
	const disconnect = useBankDisconnect();
	const connected = useBankConnected();
	const saveSettings = useSavePrivacySettings();
	const [note, setNote] = useState<{ text: string; error: boolean } | null>(
		null,
	);
	const [phase, setPhase] = useState<Phase>({ kind: "list" });
	const [choosing, setChoosing] = useState<boolean | null>(null);
	const [choiceError, setChoiceError] = useState<string | null>(null);
	const [banks, setBanks] = useState<BanksLoad>({ status: "idle" });
	const [search, setSearch] = useState("");
	const available = query.data?.available ?? false;
	const connections = query.data?.connections ?? [];
	const live = connections.some((c) => c.status === "active");

	const mounted = useRef(true);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	// The bank list, loaded the first time it is shown (and on "Try again").
	const needBanks = phase.kind === "banks" && banks.status === "idle";
	useEffect(() => {
		if (!needBanks) return;
		setBanks({ status: "loading" });
		onboardingApi.banks("HU").then((res) => {
			if (!mounted.current) return;
			setBanks(
				res.ok
					? { status: "ready", banks: res.data.banks }
					: { status: "error", problem: bankProblem(res.status, res.body) },
			);
		});
	}, [needBanks]);

	function update(c: BankConnection) {
		setNote(null);
		sync.mutate(c.id, {
			onSuccess: (res) =>
				setNote({ text: syncedLine(res.imported), error: false }),
			onError: (e) => setNote({ text: errorText(e, LATER), error: true }),
		});
	}

	function confirmDisconnect(c: BankConnection) {
		Alert.alert(`Disconnect ${c.bank}?`, disconnectMessage(c.bank), [
			{ text: "Keep it", style: "cancel" },
			{
				text: "Disconnect",
				style: "destructive",
				onPress: () =>
					disconnect.mutate(c.id, {
						onError: (e) => setNote({ text: errorText(e, LATER), error: true }),
					}),
			},
		]);
	}

	/** "Connect a bank", or "Reconnect" with that bank already searched. */
	function start(bank?: string) {
		setNote(null);
		setChoiceError(null);
		setPhase({ kind: "choose", search: bank ?? "" });
	}

	/**
	 * Saves whether the AI may read the purchases (#65, #92) before the bank
	 * list, so no bank login happens against the user's choice.
	 */
	async function choose(ai: boolean) {
		if (choosing !== null || phase.kind !== "choose") return;
		const { search: prefill } = phase;
		setChoiceError(null);
		setChoosing(ai);
		try {
			await saveSettings.mutateAsync(bankAiSetting(ai));
		} catch {
			if (mounted.current) {
				setChoosing(null);
				setChoiceError(CHOICE_FAILED);
			}
			return;
		}
		if (!mounted.current) return;
		setChoosing(null);
		setSearch(prefill);
		setPhase({ kind: "banks", ai });
	}

	function hooks(bank: string | null): BankLoginHooks {
		return {
			cancelled: () => !mounted.current,
			onReading: () =>
				setPhase({ kind: "reading", bank: bank ?? "", slow: false }),
			onSlow: () =>
				setPhase((p) => (p.kind === "reading" ? { ...p, slow: true } : p)),
		};
	}

	function show(outcome: BankOutcome | null, bank: string | null) {
		if (!outcome || !mounted.current) return;
		setPhase({ kind: "list" });
		setNote(bankConnectedNote(outcome, bank));
		if (outcome.kind !== "problem") void connected();
	}

	async function connect(bank: BankListItem, ai: boolean) {
		setPhase({ kind: "before", ai, bank, busy: true });
		show(await loginToBank(bank, hooks(bank.name)), bank.name);
	}

	// A login that came back through moosa://bank (app/bank.tsx).
	const showRef = useRef(show);
	showRef.current = show;
	const hooksRef = useRef(hooks);
	hooksRef.current = hooks;
	useEffect(() => {
		const check = () => {
			if (bankLoginOpen()) return;
			const r = takeReturn();
			if (r)
				void finishBankLogin(r, hooksRef.current(null)).then((o) =>
					showRef.current(o, null),
				);
		};
		check();
		return onReturn(check);
	}, []);

	if (phase.kind === "choose")
		return (
			<Sheet
				icon="building.columns"
				title="Bank"
				status={bankDetail(connections)}
				on={live}
				about={bankConsent.connectCardBody}
			>
				<Button
					label={bankConsent.connectButton}
					onPress={() => choose(true)}
					loading={choosing === true}
					disabled={choosing === false}
				/>
				<Group>
					<GroupRow
						icon="link"
						title={bankConsent.connectPlainButton}
						onPress={() => choose(false)}
						busy={choosing === false}
					/>
					<GroupRow
						icon="xmark"
						title="Not now"
						onPress={() => setPhase({ kind: "list" })}
					/>
				</Group>
				<SheetNote text={choiceError} error />
			</Sheet>
		);

	if (phase.kind === "banks")
		return (
			<Sheet
				icon="building.columns"
				title="Pick your bank"
				status={bankDetail(connections)}
				on={live}
				about="Search or scroll to find yours."
			>
				<BankList
					load={banks}
					query={search}
					onQuery={setSearch}
					onRetry={() => setBanks({ status: "idle" })}
					onPick={(bank) =>
						setPhase({ kind: "before", ai: phase.ai, bank, busy: false })
					}
				/>
			</Sheet>
		);

	if (phase.kind === "before") {
		const { ai, bank, busy } = phase;
		return (
			<Sheet
				icon="building.columns"
				title={bankConsent.beforeTitle}
				status={bankDetail(connections)}
				on={live}
				about={bankConsent.beforeWhy}
			>
				<BeforeYouGo bank={bank} ai={ai} />
				<Button
					label={bankConsent.continueLabel(bank.name)}
					onPress={() => connect(bank, ai)}
					loading={busy}
				/>
				{busy ? null : (
					<Group>
						<GroupRow
							icon="arrow.uturn.backward"
							title="Pick a different bank"
							onPress={() => setPhase({ kind: "banks", ai })}
						/>
					</Group>
				)}
			</Sheet>
		);
	}

	if (phase.kind === "reading")
		return (
			<Sheet
				icon="building.columns"
				title={phase.bank ? `Connecting ${phase.bank}` : "Connecting your bank"}
				status={bankDetail(connections)}
				on={live}
				about={ABOUT}
			>
				<Loading
					label={
						phase.slow
							? "Still bringing them in. Your bank is sending a lot, so this can take a minute."
							: bankConsent.connecting
					}
					delay={0}
				/>
			</Sheet>
		);

	return (
		<Sheet
			icon="building.columns"
			title="Bank"
			status={bankDetail(connections)}
			on={live}
			about={ABOUT}
		>
			{connections.map((c) => {
				const expired = c.status === "expired";
				const accounts = bankAccountsLine(c);
				return (
					<Group key={c.id}>
						<GroupRow
							tile={{ name: "building.columns", on: !expired }}
							title={c.bank}
							detail={[accounts, bankStatusLine(c)].filter(Boolean).join("\n")}
						/>
						{available && !expired ? (
							<GroupRow
								icon="arrow.clockwise"
								title="Update now"
								onPress={() => update(c)}
								busy={sync.isPending && sync.variables === c.id}
							/>
						) : null}
						{available && expired ? (
							<GroupRow
								icon="link"
								title="Reconnect"
								onPress={() => start(c.bank)}
							/>
						) : null}
						<GroupRow
							icon="xmark.circle"
							title="Disconnect"
							accessibilityLabel={`Disconnect ${c.bank}`}
							onPress={() => confirmDisconnect(c)}
							busy={disconnect.isPending && disconnect.variables === c.id}
						/>
					</Group>
				);
			})}
			{connections.length === 0 && available ? (
				<Group>
					<GroupRow
						icon="plus"
						title="Connect a bank"
						onPress={() => start()}
					/>
				</Group>
			) : null}
			<SheetNote text={note?.text ?? null} error={note?.error} />
		</Sheet>
	);
}
