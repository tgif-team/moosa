import assert from "node:assert/strict";
import { test } from "node:test";
import { stackScreens } from "../lib/status-bar";

type FakeNav = {
	name: string;
	getId(): string | undefined;
	getState(): { type?: string } | undefined;
	getParent(): FakeNav | undefined;
};

const nav = (
	name: string,
	type?: string,
	parent?: FakeNav,
	id?: string,
): FakeNav => ({
	name,
	getId: () => id,
	getState: () => (type ? { type } : undefined),
	getParent: () => parent,
});

const names = (navs: FakeNav[]) => navs.map((n) => n.name);

// The shape expo-router builds: its own JS-only "__root" stack around the
// app's root layout stack.
const expoRoot = nav("__root", "stack", undefined, "__root");

test("a root stack screen sets its own style, never expo-router's root", () => {
	const welcome = nav("welcome", "stack", expoRoot);
	assert.deepEqual(names(stackScreens(welcome)), ["welcome"]);
});

test("a tab screen sets the stack screens above the tabs", () => {
	const app = nav("(app)", "stack", expoRoot);
	const tabs = nav("(tabs)", "stack", app);
	const today = nav("index", "tab", tabs);
	assert.deepEqual(names(stackScreens(today)), ["(tabs)", "(app)"]);
});

test("a glass modal sets itself and the outermost screen under it", () => {
	const app = nav("(app)", "stack", expoRoot);
	const settings = nav("settings", "stack", app);
	assert.deepEqual(names(stackScreens(settings)), ["settings", "(app)"]);
});

test("no stack around: nothing to set", () => {
	assert.deepEqual(stackScreens(nav("tabs", "tab")), []);
	assert.deepEqual(stackScreens(expoRoot), []);
	assert.deepEqual(stackScreens(undefined), []);
});
