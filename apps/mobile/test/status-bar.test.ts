import assert from "node:assert/strict";
import { test } from "node:test";
import { outermostStack } from "../lib/status-bar";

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

test("a screen of the root stack sets its own status bar style", () => {
	const root = nav("root", "stack");
	assert.equal(outermostStack(root)?.name, "root");
});

test("a tab screen hands the style to the outermost stack", () => {
	const app = nav("app", "stack", nav("root", "stack"));
	const tabs = nav("tabs", "tab", app);
	assert.equal(outermostStack(tabs)?.name, "root");
});

test("a glass modal sets the same screen as the one under it", () => {
	const root = nav("root", "stack");
	const modal = nav("settings", "stack", root);
	const tabs = nav("tabs", "tab", nav("app", "stack", root));
	assert.equal(outermostStack(modal)?.name, "root");
	assert.equal(outermostStack(tabs)?.name, "root");
});

test("no stack above: nothing to set", () => {
	assert.equal(outermostStack(nav("tabs", "tab")), undefined);
	assert.equal(outermostStack(undefined), undefined);
});
