import type {
	BankConnection,
	BankListItem,
	HabitSummary,
	NoticedHabit,
} from "@moosa/shared";
import { type BankProblem, problemText } from "./bank";

// The "Your purchases" step as one state machine (#46). The step keeps its
// key; connecting a bank, the statement file and the habits Moosa noticed
// are phases inside it. Pure, so every transition is unit-tested.

/** A statement file picked and read, waiting for "Looks right". */
export type PickedFile = { name: string; base64: string };

export type FoundSource =
	| { kind: "file"; file: PickedFile }
	| { kind: "bank"; connection: BankConnection | null; linked: number };

export type Phase =
	/** Two ways in: connect a bank (primary) or a statement file. */
	| { kind: "main" }
	/** How to get a statement file, and the picker. The main screen when no bank can be connected. */
	| { kind: "file" }
	| { kind: "scanning" }
	| {
			kind: "found";
			source: FoundSource;
			summary: HabitSummary;
			busy: "confirming" | "removing" | null;
	  }
	| { kind: "banks" }
	| { kind: "before"; bank: BankListItem; busy: boolean }
	| { kind: "reading"; bank: string; slow: boolean }
	/** Connected, but the purchases are still on their way. */
	| { kind: "later"; connection: BankConnection; busy: boolean }
	| { kind: "noticing" }
	| { kind: "habits"; items: NoticedHabit[] }
	/** History is in: the summary in `imported`. */
	| { kind: "imported" };

export type Availability = "checking" | "available" | "unavailable";

export type FlowState = {
	phase: Phase;
	bank: Availability;
	/** A calm line for the user, cleared by the next action. */
	message: string | null;
	/** What is already saved: the summary the spending step pre-fills from. */
	imported: HabitSummary | null;
	connection: BankConnection | null;
	/** Connected, purchases still coming in. */
	pending: boolean;
	/**
	 * The AI choice made with the bank button (#65): true for "Connect and
	 * let Moosa learn from it", false for "Connect without AI", null before
	 * either was tapped. Saved as `aiUsesPurchaseDetails` before the bank list.
	 */
	ai: boolean | null;
};

export type FlowEvent =
	| { type: "availability"; available: boolean }
	| { type: "open_file" }
	/** A bank button, after its AI choice was saved. */
	| { type: "open_banks"; ai: boolean }
	/** Back to the two bank buttons from the file or "Your history is in". */
	| { type: "choose_bank" }
	| { type: "back" }
	| { type: "file_scanning" }
	| { type: "file_found"; file: PickedFile; summary: HabitSummary }
	| { type: "file_problem"; message: string }
	| { type: "not_right" }
	| { type: "pick_bank"; bank: BankListItem }
	| { type: "connect_start" }
	| { type: "bank_problem"; problem: BankProblem; bank?: string | null }
	| { type: "reading"; bank: string }
	| { type: "reading_slow" }
	| {
			type: "bank_found";
			connection: BankConnection | null;
			summary: HabitSummary;
			linked: number;
	  }
	| { type: "bank_later"; connection: BankConnection }
	/** A connection the server already has (the step was left and opened again). */
	| { type: "adopt"; connection: BankConnection; summary: HabitSummary | null }
	| { type: "remove_start" }
	| { type: "removed" }
	| { type: "remove_problem"; message: string }
	| { type: "confirm_start" }
	| { type: "confirm_problem"; message: string }
	| { type: "confirmed"; summary: HabitSummary }
	| { type: "habits_loaded"; items: NoticedHabit[] }
	| { type: "habit_answered"; item: NoticedHabit }
	| { type: "continue_later" };

export const REMOVED_TEXT =
	"Disconnected. Nothing from that account was kept. You could pick another bank, or upload a statement file instead.";
export const NOT_RIGHT_TEXT =
	"No problem. You could try a different export, or skip this for now.";

/** Where the step opens: what the user already brought in, or the ways in. */
export function initialFlow(saved: {
	imported: HabitSummary | null;
	connection: BankConnection | null;
	pending: boolean;
}): FlowState {
	const base = {
		bank: "checking" as const,
		message: null,
		imported: saved.imported,
		connection: saved.connection,
		pending: saved.pending,
		ai: null,
	};
	if (saved.imported) return { ...base, phase: { kind: "imported" } };
	if (saved.connection && saved.pending)
		return {
			...base,
			phase: { kind: "later", connection: saved.connection, busy: false },
		};
	return { ...base, phase: { kind: "main" } };
}

/** The screen to land on after a cancel, a failure or a removal. */
export function home(s: Pick<FlowState, "imported" | "bank">): Phase {
	if (s.imported) return { kind: "imported" };
	return s.bank === "unavailable" ? { kind: "file" } : { kind: "main" };
}

export function flowStep(s: FlowState, e: FlowEvent): FlowState {
	const p = s.phase;
	switch (e.type) {
		case "availability": {
			const bank = e.available ? "available" : "unavailable";
			// Without a bank option, the main screen is the statement file.
			const phase =
				!e.available && p.kind === "main" ? home({ ...s, bank }) : p;
			return { ...s, bank, phase };
		}
		case "open_file":
			return { ...s, phase: { kind: "file" }, message: null };
		case "open_banks":
			if (s.bank !== "available") return s;
			return { ...s, phase: { kind: "banks" }, ai: e.ai, message: null };
		case "choose_bank":
			if (s.bank !== "available") return s;
			return { ...s, phase: { kind: "main" }, message: null };
		case "back":
			if (p.kind === "before" && !p.busy)
				return { ...s, phase: { kind: "banks" }, message: null };
			if (p.kind === "banks" || p.kind === "file")
				return { ...s, phase: home(s), message: null };
			// The bank buttons opened from "Your history is in" go back there.
			if (p.kind === "main" && s.imported)
				return { ...s, phase: { kind: "imported" }, message: null };
			if (p.kind === "found" && p.source.kind === "file" && !p.busy)
				return { ...s, phase: home(s), message: null };
			if (p.kind === "habits") return { ...s, phase: { kind: "imported" } };
			return s;
		case "file_scanning":
			return { ...s, phase: { kind: "scanning" }, message: null };
		case "file_found":
			return {
				...s,
				phase: {
					kind: "found",
					source: { kind: "file", file: e.file },
					summary: e.summary,
					busy: null,
				},
			};
		case "file_problem":
			// From the found screen (a failed import) the summary stays in view.
			if (p.kind === "found")
				return { ...s, phase: { ...p, busy: null }, message: e.message };
			return {
				...s,
				phase: s.bank === "available" ? { kind: "file" } : home(s),
				message: e.message,
			};
		case "not_right":
			return { ...s, phase: home(s), message: NOT_RIGHT_TEXT };
		case "pick_bank":
			return {
				...s,
				phase: { kind: "before", bank: e.bank, busy: false },
				message: null,
			};
		case "connect_start":
			if (p.kind !== "before") return s;
			return { ...s, phase: { ...p, busy: true }, message: null };
		case "bank_problem":
			// Back to the ways in, both still there, nothing half-saved.
			return {
				...s,
				phase: home(s),
				message: problemText(e.problem, e.bank),
			};
		case "reading":
			return {
				...s,
				phase: { kind: "reading", bank: e.bank, slow: false },
				message: null,
			};
		case "reading_slow":
			if (p.kind !== "reading") return s;
			return { ...s, phase: { ...p, slow: true } };
		case "bank_found":
			return {
				...s,
				phase: {
					kind: "found",
					source: {
						kind: "bank",
						connection: e.connection,
						linked: e.linked,
					},
					summary: e.summary,
					busy: null,
				},
				message: null,
			};
		case "bank_later":
			return {
				...s,
				phase: { kind: "later", connection: e.connection, busy: false },
				message: null,
			};
		case "adopt":
			// Only on the ways in, and only before "Looks right": never over a
			// screen the user is on, or a history already confirmed.
			if (s.imported || (p.kind !== "main" && p.kind !== "file")) return s;
			if (e.connection.syncing)
				return {
					...s,
					connection: e.connection,
					phase: { kind: "later", connection: e.connection, busy: false },
					message: null,
				};
			if (!e.summary) return s;
			return {
				...s,
				connection: e.connection,
				phase: {
					kind: "found",
					source: { kind: "bank", connection: e.connection, linked: 0 },
					summary: e.summary,
					busy: null,
				},
				message: null,
			};
		case "remove_start":
			if (p.kind === "found" && p.source.kind === "bank")
				return { ...s, phase: { ...p, busy: "removing" }, message: null };
			if (p.kind === "later")
				return { ...s, phase: { ...p, busy: true }, message: null };
			return s;
		case "removed": {
			// Forget the connection; a statement imported earlier stays.
			const next = { ...s, connection: null, pending: false };
			return { ...next, phase: home(next), message: REMOVED_TEXT };
		}
		case "remove_problem":
			if (p.kind === "found")
				return { ...s, phase: { ...p, busy: null }, message: e.message };
			if (p.kind === "later")
				return { ...s, phase: { ...p, busy: false }, message: e.message };
			return { ...s, message: e.message };
		case "confirm_start":
			if (p.kind !== "found") return s;
			return { ...s, phase: { ...p, busy: "confirming" }, message: null };
		case "confirm_problem":
			if (p.kind !== "found") return { ...s, message: e.message };
			return { ...s, phase: { ...p, busy: null }, message: e.message };
		case "confirmed": {
			// The new summary replaces the old one: it already covers every
			// purchase, the statement's and the bank's, counted once.
			const connection =
				p.kind === "found" && p.source.kind === "bank"
					? p.source.connection
					: s.connection;
			return {
				...s,
				imported: e.summary,
				connection,
				pending: false,
				phase: { kind: "noticing" },
				message: null,
			};
		}
		case "habits_loaded":
			return {
				...s,
				phase: e.items.length
					? { kind: "habits", items: e.items }
					: { kind: "imported" },
			};
		case "habit_answered":
			if (p.kind !== "habits") return s;
			return {
				...s,
				phase: {
					...p,
					items: p.items.map((h) => (h.id === e.item.id ? e.item : h)),
				},
			};
		case "continue_later":
			if (p.kind !== "later") return s;
			return { ...s, connection: p.connection, pending: true };
	}
}

/** Habits the user said yes to: what the last screen shows. */
export function confirmedHabits(
	items: readonly NoticedHabit[],
): NoticedHabit[] {
	return items.filter((h) => h.answer === "yes");
}

/** The line under a habit once answered: quick, warm, never a score. */
export function habitAnswerLine(answer: NoticedHabit["answer"]): string | null {
	if (answer === "yes") return "Got it. Moosa will keep this in mind.";
	if (answer === "no") return "Thanks. Moosa will leave this one out.";
	return null;
}
