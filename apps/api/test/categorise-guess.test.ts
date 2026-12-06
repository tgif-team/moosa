import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type GuessRow,
	guessFor,
	savingGuess,
} from "../src/lib/categorise/guess";

const at = (date: string, time = "12:00") =>
	new Date(`${date}T${time}:00+01:00`);
const row = (
	category: string,
	date: string,
	time: string,
	dateOnly: boolean,
	amount = "-3000",
): GuessRow => ({
	category,
	occurredAt: at(date, time),
	amount,
	dateOnly,
	fixedCost: false,
});
const fridays = ["2026-11-06", "2026-11-13", "2026-11-20"];

test("date-only unknown guesses from date-only history", () => {
	const history = [
		...fridays.map((d) => row("bars", d, "00:00", true)),
		row("groceries", "2026-11-13", "00:00", true, "-2500"),
	];
	const unknown = {
		occurredAt: at("2026-11-27", "00:00"),
		amount: "-3000",
		dateOnly: true,
	};
	assert.deepEqual(guessFor(unknown, history, []), {
		category: "bars",
		why: "3 of your last 3 Fridays",
	});
});

test("timed unknown names the time of day", () => {
	const history = fridays.map((d) => row("bars", d, "23:00", false));
	const unknown = {
		occurredAt: at("2026-11-27", "23:10"),
		amount: "-3000",
		dateOnly: false,
	};
	assert.deepEqual(guessFor(unknown, history, []), {
		category: "bars",
		why: "3 of your last 3 Friday nights",
	});
});

test("two Fridays is too little", () => {
	const history = fridays.slice(0, 2).map((d) => row("bars", d, "00:00", true));
	const unknown = {
		occurredAt: at("2026-11-27", "00:00"),
		amount: "-3000",
		dateOnly: true,
	};
	assert.equal(guessFor(unknown, history, []), null);
});

test("a very different amount is not compared", () => {
	const history = fridays.map((d) => row("bars", d, "00:00", true));
	const unknown = {
		occurredAt: at("2026-11-27", "00:00"),
		amount: "-30000",
		dateOnly: true,
	};
	assert.equal(guessFor(unknown, history, []), null);
});

test("savingGuess", () => {
	const rows = ["2026-09-05", "2026-10-05", "2026-11-05"].map((d) => ({
		amount: "-20000",
		occurredAt: at(d),
	}));
	assert.deepEqual(savingGuess("OTP Megtakaritas", rows), {
		category: "saved",
		why: "The same amount every month",
	});
	assert.equal(savingGuess("Kovács Anna", rows), null);
	assert.equal(savingGuess("Gym Club", rows), null);
});
