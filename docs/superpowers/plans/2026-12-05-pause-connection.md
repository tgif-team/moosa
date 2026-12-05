# Pause connection (#21) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: start with `custom-implementation`, which wraps superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The MoosPause extension signs in to the user's Moosa account (bearer token), records every Pause outcome (including "Leave it" without a reason and Pauses made offline), lets a new user set goals from the popup, and the score stops rewarding "left" when the same thing was bought that day.

**Architecture:**
- **Server:** better-auth gets the `bearer` plugin and trusts a fixed `chrome-extension://<id>` origin. The id comes from a `key` in the manifest. The shared reflection contract allows an empty reason for `left`. The score's `consciousChoices` cancels "left" points against a matching later buy.
- **Extension:** the session lives in `chrome.storage.local`. `api/client.ts` stays the only file that talks to the server. A new `outbox.ts` queues reflections and replays them, driven by the background worker and `chrome.alarms`. The popup (`options.html`) grows sign-in, register and a finish-setup goals card.

**Tech Stack:**
- **Server:** Hono, better-auth 1.7.29 (`bearer` from `better-auth/plugins`), zod 4, drizzle.
- **Extension:** Chrome MV3, esbuild, plain TS DOM.
- **Tests:** `node:test` via `tsx`, and the existing extension e2e suite.

**Spec:** `docs/superpowers/specs/2026-12-05-pause-connection-design.md`. Read it; section numbers (§) below refer to it.

## Global Constraints

- No code comments anywhere, including JSDoc and `shortcut:` notes. Explanations go in the README or the PR.
- All extension network calls go through `apps/extension/src/api/client.ts`. Shop pages and the content script never touch the token.
- Signed out: zero network calls and nothing stored about a Pause. The Pause still shows with `FALLBACK_QUESTION` (`apps/extension/src/config.ts`).
- Never create transactions from the extension.
- No `NODE_ENV` gating in server config; production has no `NODE_ENV`.
- No new npm dependencies.
- Copy is kind and never accusing. Exact neutral score reason: `` `Came back for ${pretty(category)} later` ``, using the existing `pretty` in `choices.ts`.
- Outbox limits: items older than **7 days** are dropped, the cap is **50** items (oldest dropped), and the alarm runs every **5 minutes**.
- Session storage key: `session` = `{ token, email, name, apiBaseUrl }`. Outbox key: `outbox`. Both in `chrome.storage.local`.
- Lint: `pnpm biome check <changed files>` clean. Typecheck: `pnpm -r exec tsc --noEmit` clean for touched packages.
- API tests run from the repo root: `pnpm --filter @moosa/api exec tsx --env-file=../../.env --test <file>`. Extension unit tests run through the same `tsx`: `pnpm --filter @moosa/api exec tsx --test ../extension/test/<file>`. The extension has no test runner of its own; do not add one.
- **Git: work in place on `feat/21-pause-auth`. Never commit, stage, push or open a PR.** Every "Commit" step below means: stop, run `git status -s`, and list the task's changed files in the report. Reviewers diff the working tree against the files each task lists (`git diff -- <paths>`, plus untracked files).
- **Browser tests:** the existing Playwright e2e suite (`pnpm --filter @moosa/extension test:e2e`) may be run and updated, since Playwright is installed. If it can't launch a browser, skip it and say so; never install Playwright or browsers. New browser checks use `agent-browser`.

## Review Focus

1. **Server URL switched in the popup while signed in:** you're signed out, and queued Pauses for the old server survive. Test in Task 5 (`flush only sends items for the session's apiBaseUrl`) and Task 6 (manual).
2. **Token expired (401 mid-flush):** signed out, that server's queued items cleared, no retry loop. Test in Task 5.
3. **Leave it pressed twice on the same item, then bought once:** one +25 kept. Test in Task 3.
4. **Flush interrupted after the check was created but before the reflection was sent:** no duplicate check on the next flush. Test in Task 5 (`stores checkId before posting reflection`).
5. **Popup register with an email already in use, or a short password:** an inline readable error, no crash, nothing stored. Manual check in Task 6, using better-auth's error body `{ message, code }`.

---

### Task 1: Server trusts the extension and accepts bearer tokens

**Goal and rationale:** the extension authenticates with `Authorization: Bearer <token>`. better-auth rejects sign-in from origins it doesn't trust, with 403 `INVALID_ORIGIN`, even without cookies. This was observed against the deployed server for `exp://` before #43.

**Files:**
- Modify: `apps/api/src/auth.ts` (whole file, 11 lines).
- Modify: `apps/extension/static/manifest.json`: add `"key"`.
- Test: `apps/api/test/auth-origins.test.ts` (exists, 2 tests).
- Read: `apps/api/src/routes/purchase-check.ts:25-30` (`requireUser`) and `apps/api/src/routes/goals.ts:32-33` (`userId`). Both call `auth.api.getSession({ headers })`, so bearer works there with no route changes.

**Context and interactions:**
- Current `auth.ts`: `plugins: [expo()]`, `trustedOrigins: ["moosa://", "exp://"]`.
- better-auth matches a custom scheme by exact authority (`node_modules/better-auth/dist/auth/trusted-origins.mjs`, `matchesOriginPattern`). `chrome-extension://<32-char id>` must match exactly.
- The extension id is derived from the manifest `key` and is the same on every machine for unpacked loads.

**Interfaces:**
- Produces: `EXTENSION_ID: string`, a 32-character `a-p` string written as a literal in `auth.ts` (not exported unless the test needs it). Task 7's README cites the same id.
- Produces: the server accepts `Authorization: Bearer <token>` on every route, and sign-in/sign-up responses carry a `set-auth-token` header.

**Invariants and failure behavior:** `moosa://` and `exp://` stay trusted, and `https://evil.example` stays untrusted. The private key is never committed; it isn't needed for unpacked loading, so delete it after generating.

- [ ] **Step 1: Generate the key and id** (in the scratchpad, not the repo):
```bash
openssl genrsa 2048 > /tmp/mp-key.pem
openssl rsa -in /tmp/mp-key.pem -pubout -outform DER 2>/dev/null | base64 | tr -d '\n'
openssl rsa -in /tmp/mp-key.pem -pubout -outform DER 2>/dev/null | shasum -a 256 | head -c 32 | tr 0-9a-f a-p
rm /tmp/mp-key.pem
```
The first output goes into `manifest.json` as `"key"`. The second is `EXTENSION_ID`.

- [ ] **Step 2: Write the failing test.** Add to `auth-origins.test.ts`:
```ts
test("trusts the MoosPause extension origin only", async () => {
	const ctx = await auth.$context;
	assert.ok(ctx.isTrustedOrigin("chrome-extension://<EXTENSION_ID>"));
	assert.ok(!ctx.isTrustedOrigin("chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"));
});
```
- [ ] **Step 3: Run it.** `pnpm --filter @moosa/api exec tsx --env-file=../../.env --test test/auth-origins.test.ts`. Expected: the new test FAILS and the other 2 pass.
- [ ] **Step 4: Implement.** `auth.ts`: `plugins: [expo(), bearer()]` (import `bearer` from `"better-auth/plugins"`), and `trustedOrigins: ["moosa://", "exp://", "chrome-extension://<EXTENSION_ID>"]`.
- [ ] **Step 5: Verify the tests.** Same command, 3/3 pass.
- [ ] **Step 6: Verify against the real local API.** Needs the local DB (`pnpm db:up`) and the API running (`pnpm --filter @moosa/api dev`, port 3001). Use a throwaway email `mp-e2e-<timestamp>@example.com`.
```bash
curl -si -X POST localhost:3001/api/auth/sign-up/email -H 'content-type: application/json' -H 'origin: chrome-extension://<EXTENSION_ID>' --data '{"name":"Test","email":"mp-e2e-1@example.com","password":"longpassword1"}' | rg -i '^HTTP|set-auth-token'
curl -s -w ' [%{http_code}]\n' localhost:3001/api/goals -H "authorization: Bearer <token from header>"
```
  Expected: `HTTP/1.1 200` with a `set-auth-token:` header; then `[] [200]`. The same sign-up with `origin: chrome-extension://aaaa…` gives 403.
- [ ] **Step 7: Commit** (per the workspace rule): `auth.ts`, `manifest.json`, `auth-origins.test.ts`. Message: `trust moospause extension and accept bearer tokens`.

---

### Task 2: "Leave it" without a reason is a valid reflection

**Goal and rationale:** today `content.ts` drops a "Leave it" that has an empty reason, because `reflectionSchema.reason` needs at least 1 character. Leaving is the outcome that matters most (§2).

**Files:**
- Modify: `packages/shared/src/purchase-check.ts` (`reflectionSchema`).
- Test: `packages/shared/test/purchase-check.test.ts:66-75` (the existing test "reflectionSchema validates decision and reason").
- Read (no change expected): `storedReflectionSchema` (same file) reuses `reflectionSchema.shape.reason`. `PastReflection` in `apps/api/src/lib/pause/rules.ts:483` has no reason field. `lib/review/insight.ts` never sees Pause reasons. `score/choices.ts` doesn't read `reason`. So an empty string is safe for every server reader.

**Interfaces:**
- Produces: `reflectionSchema` accepts `{ reason: "", decision: "left" }` and `{ reason: "   ", decision: "left" }` (trimmed to `""`), and rejects a blank reason with `decision: "continued"` (issue path `["reason"]`). Max length stays 500. `reflectionSchema.shape.reason` must still exist: zod 4 keeps `.shape` after `.superRefine` (checked in a probe).
- Consumer: `POST /api/purchase-check/:id/reflection` (`routes/purchase-check.ts`) validates with `reflectionSchema` and stores `""` in `purchase_reflections.reason` (`text NOT NULL`, no migration).

- [ ] **Step 1: Update the test.** Replace the `reason: "   "` assertion with:
```ts
assert.equal(ok(reflectionSchema, { ...reflection, decision: "continued", reason: "   " }), false);
assert.equal(ok(reflectionSchema, { ...reflection, decision: "left", reason: "" }), true);
assert.equal(ok(reflectionSchema, { ...reflection, decision: "left", reason: "   " }), true);
assert.ok(reflectionSchema.shape.reason);
```
- [ ] **Step 2: Run it.** Find the shared test command in `packages/shared/package.json`, or use `pnpm --filter @moosa/api exec tsx --test ../../packages/shared/test/purchase-check.test.ts`. Expected: FAIL on the `left` + `""` line.
- [ ] **Step 3: Implement.** `reason: z.string().trim().max(500)`, plus `.superRefine` adding a `custom` issue at `["reason"]` ("Required") when `decision === "continued"` and the reason is empty.
- [ ] **Step 4: Verify.** The shared test passes. `pnpm -r exec tsc --noEmit` passes, since types that use `reflectionSchema.shape` must still compile. With the local API and a Task 1 token: create a check (`POST /api/purchase-check` with a minimal valid body), then `POST …/reflection {"checkId":…,"reason":"","decision":"left"}` returns **201**; with `"decision":"continued"` it returns **400**.
- [ ] **Step 5: Commit:** `allow leave-it reflections without a reason`.

---

### Task 3: Score: no "left" points when the same thing was bought that day

**Goal and rationale:** prevent "Leave it" then buying anyway from earning +25, silently (§8).

**Files:**
- Modify: `apps/api/src/lib/score/choices.ts`: the `day.reflections` loop in `consciousChoices`.
- Test: `apps/api/test/score/engine.test.ts`. Model the new tests on "leaving after a Pause is a clear plus" (around line 181), with the helpers `scenario`, `typicalDay`, `at`, `D`, `contributor` and `PAUSE_LEFT_POINTS` (export it in the test import if needed).
- Read: `apps/api/src/lib/score/days.ts:60-61` (`categoryKey`, not exported; export it) and `:165-187` (how continued reflections link to purchases: same category key, `Math.abs(p.amount - total) <= total * REFLECTION_AMOUNT_TOLERANCE`, `REFLECTION_AMOUNT_TOLERANCE = 0.15`).

**Context and interactions:** `day.reflections` holds all reflections that day, oldest first. `day.purchases` holds flexible purchases, and `p.reflection` is set when a continued reflection was linked. `consciousChoices` currently pushes `PAUSE_LEFT_POINTS` for every `left`.

**Interfaces:**
- Consumes: `DayData`, `ScoreReflection` (`types.ts`), `categoryKey` (export from `days.ts`), `REFLECTION_AMOUNT_TOLERANCE`.
- Produces: no new exports beyond `categoryKey`. `consciousChoices`'s signature is unchanged.

**Invariants and failure behavior** (each a test):
- A `left` is **cancelled** when there is an unused *canceller* with the same `categoryKey` and an amount within tolerance of the left's total. Cancellers are:
  - (a) a `continued` reflection with `reflectedAt` after the left's;
  - (b) a purchase in `day.purchases` with `p.reflection === null`, at **any time that day** (date-only CSV purchases sit at 12:00).
- **One-to-one:** each canceller cancels at most one left, the earliest unmatched one, in reflection order.
- A cancelled left pushes `{ points: 0, reason: \`Came back for ${pretty(r.category)} later\`, ids: [] }` instead of `PAUSE_LEFT_POINTS`. The purchase itself is scored as before.
- A `left` with `total: null` is never cancelled.
- Continued reflections and unrelated purchases behave exactly as before. The whole existing score suite must stay green.

- [ ] **Step 1: Write the failing tests:**
  - `"left then a matching buy the same day earns no left points"`: a left `delivery` 5600 at 18:00, plus `add(D, "20:30", 5600, "delivery", "Wolt")`. Assert the conscious-choices value is ≤ the same scenario without the reflection, and that `contributor(...).reason` contains `Came back for delivery later` (or the review has no `Left delivery` reason).
  - `"left then an unrelated buy keeps left points"`: the purchase is `groceries` 5600. Assert value ≥ `NEUTRAL + 20`.
  - `"left then continued on the same thing earns no left points"`: a left at 18:00 and a continued at 18:10, both `delivery` 5600, with no purchase. Assert the left's +25 is absent; compare to a scenario with only the continued reflection, values equal.
  - `"leaving twice then buying once keeps one left plus"`: two `delivery` 5600 lefts (18:00, 19:00) plus one matching purchase at 20:30. Assert `value(withTwoLefts) - value(samePurchaseNoReflections) === PAUSE_LEFT_POINTS`. The scenario must stay away from the 0/100 clamp; check that `value(samePurchaseNoReflections)` is between 20 and 70.
  - `"left with no total is never cancelled"`.
- [ ] **Step 2: Run them.** `pnpm --filter @moosa/api exec tsx --env-file=../../.env --test test/score/engine.test.ts`. Expected: the new cases FAIL and the existing ones pass.
- [ ] **Step 3: Implement** in `consciousChoices`: before the loop, build the canceller pools and match lefts in order. `choices.ts` stays the only logic file touched, besides exporting `categoryKey`.
- [ ] **Step 4: Verify.** `engine.test.ts` and `persona.test.ts` fully pass, and `pnpm --filter @moosa/api exec tsx --env-file=../../.env --test test/review/*.test.ts` passes.
- [ ] **Step 5: Commit:** `stop rewarding leave-it when the same thing was bought`.

---

### Task 4: Extension session and authenticated client

**Goal and rationale:** the extension holds a token and attaches it. A signed-out extension makes no network calls (§4, §5).

**Files:**
- Create: `apps/extension/src/session.ts`.
- Modify: `apps/extension/src/api/client.ts`, `apps/extension/src/settings.ts` (`DEFAULT_MOCK_MODE = false`).
- Test: `apps/extension/test/client.test.ts` (new). Stub `globalThis.chrome = { storage: { local: … , sync: … } }` with an in-memory map, and stub `globalThis.fetch`.
- Read: `client.ts` as a whole (`post`, the mock rules, `createPurchaseCheck`, `sendReflection`) and `background.ts` (callers).

**Interfaces** (Produces, used by Tasks 5 and 6):
```ts
// session.ts
export type Session = { token: string; email: string; name: string; apiBaseUrl: string };
export function getSession(): Promise<Session | null>;
export function saveSession(s: Session): Promise<void>;
export function clearSession(): Promise<void>;
export function lockStorage(): Promise<void>;

// api/client.ts
export class ApiError extends Error { status: number }
export function getAuthHeaders(): Promise<Record<string, string>>;
export function signIn(settings: Settings, email: string, password: string): Promise<Session>;
export function signUp(settings: Settings, name: string, email: string, password: string): Promise<Session>;
export function signOut(settings: Settings): Promise<void>;
export function getGoals(settings: Settings): Promise<Goal[]>;
export function draftGoals(settings: Settings, text: string): Promise<{ goals: CreateGoal[] } | { followUp: string }>;
export function saveGoal(settings: Settings, goal: CreateGoal): Promise<Goal>;
export function deleteGoal(settings: Settings, id: string): Promise<void>;
export function createPurchaseCheck(settings: Settings, body: PurchaseCheckRequest): Promise<PurchaseCheckResponse>;
export function sendReflection(settings: Settings, body: Reflection): Promise<void>;
```
- `lockStorage` calls `chrome.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" })` and swallows errors.
- `getAuthHeaders` returns `{ authorization: "Bearer " + token }` when a session exists **and** `session.apiBaseUrl === settings.apiBaseUrl`; otherwise `{}`. Read settings inside it, or pass them in; the coder chooses, and the signature may take `settings`.
- `Goal`/`CreateGoal` are type-only imports from `@moosa/shared`, re-exported in `api/types.ts` like the existing ones.

**Invariants and failure behavior:**
- `signIn`/`signUp` POST to `/api/auth/sign-in/email` and `/api/auth/sign-up/email`. The token comes from the `set-auth-token` response header, falling back to `json.token`. Save `{ token, email: json.user.email, name: json.user.name, apiBaseUrl: settings.apiBaseUrl }`. A non-OK response throws `ApiError(status, json.message ?? "…")`, so the popup can show `message`.
- `signOut`: best-effort `POST /api/auth/sign-out` with the auth header, then `clearSession()` **always**.
- Any authenticated call returning **401**: `clearSession()`, then throw `ApiError(401)`.
- `createPurchaseCheck` and `sendReflection`: in mock mode, unchanged. Otherwise, with no session for this `apiBaseUrl`, throw `ApiError(401, "signed out")` **without calling fetch**.
- `post`/new `get` keep `AbortSignal.timeout(API_TIMEOUT_MS)` and throw `ApiError(res.status)` on non-OK. Network errors and timeouts propagate as-is (not `ApiError`); Task 5 relies on this distinction.

- [ ] **Step 1: Write the failing tests** (`client.test.ts`):
  - signed out → `createPurchaseCheck` rejects and `fetch` is never called;
  - after `saveSession`, `createPurchaseCheck` sends `authorization: Bearer t1`;
  - a session for another `apiBaseUrl` → no header, rejects;
  - `signIn` stores the token from the `set-auth-token` header;
  - `signIn` falls back to `json.token`;
  - a 401 from `createPurchaseCheck` clears the session;
  - `signOut` clears the session even when fetch rejects;
  - mock mode never calls fetch.
- [ ] **Step 2: Run them.** `pnpm --filter @moosa/api exec tsx --test ../extension/test/client.test.ts`. Expected: FAIL (missing exports).
- [ ] **Step 3: Implement** `session.ts` and the client changes. Set `DEFAULT_MOCK_MODE = false`.
- [ ] **Step 4: Verify.** The tests pass; `pnpm --filter @moosa/extension build` succeeds; `cd apps/extension && pnpm exec tsc --noEmit` is clean; biome is clean.
- [ ] **Step 5: Commit:** `add extension session and bearer auth to the api client`.

---

### Task 5: Every Pause is recorded, offline ones later (outbox)

**Goal and rationale:** "Leave it" without a reason and fallback-question Pauses are recorded. Reflections that fail on network errors or 5xx are kept and replayed (§6).

**Files:**
- Create: `apps/extension/src/outbox.ts`.
- Modify: `apps/extension/src/background.ts`, `apps/extension/src/content.ts` (`pause()` at about lines 75-95), `apps/extension/src/messages.ts`, `apps/extension/static/manifest.json` (`"permissions": ["storage", "alarms"]`).
- Test: `apps/extension/test/outbox.test.ts` (new; same chrome/fetch stub approach as Task 4).

**Context:**
- `content.ts` `pause()` skips the reflection when there's no `checkId` (fallback) or no reason.
- `background.ts` handles `"reflection"` by calling `sendReflection` and doesn't catch failures.
- The overlay result is `{ decision, reason }` (`overlay.ts:15`).

**Interfaces:**
- Consumes (Task 4): `getSession`, `clearSession`, `createPurchaseCheck`, `sendReflection`, `ApiError`, `getSettings`.
- Message change (`messages.ts`): `{ type: "reflection"; body: PauseOutcome }`, where
```ts
export type PauseOutcome = { checkId?: string; check?: PurchaseCheckRequest; reason: string; decision: Decision };
```
- Produces (`outbox.ts`):
```ts
export type OutboxItem = { id: string; apiBaseUrl: string; check?: PurchaseCheckRequest; checkId?: string; reason: string; decision: Decision; createdAt: number };
export function recordOutcome(outcome: PauseOutcome): Promise<void>;
export function flushOutbox(): Promise<void>;
export const OUTBOX_MAX_ITEMS = 50;
export const OUTBOX_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const FLUSH_ALARM = "moospause-outbox";
```

**Invariants and failure behavior:**
- **`recordOutcome`:**
  - Signed out (no session for the current `apiBaseUrl`) or mock mode: do nothing.
  - With `checkId`: try `sendReflection`. On success, done. On `ApiError` 409/400/404, done (drop). On `ApiError` 401, the session was already cleared by the client, so drop. On network error, timeout or `ApiError` ≥500, enqueue.
  - Without `checkId` (fallback): enqueue immediately with `check`.
- **`flushOutbox`:**
  - Prune items older than 7 days.
  - Process only items whose `apiBaseUrl` equals the session's, oldest first, sequentially.
  - Missing `checkId`: call `createPurchaseCheck(item.check)`, then **persist `checkId` on the item before** posting the reflection.
  - Reflection 201 or 409: remove. 400/404: remove.
  - 401: remove **all** items for that `apiBaseUrl` and stop.
  - Network error or 5xx: keep, and stop this flush (server down).
  - A flush already running: return early (module-level promise guard).
- **Enqueue:** append; if the length is over 50, drop the oldest.
- **`background.ts`:**
  - On load: `lockStorage()`, `chrome.alarms.create(FLUSH_ALARM, { periodInMinutes: 5 })`, `flushOutbox()`.
  - `chrome.alarms.onAlarm` for that name calls `flushOutbox()`.
  - The `"reflection"` case calls `recordOutcome(message.body)`, then `flushOutbox()`.
  - After a successful `"purchase-check"`, call `flushOutbox()`.
- **`content.ts`:** always send the reflection message after the overlay closes. The body is `{ checkId: res?.checkId, check: res?.checkId ? undefined : context, reason: result.reason.slice(0, MAX_REASON_LENGTH), decision }`. Keep the existing `question.then` so the timing is unchanged. A tab closed mid-overlay sends nothing (abandoned Pause, inferred server-side).

- [ ] **Step 1: Write the failing tests:**
  - signed out → `recordOutcome` stores nothing and calls no fetch;
  - with checkId, a 201 → empty outbox;
  - with checkId and a network error → 1 item;
  - no checkId → 1 item with `check`;
  - flush creates the check then the reflection, with the order asserted from the fetch log;
  - flush where the reflection fetch fails after the check was created → the item now has `checkId`, and the next flush makes no second `/api/purchase-check` call;
  - a 409 removes the item;
  - a 401 clears that URL's items and keeps another URL's;
  - items older than 7 days are pruned;
  - a 51st item drops the oldest;
  - flush skips items for a different `apiBaseUrl`.
- [ ] **Step 2: Run them.** `pnpm --filter @moosa/api exec tsx --test ../extension/test/outbox.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `outbox.ts`, then wire `background.ts`, `content.ts`, `messages.ts` and the manifest.
- [ ] **Step 4: Verify.** The outbox and client tests pass; the extension build, tsc and biome are clean.
- [ ] **Step 5: Commit:** `record every pause and retry offline reflections`.

---

### Task 6: Popup: sign in, register, finish setting up

**Goal and rationale:** no phone needed. Register or sign in here; with no goals, a non-blocking card turns one sentence into goals (§7).

**Files:**
- Modify: `apps/extension/static/options.html`, `apps/extension/src/options.ts`, `apps/extension/static/options.css`.
- Read: `apps/api/src/routes/goals.ts`: `POST /draft` returns `{ goals: CreateGoal[] }` (1–3) or `{ followUp: string }`; `POST /` with a `CreateGoal` returns 201 with a `Goal`; `DELETE /:id` returns 204. Also `packages/shared/src/goal.ts` (goal shapes: `limit`, `swap`, `save_toward`; `originalWords` is always present and is a good display label).

**Interfaces:**
- Consumes (Task 4): `getSession`, `signIn`, `signUp`, `signOut`, `getGoals`, `draftGoals`, `saveGoal`, `deleteGoal`, `ApiError`, `getSettings`, `saveSettings`, `clearSession`.

**Behavior:**
- **Signed out:** an account section with email and password plus a "Sign in" button. A "Create an account" link toggles a name field and the button text to "Create account". Errors go in an `aria-live` line:
  - `ApiError.message` from better-auth for 4xx;
  - "Can't reach Moosa right now." for network errors.
- **Signed in:** "Signed in as {name} ({email})" plus a "Sign out" button. Then `getGoals()`:
  - **Empty:** a card titled "Finish setting up your profile" with a textarea labelled "What are you working towards right now?" and a "Set goals" button.
    - `followUp` → show the text, keep the box.
    - `goals` → `saveGoal` each in order, then render the list.
  - **Non-empty:** "Your goals", one row per goal showing `originalWords` with a remove button (`deleteGoal`, then re-render), plus a line: "You can edit these in the Moosa app."
- **Saving a different server URL:** `clearSession()` first, then the existing save flow, then re-render as signed out.
- **Demo mode** status copy is unchanged.
- **"What it saves" copy:** "Your one-sentence reason and your choice, also when you leave it, to your Moosa profile. Only while you're signed in. The decision is always yours."
- The overlay is not changed.

**Acceptance and verification:** there's no unit test (DOM glue). Verify manually against the local API with the unpacked `dist/` build in Chrome. Use `agent-browser` for screenshots; do not add Playwright scripts.
1. Register a new account → signed-in header, finish-setup card.
2. Enter "I want to stop ordering delivery so often" → 1–3 goals listed.
3. Remove one → the list updates.
4. Sign out → the form is back.
5. Sign in with a wrong password → readable error.
6. Register with the same email → readable error.
7. Switch the server URL → signed out.

- [ ] **Step 1: Implement** the HTML, TS and CSS.
- [ ] **Step 2: Verify:** build, tsc and biome are clean, then the 7 manual checks above, with screenshots saved under `apps/extension/docs/screenshots/` (`07-signin.png`, `08-finish-setup.png`).
- [ ] **Step 3: Commit:** `add sign-in, register and goal setup to the moospause popup`.

---

### Task 7: E2E suite, docs and end-to-end check

**Goal and rationale:** the existing extension e2e suite assumes no auth. Keep it green, cover the new paths, and document sign-in (§10).

**Files:**
- Modify: `apps/extension/tests/e2e.mjs` and `apps/extension/tests/serve-fixtures.mjs` (`serveFakeApi` already records `headers`).
- Modify: `apps/extension/README.md`, `docs/FEATURES_LATER.md` (routing log table and a tier entry).

**E2E changes** (existing suite, run with `pnpm --filter @moosa/extension test:e2e`):
- **Section 6, real API mode:** before it, seed a session from the worker: `chrome.storage.local.set({ session: { token: "t1", email: "e@x", name: "E", apiBaseUrl: "http://127.0.0.1:4600" } })`. Assert the purchase-check request has `headers.authorization === "Bearer t1"`.
- **New, signed out:** clear `session`, set `mockMode:false`, run a Pause on cart. Assert the fallback question, **zero** new requests to the fake API, and `chrome.storage.local.get("outbox")` empty.
- **New, Leave it without a reason** (signed in): Pause, click `.leave` with an empty textarea. Assert the reflection request has `decision:"left"` and `reason:""`.
- **Section 7, API down** (signed in for `:4601`): after Continue, assert the outbox has 1 item with `check`. Then set `apiBaseUrl` to `:4600`, **keeping the session for `:4601`**, and assert nothing was sent. Leave the full flush-on-recovery path to the unit tests.
- **Section 11, options:** `#mockMode` is now unchecked by default after the reset at section 9. Adjust the assertion to the actual state the suite sets, and assert the sign-in form is visible when signed out.

**Docs:**
- **README, new section "Signing in":** register or sign in in the popup; the token stays in extension storage, which shop pages can't read; what is sent and only while signed in; the offline outbox (7 days, 50 items); the next-day timestamp limit; replayed checks get a server-made question; the fixed extension id `<EXTENSION_ID>` and that a Web Store build needs its id added to `trustedOrigins`.
- **FEATURES_LATER routing log rows** (date `5 Dec`):
  - "Extension works without the phone: sign-in, register and goal setup in the popup" → Issue #21.
  - "Web view of the app inside the extension to mirror more features" → a tier entry (Tier 2), no issue yet.

**End-to-end check** (higher-capability tester), against the local API with the unpacked build in real Chrome (`agent-browser`):
1. Register in the popup and set goals.
2. On the fixture shop (`pnpm --filter @moosa/extension fixtures`, port 4599), Pause → Continue, then Pause → Leave it with an empty reason.
3. `curl localhost:3001/api/reflections?date=<today> -H "authorization: Bearer <token>"` shows both reflections, with `reason:""` on the left.
4. Stop the API, Pause → Leave it, start the API, wait for a flush (reopen the popup, or trigger the alarm by calling `flushOutbox` from the worker console) → a third reflection appears.
5. Sign out, then Pause: the DevTools network panel of the service worker shows no requests.
6. On a fixture page console, `typeof chrome.storage` is `undefined`. The page world has no extension storage.

- [ ] **Step 1: Update the e2e suite.** Run it; all checks PASS, with the count printed.
- [ ] **Step 2: Write the README and FEATURES_LATER changes.**
- [ ] **Step 3: Run the end-to-end check** above and record the results in the ledger.
- [ ] **Step 4: Run the full checks:** `pnpm -r exec tsc --noEmit`, `pnpm lint`, all API tests touched in Tasks 1–3, and the extension unit tests.
- [ ] **Step 5: Commit:** `cover extension sign-in in e2e and document it`.

---

## After all tasks (branch finishing, per repo rules)

- Feature branch `feat/21-pause-auth`. The PR goes to `main` and is never merged by us. The body says:
  - what's in it and what was verified;
  - the score change in `choices.ts` is Péter's area (ask him to review);
  - the shared `reflectionSchema` change affects `GET /api/reflections` consumers (#13): a reason can be `""` for `left`;
  - "shows on the phone" needs #13;
  - after merge, the deployed server needs the deploy run before the extension can sign in.
- Push, PR and issue close **only when the user explicitly says so** (user memory rule); otherwise give the commands.
