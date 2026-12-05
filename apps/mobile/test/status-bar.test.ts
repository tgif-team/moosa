import assert from "node:assert/strict";
import { test } from "node:test";
import { nearestStack } from "../lib/status-bar";

type FakeNav = {
	name: string;
	getState(): { type?: string } | undefined;
	getParent(): FakeNav | undefined;
};

const nav = (name: string, type?: string, parent?: FakeNav): FakeNav => ({
	name,
	getState: () => (type ? { type } : undefined),
	getParent: () => parent,
});

test("a stack screen sets its own status bar style", () => {
	const stack = nav("app", "stack");
	assert.equal(nearestStack(stack)?.name, "app");
});

test("a tab screen hands the style to the stack above the tabs", () => {
	const app = nav("app", "stack", nav("root", "stack"));
	const tabs = nav("tabs", "tab", app);
	assert.equal(nearestStack(tabs)?.name, "app");
});

test("no stack above: nothing to set", () => {
	assert.equal(nearestStack(nav("tabs", "tab")), undefined);
	assert.equal(nearestStack(undefined), undefined);
});
