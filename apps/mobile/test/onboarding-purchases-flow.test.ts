import assert from "node:assert/strict";
import { test } from "node:test";
import type {
	BankConnection,
	BankListItem,
	HabitSummary,
	NoticedHabit,
} from "@moosa/shared";
import { bankConsent } from "../lib/onboarding/bank-consent.ts";
import {
	type FlowEvent,
	type FlowState,
	flowStep,
	habitAnswerLine,
	home,
	initialFlow,
	NOT_RIGHT_TEXT,
	REMOVED_TEXT,
} from "../lib/onboarding/purchases-flow.ts";

const conn: BankConnection = {
	id: "00000000-0000-4000-8000-000000000001",
	bank: "OTP Bank",
	country: "HU",
	status: "active",
	validUntil: "2027-03-01T00:00:00.000Z",
	lastSyncedAt: null,
	accounts: [{ last4: "1234", currency: "HUF" }],
	syncing: false,
};
const otp: BankListItem = {
	name: "OTP Bank",
	country: "HU",
	logo: null,
	sandbox: false,
};
const fileSummary = { purchases: 80 } as HabitSummary;
const bankSummary = { purchases: 200 } as HabitSummary;
const file = { name: "otp.csv", base64: "AAA" };
const habit: NoticedHabit = {
	id: "00000000-0000-4000-8000-0000000000aa",
	kind: "weekday",
	text: "Sundays are your biggest food delivery day.",
	evidence: "9 of the last 12 Sundays",
	answer: null,
};

const fresh = () =>
	initialFlow({ imported: null, connection: null, pending: false });
const run = (s: FlowState, ...events: FlowEvent[]) =>
	events.reduce(flowStep, s);
const available = (s = fresh()) =>
	flowStep(s, { type: "availability", available: true });

test("opens on the ways in, or on what is already there", () => {
	assert.equal(fresh().phase.kind, "main");
	assert.equal(fresh().bank, "checking");
	assert.equal(
		initialFlow({ imported: fileSummary, connection: null, pending: false })
			.phase.kind,
		"imported",
	);
	assert.equal(
		initialFlow({ imported: null, connection: conn, pending: true }).phase.kind,
		"later",
	);
});

test("no bank option: the statement file is the main screen", () => {
	const s = flowStep(fresh(), { type: "availability", available: false });
	assert.equal(s.bank, "unavailable");
	assert.equal(s.phase.kind, "file");
	// The bank list can't be opened then.
	assert.equal(flowStep(s, { type: "open_banks", ai: true }), s);
	// A file problem stays on the file screen.
	const p = run(
		s,
		{ type: "file_scanning" },
		{ type: "file_problem", message: "x" },
	);
	assert.equal(p.phase.kind, "file");
	assert.equal(p.message, "x");
});

test("the bank path: pick, before you go, connect, read, found", () => {
	const s = run(
		available(),
		{ type: "open_banks", ai: true },
		{ type: "pick_bank", bank: otp },
	);
	assert.deepEqual(s.phase, { kind: "before", bank: otp, busy: false });
	const busy = flowStep(s, { type: "connect_start" });
	assert.equal(busy.phase.kind === "before" && busy.phase.busy, true);
	// No going back while the login runs.
	assert.equal(flowStep(busy, { type: "back" }), busy);
	const reading = run(
		busy,
		{ type: "reading", bank: "OTP Bank" },
		{ type: "reading_slow" },
	);
	assert.deepEqual(reading.phase, {
		kind: "reading",
		bank: "OTP Bank",
		slow: true,
	});
	const found = flowStep(reading, {
		type: "bank_found",
		connection: conn,
		summary: bankSummary,
		linked: 2,
	});
	assert.deepEqual(found.phase, {
		kind: "found",
		source: { kind: "bank", connection: conn, linked: 2 },
		summary: bankSummary,
		busy: null,
	});
	// Nothing is in the answers until "Looks right".
	assert.equal(found.imported, null);
	assert.equal(found.connection, null);
});

test("back walks the bank path in reverse", () => {
	const before = run(
		available(),
		{ type: "open_banks", ai: true },
		{ type: "pick_bank", bank: otp },
	);
	const banks = flowStep(before, { type: "back" });
	assert.equal(banks.phase.kind, "banks");
	assert.equal(flowStep(banks, { type: "back" }).phase.kind, "main");
	const fileScreen = run(available(), { type: "open_file" });
	assert.equal(flowStep(fileScreen, { type: "back" }).phase.kind, "main");
});

test("cancel or failure: back to the ways in, a calm line, nothing kept", () => {
	const before = run(
		available(),
		{ type: "open_banks", ai: true },
		{ type: "pick_bank", bank: otp },
		{ type: "connect_start" },
	);
	const cancelled = flowStep(before, {
		type: "bank_problem",
		problem: "cancelled",
	});
	assert.equal(cancelled.phase.kind, "main");
	assert.equal(cancelled.message, bankConsent.cancelled);
	assert.equal(cancelled.connection, null);
	assert.equal(cancelled.imported, null);
	const unreachable = flowStep(before, {
		type: "bank_problem",
		problem: "unreachable",
		bank: "OTP Bank",
	});
	assert.match(unreachable.message ?? "", /^OTP Bank didn't answer/);
	// The next action clears the line.
	assert.equal(
		flowStep(cancelled, { type: "open_banks", ai: true }).message,
		null,
	);
});

test("a failure after an earlier statement import goes back to that history", () => {
	const s = available(
		initialFlow({ imported: fileSummary, connection: null, pending: false }),
	);
	const out = run(
		s,
		{ type: "open_banks", ai: true },
		{ type: "pick_bank", bank: otp },
		{ type: "bank_problem", problem: "expired" },
	);
	assert.equal(out.phase.kind, "imported");
	assert.equal(out.imported, fileSummary);
});

test("not my account: disconnect, back to the ways in", () => {
	const found = run(available(), {
		type: "bank_found",
		connection: conn,
		summary: bankSummary,
		linked: 0,
	});
	const removing = flowStep(found, { type: "remove_start" });
	assert.equal(
		removing.phase.kind === "found" && removing.phase.busy,
		"removing",
	);
	const failed = flowStep(removing, { type: "remove_problem", message: "try" });
	assert.equal(failed.phase.kind === "found" && failed.phase.busy, null);
	assert.equal(failed.message, "try");
	const removed = flowStep(removing, { type: "removed" });
	assert.equal(removed.phase.kind, "main");
	assert.equal(removed.message, REMOVED_TEXT);
	assert.equal(removed.connection, null);
});

test("connected but still coming in: continue keeps the connection as pending", () => {
	const later = run(available(), { type: "bank_later", connection: conn });
	assert.deepEqual(later.phase, {
		kind: "later",
		connection: conn,
		busy: false,
	});
	const on = flowStep(later, { type: "continue_later" });
	assert.equal(on.connection, conn);
	assert.equal(on.pending, true);
	const removed = run(later, { type: "remove_start" }, { type: "removed" });
	assert.equal(removed.pending, false);
	assert.equal(removed.phase.kind, "main");
});

test("the file path: scan, found, not right, or confirm", () => {
	const found = run(
		available(),
		{ type: "open_file" },
		{ type: "file_scanning" },
		{ type: "file_found", file, summary: fileSummary },
	);
	assert.deepEqual(found.phase, {
		kind: "found",
		source: { kind: "file", file },
		summary: fileSummary,
		busy: null,
	});
	const notRight = flowStep(found, { type: "not_right" });
	assert.equal(notRight.phase.kind, "main");
	assert.equal(notRight.message, NOT_RIGHT_TEXT);
	// A failed import keeps the summary in view.
	const failed = run(
		found,
		{ type: "confirm_start" },
		{ type: "confirm_problem", message: "m" },
	);
	assert.equal(failed.phase.kind, "found");
	assert.equal(failed.message, "m");
});

test("looks right saves the summary, then the habits; none skips the screen", () => {
	const found = run(available(), {
		type: "bank_found",
		connection: conn,
		summary: bankSummary,
		linked: 0,
	});
	const noticing = flowStep(found, { type: "confirmed", summary: bankSummary });
	assert.equal(noticing.phase.kind, "noticing");
	assert.equal(noticing.imported, bankSummary);
	assert.equal(noticing.connection, conn);
	assert.equal(noticing.pending, false);
	assert.equal(
		flowStep(noticing, { type: "habits_loaded", items: [] }).phase.kind,
		"imported",
	);
	const habits = flowStep(noticing, { type: "habits_loaded", items: [habit] });
	assert.deepEqual(habits.phase, { kind: "habits", items: [habit] });
	const yes = flowStep(habits, {
		type: "habit_answered",
		item: { ...habit, answer: "yes" },
	});
	assert.equal(
		yes.phase.kind === "habits" && yes.phase.items[0]?.answer,
		"yes",
	);
	assert.equal(flowStep(habits, { type: "back" }).phase.kind, "imported");
});

test("statement first, then the bank: the new summary replaces the old, never adds", () => {
	const s = available(
		initialFlow({ imported: fileSummary, connection: null, pending: false }),
	);
	const out = run(
		s,
		{ type: "open_banks", ai: true },
		{ type: "pick_bank", bank: otp },
		{ type: "reading", bank: "OTP Bank" },
		{ type: "bank_found", connection: conn, summary: bankSummary, linked: 80 },
		{ type: "confirmed", summary: bankSummary },
	);
	assert.equal(out.imported, bankSummary);
	assert.equal(out.connection, conn);
});

test("home: the history, the ways in, or the file", () => {
	assert.deepEqual(home({ imported: fileSummary, bank: "available" }), {
		kind: "imported",
	});
	assert.deepEqual(home({ imported: null, bank: "available" }), {
		kind: "main",
	});
	assert.deepEqual(home({ imported: null, bank: "checking" }), {
		kind: "main",
	});
	assert.deepEqual(home({ imported: null, bank: "unavailable" }), {
		kind: "file",
	});
});

test("a connection made before leaving the step is shown again, not lost", () => {
	// Back on the ways in, the server still has the connection: found again.
	const back = run(available(), {
		type: "adopt",
		connection: conn,
		summary: bankSummary,
	});
	assert.equal(back.connection, conn);
	assert.deepEqual(back.phase, {
		kind: "found",
		source: { kind: "bank", connection: conn, linked: 0 },
		summary: bankSummary,
		busy: null,
	});
	// "Not my account" is in reach again.
	const removed = run(back, { type: "remove_start" }, { type: "removed" });
	assert.equal(removed.connection, null);
	assert.equal(removed.phase.kind, "main");
	// Still syncing: the connected screen.
	const syncing = { ...conn, syncing: true };
	const later = flowStep(available(), {
		type: "adopt",
		connection: syncing,
		summary: null,
	});
	assert.deepEqual(later.phase, {
		kind: "later",
		connection: syncing,
		busy: false,
	});
	// No summary yet: stays on the ways in.
	const noSummary = flowStep(available(), {
		type: "adopt",
		connection: conn,
		summary: null,
	});
	assert.equal(noSummary.phase.kind, "main");
	// From the statement file screen too (bank feature off or file open).
	const fromFile = run(
		available(),
		{ type: "open_file" },
		{ type: "adopt", connection: conn, summary: bankSummary },
	);
	assert.equal(fromFile.phase.kind, "found");
});

test("adopting never replaces a screen in use or a confirmed history", () => {
	const reading = run(
		available(),
		{ type: "pick_bank", bank: otp },
		{ type: "connect_start" },
		{ type: "reading", bank: "OTP Bank" },
	);
	const adopt: FlowEvent = {
		type: "adopt",
		connection: conn,
		summary: bankSummary,
	};
	assert.equal(flowStep(reading, adopt), reading);
	const banks = flowStep(available(), { type: "open_banks", ai: true });
	assert.equal(flowStep(banks, adopt), banks);
	const confirmed = available(
		initialFlow({ imported: fileSummary, connection: null, pending: false }),
	);
	assert.equal(flowStep(confirmed, adopt), confirmed);
});

test("each bank button keeps its AI choice through the bank flow (#65)", () => {
	assert.equal(available().ai, null);
	for (const ai of [true, false]) {
		const s = run(
			available(),
			{ type: "open_banks", ai },
			{ type: "pick_bank", bank: otp },
		);
		assert.equal(s.phase.kind, "before");
		assert.equal(s.ai, ai);
		// "Pick a different bank" keeps it.
		assert.equal(flowStep(s, { type: "back" }).ai, ai);
	}
});

test("from the file or the history, the bank buttons come back first (#65)", () => {
	const onFile = run(
		available(),
		{ type: "open_file" },
		{ type: "choose_bank" },
	);
	assert.equal(onFile.phase.kind, "main");
	const imported = run(
		initialFlow({ imported: fileSummary, connection: null, pending: false }),
		{ type: "availability", available: true },
		{ type: "choose_bank" },
	);
	assert.equal(imported.phase.kind, "main");
	assert.equal(flowStep(imported, { type: "back" }).phase.kind, "imported");
	// Without a bank option there is nothing to choose.
	const none = flowStep(fresh(), { type: "availability", available: false });
	assert.equal(flowStep(none, { type: "choose_bank" }), none);
});

test("the line under an answered habit", () => {
	assert.equal(habitAnswerLine(null), null);
	assert.match(habitAnswerLine("yes") ?? "", /keep this in mind/);
	assert.match(habitAnswerLine("no") ?? "", /leave this one out/);
});
