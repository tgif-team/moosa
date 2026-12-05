// Run from the repo root:
//   pnpm --filter @moosa/api exec tsx --env-file=../../.env --test test/auth-origins.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { auth } from "../src/auth";

test("trusts the app scheme and Expo Go dev origins", async () => {
	const ctx = await auth.$context;
	assert.ok(ctx.isTrustedOrigin("moosa://"));
	assert.ok(ctx.isTrustedOrigin("exp://172.20.10.2:8081"));
	assert.ok(ctx.isTrustedOrigin("exp://192.168.1.5:8081"));
});

test("does not trust random web origins", async () => {
	const ctx = await auth.$context;
	assert.ok(!ctx.isTrustedOrigin("https://evil.example"));
});

test("trusts the MoosPause extension origin only", async () => {
	const ctx = await auth.$context;
	assert.ok(
		ctx.isTrustedOrigin("chrome-extension://hlgmmndcjegkkmlldpcoajglcikjoekn"),
	);
	assert.ok(
		!ctx.isTrustedOrigin("chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"),
	);
});
