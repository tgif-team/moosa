import assert from "node:assert/strict";
import { test } from "node:test";
import { makeStatusBarHold, stackScreens } from "../lib/status-bar";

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

const holdRig = () => {
	const calls: string[] = [];
	return { calls, hold: makeStatusBarHold((style) => calls.push(style)) };
};

test("hold: set applies at once when nothing is held", () => {
	const { calls, hold } = holdRig();
	hold.set("dark");
	assert.deepEqual(calls, ["dark"]);
});

test("hold: holding applies its style and leaves the wanted one alone", () => {
	const { calls, hold } = holdRig();
	hold.set("dark");
	hold.hold("light");
	assert.deepEqual(calls, ["dark", "light"]);
	hold.release();
	assert.deepEqual(calls, ["dark", "light", "dark"]);
});

test("hold: set while held only remembers, the last one wins", () => {
	const { calls, hold } = holdRig();
	hold.hold("light");
	hold.set("dark");
	hold.set("light");
	hold.set("dark");
	assert.deepEqual(calls, ["light"]);
	hold.release();
	assert.deepEqual(calls, ["light", "dark"]);
});

test("hold: release with nothing wanted applies nothing", () => {
	const { calls, hold } = holdRig();
	hold.hold("light");
	hold.release();
	assert.deepEqual(calls, ["light"]);
});

test("hold: release when not held does nothing", () => {
	const { calls, hold } = holdRig();
	hold.set("dark");
	hold.release();
	hold.release();
	assert.deepEqual(calls, ["dark"]);
});

test("hold: after release, set applies directly again", () => {
	const { calls, hold } = holdRig();
	hold.hold("light");
	hold.set("dark");
	hold.release();
	hold.set("light");
	assert.deepEqual(calls, ["light", "dark", "light"]);
});
