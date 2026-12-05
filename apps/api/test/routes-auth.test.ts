import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";

process.env.DOTWIRE_PRIVATE_KEY_PEM = generateKeyPairSync("slh-dsa-sha2-256s")
	.privateKey.export({ type: "pkcs8", format: "pem" })
	.toString();
process.env.DOTWIRE_URL ??= "http://localhost:1";
process.env.DOTWIRE_ISSUER ??= "test";
process.env.DOTWIRE_AUDIENCE ??= "test";
process.env.DOTWIRE_KEY_ID ??= "test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-00";
const { app } = await import("../src/app");

const PUBLIC = [
	/^\/api\/auth\//,
	/^\/api\/bank\/callback$/,
	/^\/api\/dotwire\//,
];

test("every /api route except sign-in, bank callback and webhooks never serves a signed-out request (401, or 400 when validation runs first)", async () => {
	const open: string[] = [];
	for (const r of app.routes) {
		if (r.method === "ALL" || PUBLIC.some((p) => p.test(r.path))) continue;
		const path = r.path.replace(/:\w+/g, "x").replace(/\*$/, "");
		const res = await app.request(path, {
			method: r.method,
			headers: { "content-type": "application/json" },
			body: r.method === "GET" ? undefined : "{}",
		});
		if (res.status !== 401 && res.status !== 400)
			open.push(`${r.method} ${r.path} -> ${res.status}`);
	}
	assert.deepEqual([...new Set(open)], []);
});
