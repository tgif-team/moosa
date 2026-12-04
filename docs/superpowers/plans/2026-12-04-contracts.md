# Contracts (issue #1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use custom-implementation (wraps superpowers:subagent-driven-development) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add zod schemas and inferred types for money/ids/dates, transaction, context snapshot, goal, daily score and purchase check to `@moosa/shared`.

**Architecture:** One file per feature in `packages/shared/src/`, each re-exported from `index.ts`. Schemas describe JSON wire shapes (strings for money, ids and times). Shared helpers live in `common.ts`; every other file imports from it. Tests use Node's built-in test runner, one file per feature in `packages/shared/test/`, run through the `tsx` that `@moosa/api` already has.

**Tech Stack:** TypeScript 7, zod 4.6.7 (already installed), `node:test` + `node:assert/strict` on Node 26, `tsx` from `@moosa/api` devDependencies, biome.

**Spec:** `docs/superpowers/specs/2026-12-04-contracts-design.md` (read it before starting any task; its tables are authoritative for field names and types).

## Global Constraints

- No new dependencies. zod is imported as `import { z } from "zod";` (as in `packages/shared/src/post.ts`).
- Naming follows the repo: `fooSchema` for the schema, `Foo` for `z.infer<typeof fooSchema>`, `createFooSchema` / `CreateFoo` for the variant without `id` (pattern: `createPostSchema` / `CreatePost` in `post.ts`).
- Relative imports are extensionless (`from "./common"`), matching `index.ts`.
- No code comments anywhere (user rule).
- Formatting: tabs, biome. `pnpm biome check packages/shared` must pass.
- Do not touch `chat.ts`, `post.ts`, any app, or `packages/db`.
- Never use `.transform()` in these schemas; it makes `z.toJSONSchema` throw. Use `.overwrite()` / `.toLowerCase()` / `.trim()` instead.
- `z.guid()` for ids, never `z.uuid()` (rejects seed ids like `00000000-0000-0000-0000-000000000001`).
- `z.iso.datetime()` with default options (UTC `Z` only, offsets rejected). `z.iso.date()` for `YYYY-MM-DD`.
- Nullable (`.nullable()`), never `.optional()`, for fields an LLM may fill.
- Tests live in `packages/shared/test/` (outside the tsconfig `include: ["src"]`, so `node:test` types are not needed by `tsc`). Run a test file from the repo root with:
  `pnpm --filter @moosa/api exec tsx --test ../../packages/shared/test/<name>.test.ts`
  Tests import from `"../src/index.ts"`.
- Git: do **not** commit or push. Leave every change uncommitted (the user commits). Each task's last step lists the files it touched instead.

## Review Focus

1. A producer sends a JS `Date` or a `+01:00` timestamp instead of `toISOString()` output: must be rejected, so lanes catch it in their first request. Pinned in Task 1.
2. Money sent as a JS number (`3490`) or lowercase currency (`"huf"`): must be rejected; `"3490"` and `"3490.50"` accepted, `"-5"` and `"3,490"` rejected. Pinned in Task 1.
3. The LLM returns a category with odd casing/spacing (`"  Fast Food "`): must normalize to `"fast_food"`, not be rejected; an empty string is rejected. Pinned in Task 2.
4. The LLM returns 0 or 4 goals, or a `limit` without `cap`: must be rejected. Pinned in Task 4.
5. LLM-facing schemas (`goalDraftsSchema`, `dailyScoreSchema`, `categorySchema`) must convert with `z.toJSONSchema` without throwing. Pinned in Tasks 2, 4, 5.

---

### Task 1: Common helpers (`common.ts`)

**Goal and rationale:** One home for the id, time, date, currency, decimal and money schemas that every other contract uses, so formats can't drift between files.

**Files:**
- Create: `packages/shared/src/common.ts`
- Modify: `packages/shared/src/index.ts` (add `export * from "./common";`)
- Test: `packages/shared/test/common.test.ts`
- Read: `packages/shared/src/post.ts` (pattern), spec section "`common.ts`".

**Context and interactions:** Nothing exists yet. Every later task imports these. `index.ts` currently re-exports `./chat` and `./post`; keep those lines.

**Interfaces:**
- Produces (all exported from `common.ts`): `idSchema`, `dateTimeSchema`, `dateSchema`, `currencySchema`, `decimalSchema`, `moneySchema`, type `Money`.

**Invariants and failure behavior:**
- `idSchema = z.guid()`; `dateTimeSchema = z.iso.datetime()`; `dateSchema = z.iso.date()`.
- `currencySchema = z.string().regex(/^[A-Z]{3}$/)`.
- `decimalSchema = z.string().regex(/^\d+(\.\d+)?$/)` (non-negative, no sign, no thousands separator, no exponent).
- `moneySchema = z.object({ amount: decimalSchema, currency: currencySchema })`; `Money = z.infer<typeof moneySchema>`.

- [ ] **Step 1: Write the failing test** `packages/shared/test/common.test.ts`

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { dateSchema, dateTimeSchema, idSchema, moneySchema } from "../src/index.ts";

const ok = (s: { safeParse: (v: unknown) => { success: boolean } }, v: unknown) => s.safeParse(v).success;

test("idSchema accepts guid-shaped seed ids", () => {
	assert.equal(ok(idSchema, "00000000-0000-0000-0000-000000000001"), true);
	assert.equal(ok(idSchema, "not-a-guid"), false);
});

test("dateTimeSchema accepts UTC Z only", () => {
	assert.equal(ok(dateTimeSchema, "2026-12-04T20:00:00Z"), true);
	assert.equal(ok(dateTimeSchema, "2026-12-04T20:00:00.123Z"), true);
	assert.equal(ok(dateTimeSchema, "2026-12-04T21:00:00+01:00"), false);
	assert.equal(ok(dateTimeSchema, new Date()), false);
});

test("dateSchema accepts YYYY-MM-DD", () => {
	assert.equal(ok(dateSchema, "2026-12-04"), true);
	assert.equal(ok(dateSchema, "2026-13-04"), false);
});

test("moneySchema takes decimal strings and ISO currency", () => {
	assert.equal(ok(moneySchema, { amount: "3490", currency: "HUF" }), true);
	assert.equal(ok(moneySchema, { amount: "3490.50", currency: "EUR" }), true);
	assert.equal(ok(moneySchema, { amount: 3490, currency: "HUF" }), false);
	assert.equal(ok(moneySchema, { amount: "-5", currency: "HUF" }), false);
	assert.equal(ok(moneySchema, { amount: "3,490", currency: "HUF" }), false);
	assert.equal(ok(moneySchema, { amount: "3490", currency: "huf" }), false);
});
```

- [ ] **Step 2: Run it**

Run (repo root): `pnpm --filter @moosa/api exec tsx --test ../../packages/shared/test/common.test.ts`
Expected: FAIL (the imports don't exist yet).

- [ ] **Step 3: Implement** `common.ts` with the six exports and type above, and add `export * from "./common";` to `index.ts`.

- [ ] **Step 4: Verify**

Run the test command again: all 4 tests pass. Then `pnpm typecheck` and `pnpm biome check packages/shared`: both clean.

- [ ] **Step 5: Leave uncommitted.** Touched: `packages/shared/src/common.ts`, `packages/shared/src/index.ts`, `packages/shared/test/common.test.ts`.

---

### Task 2: Transaction (`transaction.ts`)

**Goal and rationale:** The shape every purchase travels in (seed #3, injector/API #4, mobile #13/#14). Category is free text with presets as guidance, normalized so LLM drift collapses onto the presets.

**Files:**
- Create: `packages/shared/src/transaction.ts`
- Modify: `packages/shared/src/index.ts` (add `export * from "./transaction";`)
- Test: `packages/shared/test/transaction.test.ts`
- Read: spec section "`transaction.ts`".

**Context and interactions:** #2 mirrors these field names as DB columns (`money` becomes `amount` numeric + `currency`), #4 returns values typed as `Transaction`. Original money is never converted; conversion is an API concern.

**Interfaces:**
- Consumes (Task 1): `idSchema`, `dateTimeSchema`, `moneySchema`.
- Produces: `CATEGORY_PRESETS`, type `Category`, `categorySchema`, `transactionSourceSchema`, `transactionSchema`, type `Transaction`, `createTransactionSchema`, type `CreateTransaction`.

**Invariants and failure behavior:**
- `CATEGORY_PRESETS = ["fast_food", "delivery", "restaurant", "groceries", "coffee", "bars", "transport", "shopping", "entertainment", "fitness", "other"] as const` (this order).
- `type Category = (typeof CATEGORY_PRESETS)[number] | (string & {})` (biome accepts this; checked).
- `categorySchema = z.string().trim().toLowerCase().overwrite((s) => s.replace(/\s+/g, "_")).min(1)`.
- `transactionSourceSchema = z.enum(["seed", "injected", "notification", "manual"])`.
- `transactionSchema` fields: `id: idSchema`, `money: moneySchema`, `merchantRaw: z.string().min(1)`, `merchantName: z.string().min(1).nullable()`, `category: categorySchema.nullable()`, `occurredAt: dateTimeSchema`, `source: transactionSourceSchema`.
- `createTransactionSchema = transactionSchema.omit({ id: true })`.

- [ ] **Step 1: Write the failing test** `packages/shared/test/transaction.test.ts`

Build a valid fixture `tx` (`id: "00000000-0000-0000-0000-000000000001"`, `money: { amount: "3490", currency: "HUF" }`, `merchantRaw: "BK 0423 BUDAPEST"`, `merchantName: "Burger King"`, `category: "fast_food"`, `occurredAt: "2026-12-01T16:40:00Z"`, `source: "seed"`). Assertions:
- `transactionSchema.parse(tx)` deep-equals `tx`.
- `{ ...tx, merchantName: null, category: null }` parses.
- `{ ...tx, source: "bank" }` fails.
- `categorySchema.parse("  Fast Food ")` equals `"fast_food"`; `categorySchema.parse("Bubble Tea")` equals `"bubble_tea"`; `categorySchema.safeParse("   ").success` is `false`.
- `CATEGORY_PRESETS.includes("fast_food")` is `true` and `CATEGORY_PRESETS.length` is `11`.
- `createTransactionSchema.safeParse({ ...tx, id: undefined }).success` is `true`, and the parsed result has no `id` key.
- `z.toJSONSchema(categorySchema)` does not throw (import `z` from `"zod"`).

- [ ] **Step 2: Run it** with `pnpm --filter @moosa/api exec tsx --test ../../packages/shared/test/transaction.test.ts`. Expected: FAIL (imports missing).

- [ ] **Step 3: Implement** `transaction.ts` per the invariants and add the re-export to `index.ts`.

- [ ] **Step 4: Verify.** The test passes; Task 1's test still passes (`'../../packages/shared/test/*.test.ts'`, quoted); `pnpm typecheck` and `pnpm biome check packages/shared` are clean.

- [ ] **Step 5: Leave uncommitted.** Touched: `transaction.ts`, `index.ts`, `test/transaction.test.ts`.

---

### Task 3: Context snapshot (`context.ts`)

**Goal and rationale:** What was true when a transaction happened, used for chips in the transaction detail (#14), built by #5, and read by the scoring model (#9).

**Files:**
- Create: `packages/shared/src/context.ts`
- Modify: `packages/shared/src/index.ts` (add `export * from "./context";`)
- Test: `packages/shared/test/context.test.ts`

**Interfaces:**
- Consumes (Task 1): `idSchema`, `dateTimeSchema`.
- Produces: `contextSnapshotSchema`, type `ContextSnapshot`.

**Invariants and failure behavior:** Fields, exactly:
- `transactionId: idSchema`
- `hoursBooked: z.number().min(0)`
- `lastEventEnd: dateTimeSchema.nullable()`
- `workoutToday: z.boolean()`
- `hoursSinceLastFoodPurchase: z.number().min(0).nullable()`
- `deadlineWithin48h: z.boolean()`
- `timeOfDay: z.enum(["morning", "afternoon", "evening", "night"])`
- `weekday: z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"])`
- `locationType: z.enum(["campus", "home", "gym", "other"])`

- [ ] **Step 1: Write the failing test** with a valid fixture (`hoursBooked: 6.5`, `lastEventEnd: "2026-12-01T16:30:00Z"`, `workoutToday: true`, `hoursSinceLastFoodPurchase: 8.5`, `deadlineWithin48h: false`, `timeOfDay: "evening"`, `weekday: "tue"`, `locationType: "campus"`). Assert: fixture parses; `lastEventEnd: null` and `hoursSinceLastFoodPurchase: null` parse; `hoursBooked: -1` fails; `weekday: "tuesday"` fails; `lastEventEnd: "2026-12-01T17:30:00+01:00"` fails; a fixture without `deadlineWithin48h` fails.

- [ ] **Step 2: Run it** (`.../test/context.test.ts`). Expected: FAIL.

- [ ] **Step 3: Implement** `context.ts` and the re-export.

- [ ] **Step 4: Verify.** All shared tests pass; typecheck and biome clean.

- [ ] **Step 5: Leave uncommitted.** Touched: `context.ts`, `index.ts`, `test/context.test.ts`.

---

### Task 4: Goals (`goal.ts`)

**Goal and rationale:** Goals in the user's own words, structured into three types the decision model reads as free text. `goalDraftsSchema` is the LLM output contract for #7/#8, so it must convert to JSON Schema.

**Files:**
- Create: `packages/shared/src/goal.ts`
- Modify: `packages/shared/src/index.ts` (add `export * from "./goal";`)
- Test: `packages/shared/test/goal.test.ts`

**Context and interactions:** #8 takes `goalInputSchema` from the onboarding screen (#12), asks the LLM for `goalDraftsSchema`, adds ids, and returns `Goal[]`. Edits send a full `Goal`. A discriminated union becomes JSON Schema `oneOf` (confirmed in the design probe); #7 may flatten internally if a model struggles. That isn't this task's concern.

**Interfaces:**
- Consumes (Task 1): `idSchema`, `dateSchema`, `moneySchema`.
- Produces: `createGoalSchema`, type `CreateGoal`, `goalSchema`, type `Goal`, `goalInputSchema`, type `GoalInput`, `goalDraftsSchema`, type `GoalDrafts`.

**Invariants and failure behavior:**
- Every variant has `type` (literal) and `originalWords: z.string().min(1)`.
- `limit`: `subject: z.string().min(1)`, `cap: moneySchema`, `period: z.enum(["day", "week", "month"])`.
- `swap`: `situation`, `avoid`, `prefer`, each `z.string().min(1)`.
- `save_toward`: `target: moneySchema`, `by: dateSchema`.
- `createGoalSchema = z.discriminatedUnion("type", [limit, swap, saveToward])` (the three variant objects can stay unexported).
- `goalSchema = z.discriminatedUnion("type", [limit.extend({ id: idSchema }), swap.extend(...), saveToward.extend(...)])`.
- `goalInputSchema = z.object({ text: z.string().trim().min(1).max(1000) })`.
- `goalDraftsSchema = z.object({ goals: z.array(createGoalSchema).min(1).max(3) })`.

- [ ] **Step 1: Write the failing test.** Fixtures:
  - `limit` = `{ type: "limit", originalWords: "spend less on delivery", subject: "food delivery", cap: { amount: "10000", currency: "HUF" }, period: "week" }`
  - `swap` = `{ type: "swap", originalWords: "eat better on gym days", situation: "gym days", avoid: "fast food", prefer: "a proper meal" }`
  - `save` = `{ type: "save_toward", originalWords: "save for a trip", target: { amount: "150000", currency: "HUF" }, by: "2027-06-01" }`

  Assert:
  - `goalDraftsSchema.safeParse({ goals: [limit, swap, save] }).success` is `true`.
  - `{ goals: [] }` and `{ goals: [limit, swap, save, limit] }` both fail.
  - `createGoalSchema.safeParse({ ...limit, cap: undefined }).success` is `false`.
  - `createGoalSchema.safeParse({ ...swap, type: "nudge" }).success` is `false`.
  - `goalSchema.safeParse({ ...swap, id: "00000000-0000-0000-0000-000000000002" }).success` is `true`.
  - `goalSchema.safeParse(swap).success` is `false` (missing id).
  - `goalInputSchema.safeParse({ text: "   " }).success` is `false`.
  - `goalInputSchema.safeParse({ text: "x".repeat(1001) }).success` is `false`.
  - `z.toJSONSchema(goalDraftsSchema)` does not throw.

- [ ] **Step 2: Run it** (`.../test/goal.test.ts`). Expected: FAIL.

- [ ] **Step 3: Implement** `goal.ts` and the re-export.

- [ ] **Step 4: Verify.** All shared tests pass; typecheck and biome clean.

- [ ] **Step 5: Leave uncommitted.** Touched: `goal.ts`, `index.ts`, `test/goal.test.ts`.

---

### Task 5: Daily score (`score.ts`)

**Goal and rationale:** The 0–100 score with signed, itemized reasons and an insight for the Today screen (#13), produced by #9/#10. The decision model fills it in, so nullable over optional and JSON-schema-safe.

**Files:**
- Create: `packages/shared/src/score.ts`
- Modify: `packages/shared/src/index.ts` (add `export * from "./score";`)
- Test: `packages/shared/test/score.test.ts`

**Interfaces:**
- Consumes (Task 1): `idSchema`, `dateSchema`.
- Produces: `scoreContributorSchema`, type `ScoreContributor`, `dailyScoreSchema`, type `DailyScore`.

**Invariants and failure behavior:**
- `scoreContributorSchema`: `points: z.number().int()` (signed), `label: z.string().min(1)`, `transactionId: idSchema.nullable()`.
- `dailyScoreSchema`: `date: dateSchema` (user's local day; computing it is #9/#10's job), `score: z.number().int().min(0).max(100)`, `contributors: z.array(scoreContributorSchema)`, `insight: z.string().min(1)`.
- An empty `contributors` array is valid (neutral day).

- [ ] **Step 1: Write the failing test.** Fixture: `{ date: "2026-12-03", score: 64, contributors: [{ points: -8, label: "Late-night delivery on a deadline night", transactionId: "00000000-0000-0000-0000-000000000003" }, { points: 5, label: "Food spend on pace for weekly limit", transactionId: null }], insight: "Deadline nights pull you toward delivery." }`.

  Assert:
  - The fixture parses.
  - `contributors: []` parses.
  - `score: 101`, `score: -1` and `score: 64.5` each fail.
  - `points: 2.5` fails.
  - A contributor without `transactionId` fails (nullable, not optional).
  - `z.toJSONSchema(dailyScoreSchema)` does not throw.

- [ ] **Step 2: Run it** (`.../test/score.test.ts`). Expected: FAIL.

- [ ] **Step 3: Implement** `score.ts` and the re-export.

- [ ] **Step 4: Verify.** All shared tests pass; typecheck and biome clean.

- [ ] **Step 5: Leave uncommitted.** Touched: `score.ts`, `index.ts`, `test/score.test.ts`.

---

### Task 6: Purchase check (`purchase-check.ts`) and whole-package check

**Goal and rationale:** The One sec contract between the Chrome extension (#16) and the API (#15). The extension imports these types directly (no Hono RPC there). `checkId` links a reflection to its check.

**Files:**
- Create: `packages/shared/src/purchase-check.ts`
- Modify: `packages/shared/src/index.ts` (add `export * from "./purchase-check";`)
- Test: `packages/shared/test/purchase-check.test.ts`

**Interfaces:**
- Consumes (Task 1): `idSchema`, `moneySchema`.
- Produces: `purchaseCheckRequestSchema`, type `PurchaseCheckRequest`, `purchaseCheckResponseSchema`, type `PurchaseCheckResponse`, `reflectionSchema`, type `Reflection`.

**Invariants and failure behavior:**
- `purchaseCheckRequestSchema`:
  - `site: z.string().min(1)`
  - `pageTitle: z.string()` (may be empty)
  - `items: z.array(z.object({ name: z.string().min(1), price: moneySchema.nullable() })).min(1)`
  - `total: moneySchema.nullable()`
- `purchaseCheckResponseSchema`:
  - `checkId: idSchema`
  - `alignment: z.enum(["aligned", "neutral", "off_goal"])`
  - `question: z.string().min(1)`
  - `goalWords: z.string().min(1).nullable()`
- `reflectionSchema`:
  - `checkId: idSchema`
  - `reason: z.string().trim().min(1).max(500)`
  - `decision: z.enum(["continued", "left"])`

- [ ] **Step 1: Write the failing test.**
  - Request fixture: `{ site: "wolt.com", pageTitle: "Checkout", items: [{ name: "Double Whopper menu", price: { amount: "3490", currency: "HUF" } }], total: { amount: "3490", currency: "HUF" } }`.
  - Response fixture: `{ checkId: "00000000-0000-0000-0000-000000000004", alignment: "off_goal", question: "Is this something you want?", goalWords: "spend less on delivery" }`.
  - Reflection fixture: `{ checkId: "00000000-0000-0000-0000-000000000004", reason: "Deadline tonight, no time to cook", decision: "continued" }`.

  Assert:
  - All three fixtures parse.
  - A request with `items: []` fails; a request with an item `price: null` and `total: null` parses.
  - A response with `alignment: "bad"` fails; a response with `goalWords: null` parses.
  - A reflection with `decision: "abandoned"` fails; with `reason: "   "` fails; with `reason` of 501 chars fails.

- [ ] **Step 2: Run it** (`.../test/purchase-check.test.ts`). Expected: FAIL.

- [ ] **Step 3: Implement** `purchase-check.ts` and the re-export. `index.ts` should now hold, in this order: `./chat`, `./common`, `./context`, `./goal`, `./post`, `./purchase-check`, `./score`, `./transaction` (alphabetical; biome may enforce sorted exports).

- [ ] **Step 4: Whole-package verify** (repo root):
  - `pnpm --filter @moosa/api exec tsx --test '../../packages/shared/test/*.test.ts'`: every test passes, 0 failures. Keep the quotes: the path is relative to `apps/api`, so the glob must be expanded by the Node test runner, not by the repo-root shell (zsh errors on the unmatched glob).
  - `pnpm typecheck`: clean, so the existing consumers `apps/api/src/routes/{chat,posts}.ts` and `apps/mobile/app/(app)/index.tsx` still compile.
  - `pnpm biome check packages/shared`: clean.
  - `git status --short`: only `packages/shared/src/*` and `packages/shared/test/*`, plus the spec and plan docs, are changed or untracked.

- [ ] **Step 5: Leave uncommitted.** Report the full touched-file list and these suggested commands for the user (do not run them):

```bash
git switch -c feat/1-contracts
git add packages/shared/src packages/shared/test docs/superpowers/specs/2026-12-04-contracts-design.md docs/superpowers/plans/2026-12-04-contracts.md
git commit -m "add shared contracts for transaction, context, goal, score, purchase check"
git push -u origin feat/1-contracts
```
