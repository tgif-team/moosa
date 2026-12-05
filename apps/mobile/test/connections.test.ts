import assert from "node:assert/strict";
import { test } from "node:test";
import type { BankConnection } from "@moosa/shared";
import {
	bankAccountsLine,
	bankDetail,
	bankStatusLine,
	calendarDetail,
	disconnectMessage,
	historyLine,
	showBank,
	syncedLine,
} from "../lib/connections.ts";

const now = new Date("2026-12-05T13:00:00Z"); // 14:00 in Budapest

const bank: BankConnection = {
	id: "00000000-0000-4000-8000-000000000001",
	bank: "OTP Bank",
	country: "HU",
	status: "active",
	validUntil: "2027-03-01T10:00:00Z",
	lastSyncedAt: "2026-12-05T08:05:00Z",
	accounts: [{ last4: "1234", currency: "HUF" }],
};

test("connections: bank shows when available, or when a connection is left to remove", () => {
	assert.equal(showBank({ available: true, connections: [] }), true);
	assert.equal(showBank({ available: false, connections: [] }), false);
	assert.equal(showBank({ available: false, connections: [bank] }), true);
});

test("connections: accounts read as their last four digits", () => {
	assert.equal(bankAccountsLine(bank), "Account ending 1234");
	assert.equal(
		bankAccountsLine({
			...bank,
			accounts: [
				{ last4: "1234", currency: "HUF" },
				{ last4: "9876", currency: "EUR" },
			],
		}),
		"Accounts ending 1234 and 9876",
	);
	assert.equal(bankAccountsLine({ ...bank, accounts: [] }), null);
});

test("connections: an active bank says when it last updated, in Budapest time", () => {
	assert.equal(bankStatusLine(bank, now), "Updated today at 09:05");
	assert.equal(
		bankStatusLine({ ...bank, lastSyncedAt: "2026-12-03T17:40:00Z" }, now),
		"Updated 3 December 2026 at 18:40",
	);
	assert.equal(
		bankStatusLine({ ...bank, lastSyncedAt: null }, now),
		"Not updated yet",
	);
});

test("connections: an expired bank asks to connect again, without blame", () => {
	assert.equal(
		bankStatusLine(
			{ ...bank, status: "expired", validUntil: "2026-12-01T10:00:00Z" },
			now,
		),
		"The bank's permission ended on 1 December 2026. Connect again to keep new purchases coming.",
	);
});

test("connections: an update reports what came in", () => {
	assert.equal(syncedLine(0), "Up to date. No new purchases.");
	assert.equal(syncedLine(1), "Updated. 1 new purchase.");
	assert.equal(syncedLine(12), "Updated. 12 new purchases.");
});

test("connections: disconnecting warns that its purchases go too", () => {
	assert.equal(
		disconnectMessage("OTP Bank"),
		"Moosa stops reading OTP Bank, and the purchases it brought in are removed. This can't be undone.",
	);
});

test("connections: the statement card says what history Moosa already has", () => {
	assert.equal(historyLine({ purchases: 0, period: null }), null);
	assert.equal(
		historyLine({
			purchases: 214,
			period: { from: "2026-09-01", to: "2026-11-30" },
		}),
		"Moosa has 214 purchases, from 1 September 2026 to 30 November 2026.",
	);
	assert.equal(
		historyLine({ purchases: 1, period: null }),
		"Moosa has 1 purchase.",
	);
});

test("connections: the bank row sums up its state in a few words", () => {
	assert.equal(bankDetail([]), "Not connected");
	assert.equal(bankDetail([bank]), "OTP Bank");
	assert.equal(
		bankDetail([bank, { ...bank, bank: "Revolut" }]),
		"OTP Bank and Revolut",
	);
	assert.equal(
		bankDetail([{ ...bank, status: "expired" }]),
		"OTP Bank, needs reconnecting",
	);
});

test("connections: the calendar row names what's connected", () => {
	const phone = { kind: "device" as const, label: "Phone calendar" };
	const work = { kind: "link" as const, label: "Work" };
	assert.equal(calendarDetail([]), "Not connected");
	assert.equal(calendarDetail([phone]), "This phone's calendar");
	assert.equal(calendarDetail([work]), "Work");
	assert.equal(calendarDetail([phone, work]), "2 calendars");
});
