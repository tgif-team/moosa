import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type ReviewTodayResponse,
	TODAY_FULL_DAYS,
	TODAY_RANGE_DAYS,
} from "@moosa/shared";
import { createTodayCache, type TextFile } from "../lib/today-cache.ts";

function fakeFile(
	initial: string | null = null,
): TextFile & { content: string | null } {
	const file = {
		content: initial,
		get exists() {
			return this.content !== null;
		},
		textSync() {
			if (this.content === null) throw new Error("missing");
			return this.content;
		},
		write(content: string) {
			this.content = content;
		},
		delete() {
			this.content = null;
		},
	};
	return file;
}

function answer(date: string) {
	return {
		date,
		range: Array.from({ length: TODAY_RANGE_DAYS }, () => ({})),
		days: Array.from({ length: TODAY_FULL_DAYS }, () => ({})),
	} as unknown as ReviewTodayResponse;
}

test("reads back what it wrote for the same user and day", () => {
	const cache = createTodayCache(fakeFile());
	cache.write("u1", answer("2026-12-05"));
	assert.deepEqual(cache.read("u1", "2026-12-05"), answer("2026-12-05"));
});

test("ignores another user's answer", () => {
	const cache = createTodayCache(fakeFile());
	cache.write("u1", answer("2026-12-05"));
	assert.equal(cache.read("u2", "2026-12-05"), undefined);
});

test("ignores an answer from an earlier day", () => {
	const cache = createTodayCache(fakeFile());
	cache.write("u1", answer("2026-12-04"));
	assert.equal(cache.read("u1", "2026-12-05"), undefined);
});

test("treats a corrupt file as missing", () => {
	const cache = createTodayCache(fakeFile("{not json"));
	assert.equal(cache.read("u1", "2026-12-05"), undefined);
});

test("ignores a cached file with the wrong shape", () => {
	const wrong = {
		userId: "u1",
		data: { date: "2026-12-05", range: [], days: [] },
	};
	const cache = createTodayCache(fakeFile(JSON.stringify(wrong)));
	assert.equal(cache.read("u1", "2026-12-05"), undefined);
});

test("clear removes it", () => {
	const file = fakeFile();
	const cache = createTodayCache(file);
	cache.write("u1", answer("2026-12-05"));
	cache.clear();
	assert.equal(file.exists, false);
	assert.equal(cache.read("u1", "2026-12-05"), undefined);
});

test("a throwing file never throws", () => {
	const broken: TextFile = {
		get exists(): boolean {
			throw new Error("disk");
		},
		textSync() {
			throw new Error("disk");
		},
		write() {
			throw new Error("disk");
		},
		delete() {
			throw new Error("disk");
		},
	};
	const cache = createTodayCache(broken);
	assert.doesNotThrow(() => cache.write("u1", answer("2026-12-05")));
	assert.equal(cache.read("u1", "2026-12-05"), undefined);
	assert.doesNotThrow(() => cache.clear());
});
