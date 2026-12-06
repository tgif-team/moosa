// End-to-end check of the built extension (dist-test/) in real Chromium.
// Run: pnpm --filter @moosa/extension test:e2e   (HEADED=1 to watch)
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { serveFakeApi, serveFixtures } from "./serve-fixtures.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const extPath = join(here, "..", "dist-test");
const shots = join(here, "..", "docs", "screenshots");
const BREATH = 6000;

const results = [];
function check(name, ok, evidence = "") {
	results.push({ name, ok: Boolean(ok), evidence });
	console.log(
		`${ok ? "PASS" : "FAIL"}  ${name}${evidence ? `  (${evidence})` : ""}`,
	);
}

const origin = (server) => `http://127.0.0.1:${server.address().port}`;
const fixtures = await serveFixtures(0);
const api = await serveFakeApi(0);
const slowApi = await serveFakeApi(0, { delayMs: 10000 });
const downApi = await serveFakeApi(0);
const SITE = origin(fixtures);
const SHOP = `${SITE}/shop`;
const API = origin(api.server);
const SLOW_API = origin(slowApi.server);
const DOWN_API = origin(downApi.server);
downApi.server.close();
const profile = mkdtempSync(join(tmpdir(), "moospause-e2e-"));

const context = await chromium.launchPersistentContext(profile, {
	...(process.env.CHROME_PATH
		? { executablePath: process.env.CHROME_PATH }
		: { channel: "chromium" }),
	headless: !process.env.HEADED,
	viewport: { width: 1280, height: 820 },
	args: [
		`--disable-extensions-except=${extPath}`,
		`--load-extension=${extPath}`,
	],
});

try {
	let [worker] = context.serviceWorkers();
	worker ??= await context.waitForEvent("serviceworker");
	const extId = new URL(worker.url()).host;
	check("extension loads (service worker running)", extId, extId);

	const setSettings = (s) =>
		worker.evaluate((v) => chrome.storage.sync.set(v), s);
	const overlay = (page) => page.locator("moospause-overlay");
	const inOverlay = (page, sel) => overlay(page).locator(sel);
	const overlayCount = (page) => overlay(page).count();
	async function newPage(url) {
		const page = await context.newPage();
		await page.goto(url);
		return page;
	}

	await setSettings({ mockMode: true });

	// 1. Add to cart never triggers.
	let page = await newPage(`${SHOP}/en/product.html`);
	await page.getByRole("button", { name: "Add to cart" }).click();
	await page.waitForTimeout(800);
	check(
		"'Add to cart' does not trigger the pause",
		(await overlayCount(page)) === 0 &&
			(await page.locator("#badge").textContent()) === "1",
		"no overlay, shop's own handler ran (badge = 1)",
	);

	// 2. Buy now -> overlay, breathing, Continue locked.
	await page.getByRole("button", { name: "Buy now" }).click();
	await overlay(page).waitFor({ state: "attached", timeout: 2000 });
	check("'Buy now' shows the overlay", true);
	check(
		"URL unchanged while paused",
		page.url().endsWith("/en/product.html"),
		page.url(),
	);
	check(
		"Continue disabled during breathing",
		await inOverlay(page, ".continue").isDisabled(),
	);
	await page.waitForTimeout(1500);
	await page.screenshot({ path: join(shots, "01-breathing.png") });
	check(
		"Continue still disabled mid-breath",
		await inOverlay(page, ".continue").isDisabled(),
	);
	await inOverlay(page, ".question").waitFor({
		state: "visible",
		timeout: BREATH + 2000,
	});
	const q1 = await inOverlay(page, ".question").textContent();
	const pill1 = await inOverlay(page, ".pill").textContent();
	check(
		"aligned question shown after breath (mock)",
		/nice pick/i.test(q1),
		`"${q1}" / pill "${pill1}"`,
	);
	check(
		"Continue disabled with empty reason",
		await inOverlay(page, ".continue").isDisabled(),
	);
	const focusedTag = await page.evaluate(
		() =>
			document.querySelector("moospause-overlay")?.shadowRoot?.activeElement
				?.localName,
	);
	check(
		"reason field gets focus after breath",
		focusedTag === "textarea",
		focusedTag,
	);
	await inOverlay(page, "textarea").fill("short");
	await inOverlay(page, "textarea").press("Enter");
	check(
		"reason under 8 characters keeps Continue disabled (Enter does nothing)",
		(await inOverlay(page, ".continue").isDisabled()) &&
			(await overlayCount(page)) === 1,
		await inOverlay(page, ".hint").textContent(),
	);
	await inOverlay(page, "textarea").fill("Restocking for my morning training.");
	await page.waitForTimeout(300); // let the button transition finish
	await page.screenshot({ path: join(shots, "02-question-aligned.png") });
	check(
		"Continue enabled with a real sentence",
		await inOverlay(page, ".continue").isEnabled(),
	);

	// Focus trap: Tab cycles inside the overlay.
	const seen = new Set();
	for (let i = 0; i < 6; i++) {
		await page.keyboard.press("Tab");
		seen.add(
			await page.evaluate(() => {
				const root = document.querySelector("moospause-overlay")?.shadowRoot;
				const a = root?.activeElement;
				return document.activeElement?.localName === "moospause-overlay" && a
					? a.className || a.localName
					: `OUTSIDE:${document.activeElement?.localName}`;
			}),
		);
	}
	check(
		"focus trap keeps Tab inside the overlay",
		[...seen].every((s) => !s.startsWith("OUTSIDE")),
		[...seen].join(", "),
	);

	await Promise.all([
		page.waitForURL(/checkout\.html\?buy=whey-1kg/, { timeout: 4000 }),
		inOverlay(page, ".continue").click(),
	]);
	check("Continue replays the form submit to checkout", true, page.url());

	// 3. No double-fire within the same checkout (cooldown).
	await Promise.all([
		page.waitForURL(/thanks\.html/, { timeout: 4000 }),
		page.getByRole("button", { name: "Place order" }).click(),
	]);
	check(
		"'Place order' right after Continue is not paused again (cooldown)",
		true,
		page.url(),
	);
	await page.close();

	// 4. HU shop, off-goal, Leave it.
	page = await newPage(`${SHOP}/hu/termek.html`);
	await page.getByRole("button", { name: "Kosárba" }).click();
	await page.waitForTimeout(500);
	check("HU 'Kosárba' does not trigger", (await overlayCount(page)) === 0);
	await Promise.all([
		page.waitForURL(/kosar\.html/),
		page.getByRole("link", { name: "Kosárhoz" }).click(),
	]);
	check(
		"HU 'Kosárhoz' (view basket) does not trigger",
		(await overlayCount(page)) === 0,
		page.url(),
	);
	await page.getByRole("link", { name: "Szállítás és fizetés" }).hover();
	await page.getByRole("link", { name: "Tovább a pénztárhoz" }).click();
	await overlay(page).waitFor({ state: "attached", timeout: 2000 });
	check(
		"HU 'Tovább a pénztárhoz' shows the overlay",
		page.url().endsWith("/hu/kosar.html"),
		page.url(),
	);
	await inOverlay(page, ".question").waitFor({
		state: "visible",
		timeout: BREATH + 2000,
	});
	const q2 = await inOverlay(page, ".question").textContent();
	const pill2 = await inOverlay(page, ".pill").textContent();
	const item2 = await inOverlay(page, ".item").textContent();
	check(
		"off-goal question for a couch (mock)",
		/want this right now/i.test(q2),
		`"${q2}" / pill "${pill2}" / item "${item2}"`,
	);
	await inOverlay(page, "textarea").fill(
		"Our old one broke, but I could wait.",
	);
	await page.waitForTimeout(300);
	await page.screenshot({ path: join(shots, "03-question-off-goal.png") });
	await page.keyboard.press("Escape");
	await page.waitForTimeout(400);
	const doneText = await inOverlay(page, ".done").textContent();
	await page.screenshot({ path: join(shots, "04-leave-confirmation.png") });
	check(
		"Esc = Leave it, kind confirmation shown",
		/Leaving it for now/.test(doneText),
		doneText.replace(/\s+/g, " ").trim(),
	);
	await page.waitForTimeout(3200);
	check(
		"after Leave it: overlay gone, still on the basket",
		(await overlayCount(page)) === 0 && page.url().endsWith("/hu/kosar.html"),
		page.url(),
	);
	await page.getByRole("link", { name: "Tovább a pénztárhoz" }).click();
	await overlay(page).waitFor({ state: "attached", timeout: 2000 });
	check(
		"clicking checkout again after Leave it pauses again (no cooldown on leave)",
		true,
	);
	await inOverlay(page, ".leave").click();
	await page.waitForTimeout(300);
	check(
		"'Leave it' button works during breathing",
		/Leaving it/.test(await inOverlay(page, ".done").textContent()),
	);
	await page.close();

	// 5. Non-shop page.
	page = await newPage(`${SITE}/blog.html`);
	await page.getByRole("button", { name: "Buy now" }).click();
	await page.waitForTimeout(800);
	check(
		"non-shop page: 'Buy now' is not paused",
		(await overlayCount(page)) === 0 &&
			(await page.locator("#clicked").isVisible()),
		"page handler ran normally",
	);
	await page.close();

	// 6. Real API mode against a recording fake server.
	await setSettings({ mockMode: false, apiBaseUrl: API });
	const setLocal = (v) =>
		worker.evaluate((x) => chrome.storage.local.set(x), v);
	const getLocal = (k) =>
		worker.evaluate(
			async (key) => (await chrome.storage.local.get(key))[key],
			k,
		);
	const sessionFor = (apiBaseUrl) => ({
		session: { token: "t1", email: "e@x", name: "E", apiBaseUrl },
	});
	await setLocal(sessionFor(API));
	page = await newPage(`${SHOP}/en/cart.html`);
	await page.getByRole("button", { name: "Proceed to checkout" }).click();
	await inOverlay(page, ".question").waitFor({
		state: "visible",
		timeout: BREATH + 2000,
	});
	const q3 = await inOverlay(page, ".question").textContent();
	check(
		"server question is used when mock mode is off",
		q3.startsWith("From the server"),
		q3,
	);
	await inOverlay(page, "textarea").fill(
		"Running low before my next training block.",
	);
	await Promise.all([
		page.waitForURL(/checkout\.html/),
		inOverlay(page, ".continue").click(),
	]);
	check(
		"Continue replays a JS-driven button (cart -> checkout)",
		true,
		page.url(),
	);
	await page.waitForTimeout(500);
	const pc = api.requests.find((r) => r.url === "/api/purchase-check");
	const rf = api.requests.find((r) => r.url.endsWith("/reflection"));
	check(
		"purchase-check body has only the contract fields",
		pc &&
			JSON.stringify(Object.keys(pc.body).sort()) ===
				JSON.stringify(["items", "pageTitle", "site", "total"]) &&
			pc.body.items.every(
				(i) =>
					JSON.stringify(Object.keys(i).sort()) === '["name","price"]' &&
					(i.price === null ||
						(/^\d+(\.\d+)?$/.test(i.price.amount) &&
							/^[A-Z]{3}$/.test(i.price.currency))),
			),
		JSON.stringify(pc?.body),
	);
	check(
		"cart items and total extracted as Money",
		JSON.stringify(pc?.body.items) ===
			JSON.stringify([
				{
					name: "Whey Protein 1 kg, Vanilla",
					price: { amount: "24.90", currency: "EUR" },
				},
				{ name: "Shaker bottle", price: { amount: "6.50", currency: "EUR" } },
			]) &&
			JSON.stringify(pc.body.total) ===
				JSON.stringify({ amount: "37.90", currency: "EUR" }),
	);
	const checkId = api.lastCheckId();
	check(
		"reflection sent with checkId + reason + decision",
		rf?.url === `/api/purchase-check/${checkId}/reflection` &&
			JSON.stringify(Object.keys(rf.body).sort()) ===
				'["checkId","decision","reason"]' &&
			rf.body.checkId === checkId &&
			rf.body.decision === "continued" &&
			rf.body.reason.startsWith("Running low"),
		`${rf?.url} ${JSON.stringify(rf?.body)}`,
	);
	check(
		"signed in: purchase-check carries the bearer token",
		pc?.headers.authorization === "Bearer t1",
		pc?.headers.authorization,
	);
	await page.close();

	page = await newPage(`${SHOP}/en/cart.html`);
	await page.getByRole("button", { name: "Proceed to checkout" }).click();
	await inOverlay(page, ".question").waitFor({
		state: "visible",
		timeout: BREATH + 2000,
	});
	const leftCheckId = api.lastCheckId();
	await inOverlay(page, ".leave").click();
	await page.waitForTimeout(800);
	const left = api.requests.find(
		(r) => r.url === `/api/purchase-check/${leftCheckId}/reflection`,
	);
	check(
		"Leave it with an empty reason sends decision left and reason ''",
		left?.body.decision === "left" && left.body.reason === "",
		JSON.stringify(left?.body),
	);

	page = await newPage(`${SHOP}/en/cart-unpriced.html`);
	await page.getByRole("button", { name: "Proceed to checkout" }).click();
	await inOverlay(page, ".question").waitFor({
		state: "visible",
		timeout: BREATH + 2000,
	});
	const unpriced = api.requests.findLast(
		(r) => r.url === "/api/purchase-check",
	);
	check(
		"no shown total and an item without a price: total stays null",
		unpriced?.body.items.length === 2 && unpriced.body.total === null,
		JSON.stringify(unpriced?.body),
	);
	await inOverlay(page, ".leave").click();
	await page.close();
	await page.close();

	await worker.evaluate(() =>
		chrome.storage.local.remove(["session", "outbox"]),
	);
	const before = api.requests.length;
	page = await newPage(`${SHOP}/en/cart.html`);
	await page.getByRole("button", { name: "Proceed to checkout" }).click();
	await inOverlay(page, ".question").waitFor({
		state: "visible",
		timeout: BREATH + 2000,
	});
	const qOut = await inOverlay(page, ".question").textContent();
	await inOverlay(page, ".leave").click();
	await page.waitForTimeout(800);
	check(
		"signed out: fallback question, zero API requests, empty outbox",
		qOut === "Is this something you really want right now?" &&
			api.requests.length === before &&
			!(await getLocal("outbox"))?.length,
		`"${qOut}", new requests ${api.requests.length - before}`,
	);
	await page.close();

	// 7. API down -> fallback question, no error.
	await setSettings({ apiBaseUrl: DOWN_API });
	await setLocal(sessionFor(DOWN_API));
	page = await newPage(`${SHOP}/en/product.html`);
	await page.getByRole("button", { name: "Buy now" }).click();
	await inOverlay(page, ".question").waitFor({
		state: "visible",
		timeout: BREATH + 2000,
	});
	const q4 = await inOverlay(page, ".question").textContent();
	check(
		"API down: built-in fallback question, no error",
		q4 === "Is this something you really want right now?",
		q4,
	);
	await inOverlay(page, "textarea").fill("I need it for the weekend.");
	await Promise.all([
		page.waitForURL(/checkout\.html/),
		inOverlay(page, ".continue").click(),
	]);
	check("API down: Continue still works", true, page.url());
	await page.waitForTimeout(500);
	const queued = await getLocal("outbox");
	check(
		"API down: outcome queued in the outbox with its check",
		queued?.length === 1 && Boolean(queued[0].check),
		JSON.stringify(queued?.map((i) => ({ d: i.decision, c: !!i.check }))),
	);
	const sentBefore = api.requests.length;
	await setSettings({ apiBaseUrl: API });
	await page.waitForTimeout(800);
	check(
		"session for another server: outbox not sent",
		api.requests.length === sentBefore,
		`${api.requests.length - sentBefore} new requests`,
	);
	await page.close();

	// 8. API slower than 8 s -> fallback.
	await setSettings({ apiBaseUrl: SLOW_API });
	await setLocal(sessionFor(SLOW_API));
	page = await newPage(`${SHOP}/en/product.html`);
	const t0 = Date.now();
	await page.getByRole("button", { name: "Buy now" }).click();
	await inOverlay(page, ".question").waitFor({
		state: "visible",
		timeout: BREATH + 5000,
	});
	const q5 = await inOverlay(page, ".question").textContent();
	check(
		"slow API (10 s): fallback question once the 8 s limit passes",
		q5 === "Is this something you really want right now?" &&
			slowApi.requests.length > 0 &&
			Date.now() - t0 < 10000,
		`${Date.now() - t0} ms, "${q5}"`,
	);
	check(
		"product page Buy now: item price sent as the total",
		JSON.stringify(slowApi.requests[0]?.body.total) ===
			JSON.stringify({ amount: "24.90", currency: "EUR" }),
		JSON.stringify(slowApi.requests[0]?.body),
	);
	await inOverlay(page, ".leave").click();
	await page.close();

	// 9. Small viewport + reduced motion.
	await setSettings({ mockMode: true, apiBaseUrl: "http://localhost:3001" });
	page = await context.newPage();
	await page.setViewportSize({ width: 360, height: 700 });
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.goto(`${SHOP}/en/product.html`);
	await page.getByRole("button", { name: "Buy now" }).click();
	await overlay(page).waitFor({ state: "attached" });
	const anim = await page.evaluate(() => {
		const orb = document
			.querySelector("moospause-overlay")
			?.shadowRoot?.querySelector(".orb");
		return orb ? getComputedStyle(orb).animationName : null;
	});
	check("reduced motion: orb glows instead of scaling", anim === "glow", anim);
	check(
		"reduced motion: Continue still locked during the pause",
		await inOverlay(page, ".continue").isDisabled(),
	);
	await inOverlay(page, ".question").waitFor({
		state: "visible",
		timeout: BREATH + 2000,
	});
	await inOverlay(page, "textarea").fill("Restocking for my morning training.");
	const box = await inOverlay(page, ".card").boundingBox();
	await page.screenshot({ path: join(shots, "06-small-viewport.png") });
	check(
		"small viewport (360 px): card fits",
		box && box.x >= 0 && box.x + box.width <= 360,
		JSON.stringify(box),
	);
	await page.close();

	// 10. Turned off.
	await setSettings({ enabled: false });
	page = await newPage(`${SHOP}/en/product.html`);
	await Promise.all([
		page.waitForURL(/checkout\.html/),
		page.getByRole("button", { name: "Buy now" }).click(),
	]);
	check(
		"switched off: no pause, checkout proceeds",
		(await overlayCount(page)) === 0,
	);
	await page.close();
	await setSettings({ enabled: true });

	// 11. Options page.
	page = await context.newPage();
	await page.setViewportSize({ width: 400, height: 640 });
	await setSettings({ mockMode: false, apiBaseUrl: API });
	await worker.evaluate(() => chrome.storage.local.remove("session"));
	await page.goto(`chrome-extension://${extId}/options.html`);
	await page.waitForTimeout(300);
	await page.screenshot({
		path: join(shots, "05-options.png"),
		fullPage: true,
	});
	check(
		"options page shows settings",
		(await page.locator("#enabled").isChecked()) &&
			!(await page.locator("#mockMode").isChecked()),
	);
	check(
		"options page shows the sign-in form when signed out",
		(await page.locator("#auth-form").isVisible()) &&
			(await page.locator("#signed-in").isHidden()),
	);
	await page.close();
} catch (error) {
	check(
		"script finished without exceptions",
		false,
		String(error).split("\n")[0],
	);
} finally {
	await context.close();
	fixtures.close();
	api.server.close();
	slowApi.server.close();
	rmSync(profile, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(
	`\n${results.length - failed.length}/${results.length} checks passed`,
);
process.exit(failed.length ? 1 : 0);
