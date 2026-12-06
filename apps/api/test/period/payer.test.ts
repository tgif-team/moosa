import assert from "node:assert/strict";
import { test } from "node:test";
import { nameKey, payerName } from "../../src/lib/period/load";

test("payerName drops the statement's words", () => {
	assert.equal(payerName("Payment From Nagy Anna"), "Nagy Anna");
	assert.equal(payerName("Transfer from ACME Kft"), "ACME Kft");
	assert.equal(payerName("Nagy Anna"), "Nagy Anna");
	assert.equal(payerName("Payment From "), "Payment From ");
});

test("nameKey is the same for the same person on both sides", () => {
	assert.equal(nameKey("Nagy Anna"), "nagyanna");
	assert.equal(nameKey("Kovács  Mária"), "kovacsmaria");
	assert.equal(
		nameKey(payerName("Payment From Nagy Anna")),
		nameKey("NAGY ANNA"),
	);
});
