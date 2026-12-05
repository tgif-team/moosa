# Moosa's Live Line Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: start through **custom-implementation**, which wraps superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Moosa speaks to the user live over their dotwire inbox. Pause and purchase messages arrive instantly; nudges are gated by rules, timed by Clef, written by Mistral, and arrive as a card in the app plus a push banner when the app is in the background.

**Architecture:**
- One in-API pipeline, `speak(userId, trigger)` in `apps/api/src/lib/moosa/`, called from three triggers: the Pause reflection save, purchase inserts (injector and bank sync) and `POST /api/demo/nudge`.
- It builds a "now" context pack (calculated, never stored), runs `nudgeGate` rules, asks Clef via `decide()`, has Mistral write via `askOrNull`, logs to `moosa_messages`, and posts as the bot user `moosa` with `dotwire.sendAsUser`.
- dotwire's postSend hook sends Expo pushes for nudges.
- The phone subscribes to the inbox with `useRoom`, shows a Moosa card on Today and registers a push token.

**Tech Stack:** Hono + Drizzle (Postgres) + zod 4 in `apps/api`/`packages/db`/`packages/shared`; `@dotwire/host` 0.7.1; Clef via `apps/api/src/lib/decide.ts`; Mistral via `apps/api/src/lib/llm-seam.ts`; Expo SDK 58 + `@dotwire/react` + TanStack Query in `apps/mobile`; tests with `node:test` run through `tsx --test`.

**Spec:** `docs/superpowers/specs/2026-12-05-moosa-live-line-design.md`. Issues: #57 (server, Tasks 1–8) and #58 (phone, Tasks 9–11).

## Global Constraints

- **Base:** `origin/main`, not the local `feat/21-pause-auth` (54 commits behind, with uncommitted #21 work). Branch: `feat/57-moosa-live-line`. #58 builds on the same branch.
- **Git (the user's standing rule, which overrides the CLAUDE.md hackathon auto-commit):** never commit, push or open PRs. Leave every change uncommitted. Each "Checkpoint" step lists the changed files in the ledger instead. The user commits and pushes.
- **No code comments** (user's global rule).
- **Time zone:** `Europe/Budapest` everywhere: local day, weekday and time of day.
- **Tone:** every Mistral call already gets `TONE_RULES`. No shame, no diet or body talk. A repeated pattern never gets blame copy.
- **Privacy:** model inputs carry only numbers, booleans, category names, clean merchant names, goal words and the evidence label. Never calendar `title`, `merchantRaw`, Pause `reason`, coordinates or bank names.
- **Values:**
  - `NUDGE_THRESHOLD = 0.5`
  - `MAX_NUDGES_PER_DAY = 2`
  - evidence `MIN_MATCHED = 3` and `MIN_SHARE = 0.6`
  - `LONG_DAY_HOURS = 5`
  - `WINDOW_MIN = 90`
  - `LOOKBACK_DAYS = 42`
  - `LOOP_WINDOW_MS = 3 * 3_600_000`
  - `JUST_NOW_MS = 30 * 60_000`
  - `MAX_PURCHASE_MESSAGES_PER_SYNC = 3`
  - Clef loop confidence `0.5`
  - goal confidence `0.5`
- **Bot sender id:** `"moosa"` (`MOOSA_SENDER_ID`).
- **No new server dependency.** The mobile app adds `expo-notifications` only, which must be announced to the team.
- **Repo conventions (`CLAUDE.md`):**
  - routes in `apps/api/src/routes/<feature>.ts`, mounted with one `.route()` line in `apps/api/src/app.ts`
  - tables in `packages/db/src/tables/<feature>.ts`, re-exported in `packages/db/src/schema.ts`
  - shared schemas in `packages/shared/src/<feature>.ts`, re-exported from `index.ts`
  - mobile components in `apps/mobile/components/<feature>/`
- **Checks before calling a task done:**
  - `pnpm typecheck` and `pnpm lint` from the repo root (biome)
  - the task's own tests: `pnpm --filter @moosa/api exec tsx --test test/<path>` (API), `pnpm --filter @moosa/shared exec tsx --test test/<file>` (shared), `pnpm --filter @moosa/mobile exec tsx --test test/<file>` (mobile)

## Review Focus

1. **A purchase arriving twice for the same transaction** (bank sync racing with inject, or two syncs): exactly one purchase message. Pinned by the unique index and by Task 5's "insert conflict → `duplicate`, no delivery" test.
2. **A demo `at` in the past:** the context must not see purchases after `at`. Otherwise the seeded Tuesday's own 17:2x fast food counts as "already eaten" and as evidence. Pinned in Task 2 ("rows at or after `at` are ignored").
3. **Models down on stage:** Clef down means no nudge with a readable reason (`clef_said_no`, speak 0); Mistral down means template text; dotwire down means the row is kept with `dotwire_seq` null and the route still answers. Pinned in Tasks 4 and 5.
4. **The inbox also carries DM notifications** (`{roomId,senderId,seq}` from `system`): the phone card must ignore them, and the postSend hook must still send DM notifications. Pinned in Task 7 (hook) and Task 9 (`latestMoosa`).
5. **A bank history import (89 days):** no messages at all. Only purchases within `JUST_NOW_MS` of now, at most 3. Pinned in Task 6 (`announceRecentPurchases` query bounds) and in Task 8's integration check.

---

### Task 1: Branch setup, shared contract and tables

**Goal and rationale:** create the feature branch with the approved docs, plus the wire contract and the two tables every later task uses.

**Files:**
- Create: `packages/shared/src/moosa.ts`, `packages/shared/test/moosa.test.ts`, `packages/db/src/tables/moosa.ts`
- Modify: `packages/shared/src/index.ts` (add `export * from "./moosa";`), `packages/db/src/schema.ts` (add `export * from "./tables/moosa";`), `docs/FEATURES_LATER.md` (routing log)
- Copy in: `docs/superpowers/specs/2026-12-05-moosa-live-line-design.md`, `docs/superpowers/plans/2026-12-05-moosa-live-line.md` (untracked in the user's main checkout; see the handoff)
- Read: `packages/shared/src/common.ts` (`idSchema = z.guid()`, `dateTimeSchema = z.iso.datetime()`), `packages/db/src/tables/goals.ts`, `packages/db/src/tables/purchase-check.ts` (table style)

**Context and interactions:**
- The inbox room already receives DM notifications as JSON `{roomId, senderId, seq}` sent by `system` (`apps/api/src/dotwire.ts` `postSend`). Moosa messages must be distinguishable: sender `moosa`, plus a schema parse.
- `moosa_messages.trigger` is read by the purchase dedupe (unique index) and by Task 5's open-nudge lookup. `decision` stores, for nudges, `goalWords` and `outcome` (Task 5 reads both back).

**Interfaces:**
- Produces (`@moosa/shared`):
  ```ts
  export const MOOSA_SENDER_ID = "moosa";
  export const moosaKindSchema = z.enum(["pause", "purchase", "nudge"]);
  export const moosaMessageSchema = z.object({
    v: z.literal(1),
    id: idSchema,
    kind: moosaKindSchema,
    body: z.string().min(1).max(300),
    goalWords: z.string().nullable(),
    evidence: z.string().nullable(),
    createdAt: dateTimeSchema,
  });
  export type MoosaMessage = z.infer<typeof moosaMessageSchema>;
  export const demoNudgeSchema = z.object({ at: z.iso.datetime({ offset: true }).optional(), force: z.boolean().optional() });
  export const pushTokenSchema = z.object({ token: z.string().regex(/^Expo(nent)?PushToken\[.+\]$/) });
  ```
- Produces (`@moosa/db`):
  ```ts
  export type MoosaTrigger =
    | { type: "reflection"; checkId: string }
    | { type: "purchase"; transactionId: string }
    | { type: "demo"; at: string; forced: boolean };
  export const moosaMessages: PgTable /* "moosa_messages" */;
  export const pushTokens: PgTable /* "push_tokens" */;
  ```
  - **`moosa_messages` columns:**
    - `id` uuid pk `defaultRandom()`
    - `userId` text notNull → `user.id` cascade
    - `kind` text enum `pause|purchase|nudge` notNull
    - `trigger` jsonb `$type<MoosaTrigger>()` notNull
    - `decision` jsonb `$type<Record<string, unknown>>()` nullable
    - `body` text notNull
    - `goalId` uuid → `goals.id` `onDelete: "set null"`
    - `evidence` text
    - `dotwireSeq` integer
    - `outcome` text enum `followed|ignored`
    - `createdAt` timestamptz `defaultNow()` notNull
  - **`moosa_messages` indexes:**
    - `index("moosa_messages_user_time_idx").on(t.userId, t.createdAt)`
    - `uniqueIndex("moosa_messages_purchase_uq").on(sql\`(${t.trigger}->>'transactionId')\`).where(sql\`${t.kind} = 'purchase'\`)`
  - **`push_tokens`:** `token` text pk, `userId` text notNull → `user.id` cascade, `updatedAt` timestamptz `defaultNow()` notNull, `index("push_tokens_user_idx").on(t.userId)`.

**Invariants and failure behavior:** user delete cascades both tables. A goal delete keeps the message (`goalId` becomes null).

**Acceptance and verification:**
- the shared tests pass
- `pnpm typecheck` passes
- `pnpm db:push` creates both tables and the partial unique index, **only against a local database**: confirm `DATABASE_URL` in `.env` points to the local docker Postgres (`pnpm db:up`) before pushing. If it points elsewhere, stop and ask the user.

- [ ] **Step 1: Create the branch.** In the workspace chosen in the handoff: `git fetch origin && git switch -c feat/57-moosa-live-line origin/main` (skip if the worktree setup already created it). Copy the spec and plan files in from the user's checkout (`/Users/pasztor-mark/Projects/moosa/docs/superpowers/...`).
- [ ] **Step 2: Add the routing-log row** to `docs/FEATURES_LATER.md`, as the newest `5 Dec` row in the table:
  `| 5 Dec | AI layer: context + realtime — Moosa's live line (Clef decides, Mistral writes, dotwire delivers, push for nudges) | New issues #57 (server) and #58 (phone); spec docs/superpowers/specs/2026-12-05-moosa-live-line-design.md. Builds on Tier 1 L4/L5 without L3 patterns: evidence is a direct count |`
- [ ] **Step 3: Write the failing test** `packages/shared/test/moosa.test.ts`:
  ```ts
  test("a Moosa message parses", () => {
    const m = { v: 1, id: "00000000-0000-4000-8000-000000000001", kind: "nudge", body: "Hi", goalWords: null, evidence: "4 of your last 5 long Tuesdays", createdAt: "2026-12-01T16:15:00.000Z" };
    assert.equal(moosaMessageSchema.safeParse(m).success, true);
  });
  test("a DM notification is not a Moosa message", () => {
    assert.equal(moosaMessageSchema.safeParse({ roomId: "r", senderId: "u", seq: 3 }).success, false);
  });
  test("push token format", () => {
    assert.equal(pushTokenSchema.safeParse({ token: "ExponentPushToken[abc]" }).success, true);
    assert.equal(pushTokenSchema.safeParse({ token: "abc" }).success, false);
  });
  test("demo nudge accepts an offset datetime", () => {
    assert.equal(demoNudgeSchema.safeParse({ at: "2026-12-01T17:15:00+01:00" }).success, true);
  });
  ```
- [ ] **Step 4: Run it.** `pnpm --filter @moosa/shared exec tsx --test test/moosa.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 5: Implement** `packages/shared/src/moosa.ts` and the index export. Run again: PASS.
- [ ] **Step 6: Implement** `packages/db/src/tables/moosa.ts` and the schema export. Run `pnpm typecheck` (PASS), then `pnpm db:push` against the local DB (tables created).
- [ ] **Step 7: Checkpoint** (no commit): list the changed files in the ledger.

---

### Task 2: "Now" context pack

**Goal and rationale:** one structured description of the user's situation at a moment `at`. It feeds the rules, Clef and Mistral, and holds the evidence line. It's calculated each time because a stored copy goes stale.

**Files:**
- Create: `apps/api/src/lib/moosa/now.ts`, `apps/api/test/moosa/now.test.ts`
- Read:
  - `apps/api/src/lib/context.ts` (`buildContext`, `ContextInput`; it filters `lastFood` to `t.occurredAt < at`)
  - `apps/api/src/lib/pause/goals.ts` (`getUserGoals(userId): Promise<Goal[]>`)
  - `packages/db/src/tables/activity.ts` (`calendarEvents`, `workouts`)
  - `packages/db/src/tables/profile.ts` (`transactionFlags.fixedCost`)
  - `packages/db/src/seed/persona.ts` (the Tuesday pattern used by the test)

**Context and interactions:**
- `buildContext` takes a transaction. Pass the synthetic `{ id: "now", category: null, occurredAt: at, locationType: null }` to get `hoursBooked`, `lastEventEnd`, `workoutToday`, `hoursSinceLastFoodPurchase`, `deadlineWithin48h`, `timeOfDay` and `weekday` without new logic.
- Consumers: Task 3 `nudgeGate`, Task 4 `composeNudge`.

**Interfaces:**
- Produces:
  ```ts
  export type NowInput = {
    goals: Goal[];
    transactions: { id: string; category: string | null; occurredAt: Date; amount: string; currency: string; fixedCost: boolean }[];
    events: { kind: "class" | "deadline"; startsAt: Date; endsAt: Date }[];
    workouts: { startedAt: Date }[];
    nudgesToday: number;
  };
  export type NowContext = {
    at: string;
    context: Omit<ContextSnapshot, "transactionId" | "locationType">;
    goals: { id: string; type: Goal["type"]; words: string }[];
    spentToday: { amount: string; currency: string } | null;
    nudgesToday: number;
    similar: { matched: number; of: number; outcome: string | null; label: string | null; longDay: boolean };
  };
  export function summarizeNow(input: NowInput, at: Date): NowContext;
  export async function loadNow(userId: string, at: Date, today?: Date): Promise<NowContext>;
  ```

**Invariants and failure behavior:**
- **As of `at`:** `summarizeNow` ignores transactions with `occurredAt >= at` and workouts with `startedAt >= at`. Calendar events are kept regardless, because they're known in advance.
- **Similar days** = the local days in the `LOOKBACK_DAYS` days before `at`'s local day with the same weekday and the same day type. Day type is "long" when that day's class hours add up to `LONG_DAY_HOURS` or more. `at`'s own day type uses all of that day's classes.
- **`outcome`:** the most common non-null category among the similar days' purchases whose local time is within ±`WINDOW_MIN` minutes of `at`'s local time. Break ties by alphabetical order.
- **`matched`:** the similar days with at least one `outcome` purchase in that window.
- **`label`:** `"<matched> of your last <of> <long ?>Tuesdays"` with the English plural weekday (`Mondays` … `Sundays`), and `long ` only when `longDay`. It's `null` when `of === 0` or `outcome === null`.
- **`spentToday`:** the sum of `Math.abs(Number(amount))` over `at`'s local day, before `at`, with `fixedCost === false`, in the currency of the latest such row. It's `null` if there's none. The amount is a string with 2 decimals.
- **`loadNow`:**
  - transactions in [`at` − 43 days, `at`), left-joined with `transactionFlags` (missing flag → `fixedCost: false`)
  - events with `startsAt` in [`at` − 43 days, `at` + 48 h)
  - workouts in [`at` − 43 days, `at`)
  - `nudgesToday` = `moosa_messages` with kind `nudge` and `createdAt` on the **real** current local day (`today`, default `new Date()`). The limit protects the real user even when `at` is in the past.
  - **No `title` column is selected.**

**Implementation guidance:** use `Intl.DateTimeFormat` with `timeZone: "Europe/Budapest"` for local day and time, the same as `context.ts`. Keep all logic in `summarizeNow`; `loadNow` only queries and maps.

**Acceptance and verification:** coder runs the unit tests. The tester re-checks the label against the real seed in Task 8.

- [ ] **Step 1: Write failing tests** `apps/api/test/moosa/now.test.ts`, with a small fixture builder for 6 Tuesdays before `at` = Tuesday `2026-12-01T17:15:00+01:00`:
  - each Tuesday has classes 08:00–11:10, 11:40–14:50 and 15:20–17:00 local
  - 4 of the 5 earlier Tuesdays have a `fast_food` purchase at 17:24; one has `groceries` at 18:05
  - `at`'s own day has its classes and a `fast_food` purchase at 17:24, which is after `at`

  Tests:
  - `similar` equals `{ matched: 4, of: 5, outcome: "fast_food", label: "4 of your last 5 long Tuesdays", longDay: true }`
  - "rows at or after `at` are ignored": `context.hoursSinceLastFoodPurchase` ignores the 17:24 purchase on `at`'s day, and `spentToday` is `null` when that is the only purchase that day
  - `spentToday` sums two earlier purchases on `at`'s day (`-1200.00` and `850.00` HUF → `{ amount: "2050.00", currency: "HUF" }`) and skips a `fixedCost: true` row
  - a Saturday 11:00 `at` with no matching history gives `of: 0`, `label: null`
  - `JSON.stringify(summarizeNow(...))` doesn't contain any event title. The input has no titles; this guards the output type from gaining one.
- [ ] **Step 2: Run.** `pnpm --filter @moosa/api exec tsx --test test/moosa/now.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `summarizeNow` and `loadNow` per the invariants.
- [ ] **Step 4: Run.** Expected: PASS. Then `pnpm typecheck`.
- [ ] **Step 5: Checkpoint** (no commit).

---

### Task 3: Nudge gate rules

**Goal and rationale:** cheap, predictable rules decide whether Moosa may speak at all (PRD: rules where predictability matters). They also block nudges with no evidence.

**Files:** Create `apps/api/src/lib/moosa/rules.ts`, `apps/api/test/moosa/rules.test.ts`.

**Interfaces:**
- Consumes: `NowContext` (Task 2).
- Produces:
  ```ts
  export const MAX_NUDGES_PER_DAY = 2; export const MIN_MATCHED = 3; export const MIN_SHARE = 0.6;
  export type GateReason = "no_goals" | "daily_limit" | "no_evidence";
  export function nudgeGate(now: NowContext): { ok: true } | { ok: false; reason: GateReason };
  ```

**Invariants:** check in this order: `no_goals` (`goals.length === 0`), then `daily_limit` (`nudgesToday >= 2`), then `no_evidence` (`matched < 3 || matched / of < 0.6`, also when `of === 0`). The PRD's N4 aligned-choice suppression is deliberately not implemented (spec).

- [ ] **Step 1: Failing tests:**
  - pass at 4/5
  - pass at 3/5
  - `no_evidence` at 2/5, at 3/6 (0.5) and at 0/0
  - `daily_limit` at `nudgesToday: 2` even with good evidence
  - `no_goals` wins over everything
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/rules.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Checkpoint** (no commit).

---

### Task 4: Nudge composition (Clef + Mistral + guard)

**Goal and rationale:** turn a `NowContext` into "send this text" or "don't, because …", with Clef's numbers kept for the jury.

**Files:**
- Create: `apps/api/src/lib/moosa/nudge.ts`, `apps/api/test/moosa/nudge.test.ts`
- Read:
  - `apps/api/src/lib/decide.ts` (`decide`, `Question`, `Answer`; it returns the caller's fallback on any failure)
  - `apps/api/src/lib/llm-seam.ts` (`askOrNull`, `SeamDeps`)
  - `apps/api/src/lib/review/insight.ts` (`BANNED_WORDS`, `numbersIn`, the guard pattern)
  - `apps/api/test/pause.test.ts` (how fakes are injected)

**Context and interactions:**
- The Clef probe on a hand-written long Tuesday gave `speak 0.6261` and `goal 0.8872` (spec, Design validation). Use the probe's question texts verbatim so the threshold stays calibrated.
- The demo user types their own goal live, so a `none` goal must not block sending (spec).

**Interfaces:**
- Consumes: `NowContext` (Task 2), `nudgeGate`, `GateReason` (Task 3).
- Produces:
  ```ts
  export const NUDGE_THRESHOLD = 0.5;
  export const NUDGE_TASK: string;
  export const nudgeSchema: z.ZodObject<{ body: z.ZodString }>;
  export type NudgeDecision = {
    gate: { ok: true } | { ok: false; reason: GateReason };
    speak: number | null; goal: { choice: string; confidence: number } | null;
    threshold: number; forced: boolean; text: "mistral" | "template" | null;
    goalWords: string | null; outcome: string | null;
  };
  export type NudgeDeps = { decide?: typeof decide; ask?: (input: Record<string, unknown>) => Promise<{ body: string } | null> };
  export type NudgePlan =
    | { send: false; reason: GateReason | "clef_said_no"; decision: NudgeDecision }
    | { send: true; body: string; goal: { id: string; words: string } | null; evidence: string | null; decision: NudgeDecision };
  export async function composeNudge(now: NowContext, opts: { force: boolean }, deps?: NudgeDeps): Promise<NudgePlan>;
  export function guardNudge(body: string, input: Record<string, unknown>): boolean;
  export function nudgeTemplate(now: NowContext, words: string | null): string;
  ```

**Invariants and failure behavior:**
- **Gate first.** If it fails and `!force`, return `send: false` with the gate's reason, without calling Clef.
- **Clef questions** (exact):
  - `speak: { type: "noul", instructions: "Should a friendly money companion send one short, helpful nudge to this user right now, before their likely next purchase? Say yes only if the situation clearly matches their usual pattern and a goal is at risk.", criteria: { true: "the usual situation is about to repeat and a goal is at risk", false: "nothing is about to happen or a nudge would be nagging" } }`
  - `goal: { type: "choice", instructions: "Which of the user's goals is most at risk right now?", criteria: { ...Object.fromEntries(goals.map(g => [g.id, g.words])), none: null } }`
- **Clef state:**
  - `{ weekday, timeOfDay, hoursBookedToday, lastEventEnd, workoutToday, hoursSinceLastFood, deadlineWithin48h, spentToday, nudgesToday, similarSituations: { matched, of, outcome } }`
  - Take the fields from `now.context`; `hoursBookedToday` is `context.hoursBooked`, and `lastEventEnd` is the ISO string or null.
  - Fallback: `{ speak: { type: "noul", noul: 0 }, goal: { type: "choice", choice: "none", confidence: 0, probabilities: {} } }`.
- **Sending:** send when `speak >= 0.5` or `force`. Otherwise return `send: false, reason: "clef_said_no"`.
- **Goal:** use the chosen goal when `choice !== "none"` and `confidence >= 0.5`; otherwise `goal: null`.
- **Mistral input:** `{ weekday, timeOfDay, hoursBooked, workoutToday, hoursSinceLastFood, usualCategory: outcome, evidence: label, goalWords }`.
  - If `ask` returns null or `guardNudge` fails, use `nudgeTemplate`.
  - `guardNudge` returns false when the body is over 200 characters, has more than 2 sentences (count `[.!?]` followed by a space or the end), contains a `BANNED_WORDS` whole word, or has a number not in `numbersIn(JSON.stringify(input))`.
- **`nudgeTemplate`:** `(now.similar.longDay ? "Long day so far. " : "") + \`Something filling before the usual ${outcome.replaceAll("_", " ")} stop?\`` + (`words ? \` (You said: "${words}")\` : ""`). If `outcome` is null, use `Something filling before your usual stop?`.
- **`NUDGE_TASK`** (exact):
  ```
  Write the one short nudge Moosa sends just before a purchase the user usually makes in this situation.
  Input: weekday, time of day, hours booked today, whether they trained, hours since they last bought food, the usual category they buy now, the evidence line and the user's goal in their own words (may be null).
  body: English, at most 2 short sentences and 200 characters. Warm and specific; suggest, never forbid. If goalWords is given, end with (You said: "<goalWords>") using the exact words.
  Do not mention prices or any number except those in the evidence line. Do not comment on food quality, health, calories, weight or bodies.
  ```
- **Default `ask`:** `(input) => askOrNull({ task: NUDGE_TASK, input, schema: nudgeSchema })`.
- **`decision`** always carries `goalWords` and `outcome`; Task 5 stores them.

- [ ] **Step 1: Failing tests**, with a `NowContext` fixture that has two goals (`g1` "eat better on gym days", `g2` "spend less on delivery") and 4/5 evidence:
  - (a) Clef `0.63`, goal `g1` at `0.89`, fake ask returns `{ body: 'Long day. Bistro instead? (You said: "eat better on gym days")' }`: `send: true`, `decision.text === "mistral"`, `goal.words === "eat better on gym days"`, `evidence === "4 of your last 5 long Tuesdays"`
  - (b) Clef `0.3`: `send: false`, `reason === "clef_said_no"`, `decision.speak === 0.3`
  - (c) ask returns null: `decision.text === "template"`, and the body equals `nudgeTemplate(now, "eat better on gym days")`
  - (d) goal `none`: `send: true`, `goal === null`, and the body has no `You said`
  - (e) gate fails with 2/5 and `force: false`: `send: false`, `reason: "no_evidence"`, and Clef is **not called** (the fake records calls)
  - (f) the same with `force: true`: Clef is called, and the result is sent even at speak `0.1`
  - (g) the fake `decide` returns its fallback (Clef down): `clef_said_no` with `speak 0`
  - `guardNudge`: rejects 201 characters, 3 sentences, "healthy", and a number `2800` not in the input; accepts `4 of your last 5` when the input contains it
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/nudge.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Checkpoint** (no commit).

---

### Task 5: `speak`: pause, purchase loop, logging and dotwire delivery

**Goal and rationale:** the single entry point every trigger calls. It writes the log row and delivers through dotwire as the bot `moosa`, so dotwire's hooks run.

**Files:**
- Create: `apps/api/src/lib/moosa/speak.ts`, `apps/api/test/moosa/speak.test.ts`
- Read:
  - `apps/api/src/dotwire.ts` (`dotwire`, `inboxRoomId`)
  - `@dotwire/host` types: `sendAsUser(roomId, userId, content): Promise<{ seq; time }>`; `addRoomMembers(roomId, ids, { ensureMemberRole = true })` grants `member` to an id with no role, so no separate `setUserRole` is needed
  - `packages/db/src/tables/purchase-check.ts` (`purchaseChecks.site`, `purchaseReflections.decision`)
  - `packages/db/src/tables/transactions.ts`

**Interfaces:**
- Consumes:
  - `MoosaMessage`, `MOOSA_SENDER_ID` (Task 1, shared)
  - `moosaMessages`, `MoosaTrigger` (Task 1, db)
  - `loadNow` (Task 2)
  - `composeNudge`, `NudgeDeps`, `guardNudge` (Task 4)
- Produces:
  ```ts
  export type SpeakResult =
    | { sent: false; reason: string; decision?: unknown }
    | { sent: true; delivered: boolean; message: MoosaMessage; decision?: unknown };
  export type SpeakDeps = {
    loadNow: typeof loadNow;
    composeNudge: typeof composeNudge;
    findCheck(userId: string, checkId: string): Promise<{ site: string; decision: "continued" | "left" } | null>;
    findTransaction(userId: string, id: string): Promise<{ id: string; amount: string; currency: string; merchantName: string | null; category: string | null } | null>;
    openNudge(userId: string, since: Date): Promise<{ id: string; goalWords: string | null; usualCategory: string | null; goalId: string | null } | null>; // usualCategory = decision.outcome of the stored nudge
    setOutcome(messageId: string, outcome: "followed" | "ignored"): Promise<void>;
    insertMessage(row: typeof moosaMessages.$inferInsert): Promise<{ id: string; createdAt: Date } | null>;
    setSeq(messageId: string, seq: number): Promise<void>;
    deliver(userId: string, content: string): Promise<number>;
    decide: typeof decide;
    ask(task: string, input: Record<string, unknown>): Promise<{ body: string } | null>;
  };
  export async function speak(userId: string, trigger: MoosaTrigger, opts?: { at?: Date; force?: boolean }, deps?: Partial<SpeakDeps>): Promise<SpeakResult>;
  export function speakLater(userId: string, trigger: MoosaTrigger): void;
  export async function announceRecentPurchases(userId: string, now?: Date): Promise<void>;
  export function pauseBody(site: string, decision: "continued" | "left"): string;
  export function purchaseBody(t: { amount: string; currency: string; merchantName: string | null }): string;
  export const PURCHASE_FOLLOW_TASK: string;
  ```
  Consumed by Task 6 (`speakLater`, `announceRecentPurchases`) and Task 8 (`speak`).

**Invariants and failure behavior:**
- **pause** (`reflection`): `findCheck`; if null, return `{ sent: false, reason: "not_found" }`. Body:
  - left: `` `You left the ${site} order. Nice pause.` ``
  - continued: `"Saved your reason. Enjoy it."`
  - No model call.
- **purchase** (`purchase`): `findTransaction`; if null, `not_found`. Then `openNudge(userId, now - LOOP_WINDOW_MS)`, the latest nudge with `outcome IS NULL` created since then.
  - **If one exists**, call `decide` with `loop: { type: "choice", instructions: "The user got a nudge earlier toward their goal. Does this new purchase follow that nudge, repeat the usual pattern, or is it unrelated?", criteria: { followed: "fits the nudge's goal", repeated: "the usual pattern happened", unrelated: null } }`.
    - The state is `{ goal: goalWords, usualCategory, purchase: { category, merchant: merchantName } }`, and the fallback is `unrelated` with confidence 0.
    - `followed` with confidence ≥ 0.5: `setOutcome(nudge.id, "followed")`. The body comes from `ask(PURCHASE_FOLLOW_TASK, { goalWords, category, merchant })`, guarded by `guardNudge`. The template fallback is `` `That fits "${goalWords}".` ``, or `"Nice choice."` without goal words. The message's `goalWords` are the nudge's.
    - `repeated` with confidence ≥ 0.5: `setOutcome(nudge.id, "ignored")`, and the body is `purchaseBody`.
  - **Otherwise** the body is `purchaseBody`: `` `${merchantName ?? "A purchase"} · ${Math.abs(Number(amount)).toLocaleString("en-US")} ${currency}` ``.
  - `PURCHASE_FOLLOW_TASK` (exact): `Write one short, warm line (max 120 characters) noticing that the user's new purchase fits their goal. Quote goalWords exactly in double quotes if given. No numbers. Never mention food quality, health or bodies.`
- **nudge** (`demo`): `composeNudge(await loadNow(userId, opts.at ?? new Date()), { force: !!opts.force })`. If `send: false`, return `{ sent: false, reason, decision }`. Otherwise store `decision` (including `goalWords` and `outcome`), `goalId`, `evidence`.
- **Delivery:**
  1. `insertMessage`. A null result (unique conflict on a purchase) returns `{ sent: false, reason: "duplicate" }` with no delivery.
  2. Build `MoosaMessage { v: 1, id, kind, body, goalWords, evidence, createdAt: createdAt.toISOString() }`.
  3. `deliver(userId, JSON.stringify(message))`.
  4. `setSeq`.
  - If `deliver` throws: `console.warn(\`[moosa] undelivered ${kind}\`)` with no content, and return `{ sent: true, delivered: false, message }`.
- **Default `deliver`:** `addRoomMembers(inboxRoomId(userId), [userId, MOOSA_SENDER_ID])`, then `(await dotwire.sendAsUser(inboxRoomId(userId), MOOSA_SENDER_ID, content)).seq`.
- **Default `insertMessage`:** uses `onConflictDoNothing()` and returns null when there's no row.
- **`speakLater`:** `void speak(...).catch((e) => console.warn("[moosa] failed", e instanceof Error ? e.name : "error"))`. Never throws, never awaited.
- **`announceRecentPurchases`:** selects at most `MAX_PURCHASE_MESSAGES_PER_SYNC` (3) of the user's transactions with `source = 'bank'` and `occurredAt >= now − JUST_NOW_MS`, with no `moosa_messages` row whose `trigger->>'transactionId'` equals their id, newest first. It calls `speak` for each in sequence and never throws.

- [ ] **Step 1: Failing tests**, all deps faked; a fake `insertMessage` returns `{ id: "00000000-0000-4000-8000-0000000000aa", createdAt: new Date("2026-12-06T10:00:00Z") }`:
  - pause "left" on site `wolt.com`: delivered content parses with `moosaMessageSchema`, and its `body === "You left the wolt.com order. Nice pause."`, `kind === "pause"`; no `decide` or `ask` call
  - purchase with no open nudge: body `Bistro X · 2,800 HUF` for `amount: "-2800.00"`; no `decide` call
  - purchase after an open nudge, loop `followed` at 0.8: `setOutcome(nudgeId, "followed")`, the body comes from `ask`, `goalWords` is the nudge's
  - loop `repeated` at 0.8: `setOutcome(nudgeId, "ignored")`, the body is `purchaseBody`; assert that it contains no "ignored" or blame wording
  - `insertMessage` returns null: `{ sent: false, reason: "duplicate" }`, and `deliver` isn't called
  - `deliver` throws: resolves `{ sent: true, delivered: false }`, `setSeq` isn't called, and nothing is thrown
  - demo nudge where `composeNudge` returns `send: false, reason: "no_evidence"`: `{ sent: false, reason: "no_evidence" }`, and `insertMessage` isn't called
  - demo nudge sent: `insertMessage` gets `kind: "nudge"`, `evidence`, `goalId`, and `decision.goalWords`
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/speak.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `speak.ts`, including the default DB/dotwire deps.
- [ ] **Step 4: Run.** Expected: PASS. Then `pnpm typecheck`.
- [ ] **Step 5: Checkpoint** (no commit).

---

### Task 6: Triggers in the existing routes and bank sync

**Goal and rationale:** wire the three existing write paths to `speak` without slowing them down or changing their responses.

**Files:**
- Modify:
  - `apps/api/src/routes/purchase-check.ts`: the `.post("/:id/reflection", …)` handler, after `const saved = await insertReflection(...)` and its 409 check, before `return c.json(saved, 201)`
  - `apps/api/src/routes/transactions.ts`: the `.post("/inject", …)` handler, after the insert
  - `apps/api/src/lib/bank/store.ts`: `syncConnection`, after the per-account loop and the `lastSyncedAt` update, before `return added`
- Read: `apps/api/test/pause.test.ts`, `apps/api/test/bank.test.ts` (must stay green)

**Interfaces:** consumes `speakLater`, `announceRecentPurchases` (Task 5).

**Invariants and failure behavior:**
- **Reflection:** `speakLater(userId, { type: "reflection", checkId: id })`. A 409 or 404 makes no call. The response shape and status are unchanged.
- **Inject:** `speakLater(me, { type: "purchase", transactionId: row.id })`. The response is unchanged.
- **Bank:** `if (added > 0) void announceRecentPurchases(row.userId, now)`. It must run after the database transactions inside `store()` have committed (it's after the loop, so they have). History imports produce rows with old `occurredAt`, so the query bound excludes them.

**Acceptance and verification:**
- existing `pause.test.ts`, `bank.test.ts`, `decide.test.ts` and `llm.test.ts` all PASS
- `pnpm typecheck` and `pnpm lint` PASS
- behaviour is checked end to end in Task 8

- [ ] **Step 1: Add the three calls.**
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/pause.test.ts test/bank.test.ts`. Expected: PASS. Then `pnpm typecheck && pnpm lint`. Expected: PASS.
- [ ] **Step 3: Checkpoint** (no commit).

---

### Task 7: Expo push, the postSend hook and the push-token route

**Goal and rationale:** a nudge reaches a backgrounded phone. dotwire decides when (postSend on a Moosa message); Expo's push service delivers.

**Files:**
- Create: `apps/api/src/lib/moosa/push.ts`, `apps/api/src/routes/push.ts`, `apps/api/test/moosa/push.test.ts`
- Modify:
  - `apps/api/src/dotwire.ts` (`postSend`)
  - `apps/api/src/app.ts` (one line: `.route("/push-token", pushToken)`)
- Read: `apps/api/src/routes/review.ts` (the local `requireUser` + `Env` pattern to copy)

**Context and interactions:**
- Today `postSend` looks up `dms` by `roomId` and returns early when none is found, which is the case for inbox rooms. That DM behavior must stay.
- The inbox id is a hash of the user id, so the hook finds the user through `moosa_messages.id` in the message content.

**Interfaces:**
- Consumes: `moosaMessageSchema`, `MOOSA_SENDER_ID`, `pushTokenSchema` (Task 1); `moosaMessages`, `pushTokens` (Task 1).
- Produces:
  ```ts
  export async function pushNudge(userId: string, message: MoosaMessage, deps?: { tokens?: (userId: string) => Promise<string[]>; fetch?: typeof fetch; dropToken?: (token: string) => Promise<void> }): Promise<void>;
  export async function moosaPostSend(ctx: { roomId: string; seq: number; time: string; content: string; senderUserId: string }, deps?: { ownerOf?: (messageId: string) => Promise<string | null>; push?: typeof pushNudge }): Promise<void>;
  export const pushToken: Hono; // POST "/" { token } → 200 { ok: true }, 401 without session, 400 bad token
  ```

**Invariants and failure behavior:**
- **`pushNudge` request:** one `POST https://exp.host/--/api/v2/push/send` with headers `Content-Type: application/json`, `Accept: application/json` and body `tokens.map(to => ({ to, title: "Moosa", body: message.body, data: { id: message.id }, sound: "default" }))`. Timeout: `AbortSignal.timeout(5000)`. No tokens means no request.
- **`pushNudge` response:** `{ data: [{ status: "ok" | "error", details?: { error?: string } }] }`, in token order. When `details.error === "DeviceNotRegistered"`, call `dropToken`. It never throws, and logs `[moosa] push failed` with no content.
- **`moosaPostSend`:** returns immediately unless `senderUserId === MOOSA_SENDER_ID` **and** the content parses with `moosaMessageSchema` **and** its `kind === "nudge"`. Then `ownerOf(message.id)` → `push`. It never throws.
- **`dotwire.ts` `postSend`:** first line `if (senderUserId === MOOSA_SENDER_ID) return moosaPostSend(ctx);`. The DM branch is otherwise unchanged.
- **Route:** session via `auth.api.getSession` as in `review.ts`. Upsert `pushTokens` with `onConflictDoUpdate({ target: pushTokens.token, set: { userId, updatedAt: new Date() } })`, so a token moves to the new user.

**To verify first (higher-capability tester):** whether `postSend` fires for `sendAsUser`. The SDK only says presend does. Check on the running stack in Task 8 with a temporary `console.log` in `moosaPostSend`, removed afterwards. **If it doesn't fire**, move the push call into `speak`'s default `deliver` path: after a successful `sendAsUser` for `kind === "nudge"`, `void pushNudge(userId, message)`. Record which one shipped in the ledger.

- [ ] **Step 1: Failing tests:**
  - `pushNudge` with two tokens and a fake fetch returning `[{status:"ok"},{status:"error",details:{error:"DeviceNotRegistered"}}]`: one request, body length 2, `title === "Moosa"`, `dropToken` called once with token 2
  - no tokens: fetch isn't called
  - fetch throws: resolves without throwing
  - `moosaPostSend`: a nudge from `moosa` calls push once; a `pause` from `moosa` doesn't call it; a DM notification JSON from `system` doesn't call it; non-JSON content doesn't throw
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/push.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `push.ts`, the route, the hook line and the app mount.
- [ ] **Step 4: Run.** Expected: PASS. Then `pnpm typecheck && pnpm lint`.
- [ ] **Step 5: Checkpoint** (no commit).

---

### Task 8: `POST /api/demo/nudge` and server integration check

**Goal and rationale:** the presenter's trigger for the "before the decision" moment. It returns Clef's numbers so they can be shown. This task also proves the whole server path on a real stack.

**Files:**
- Modify: `apps/api/src/routes/demo.ts` (add `.post("/nudge", zValidator("json", demoNudgeSchema), …)` beside `/reset`, with the same inline session check)

**Interfaces:**
- Consumes: `speak` (Task 5), `demoNudgeSchema` (Task 1).
- Produces: `POST /api/demo/nudge` with `{ at?: string, force?: boolean }` → 200 with the `SpeakResult` JSON; 401 without a session. Consumed by Task 10's `useDemoNudge`.

**Invariants:**
- `at = body.at ? new Date(body.at) : new Date()`
- `trigger = { type: "demo", at: at.toISOString(), forced: !!body.force }`
- then `await speak(userId, trigger, { at, force: !!body.force })`

**Acceptance and verification:** coder: typecheck and lint. **Tester (higher capability)** runs the integration script below against a local stack.

- [ ] **Step 1: Implement the route.** Then `pnpm typecheck && pnpm lint`. Expected: PASS.
- [ ] **Step 2: Integration (tester).**
  1. `pnpm db:up`; confirm `DATABASE_URL` is local; `pnpm db:push`; `pnpm --filter @moosa/api dev`. The API is on `:3001` and uses the `.env` Clef, Mistral and dotwire settings.
  2. Sign up a user (`POST /api/auth/sign-up/email`, keep the cookie).
  3. `POST /api/goals` with `{ "type": "limit", "originalWords": "spend less on delivery", "subject": "delivery", "cap": { "amount": "10000", "currency": "HUF" }, "period": "week" }`.
  4. `POST /api/demo/reset`.
  5. Compute the most recent Tuesday strictly before today (Budapest) at 17:15 with a `+01:00` offset, then `POST /api/demo/nudge { at }`. Expected:
     - `sent: true`, `message.evidence === "4 of your last 5 long Tuesdays"`
     - `decision.speak >= 0.5`, or a `clef_said_no` you report with the number; then also run with `force: true` to show the fallback works
     - `delivered: true`
     - a `moosa_messages` row with non-null `dotwire_seq`
  6. `POST /api/demo/nudge { at: <last Saturday 11:00> }`. Expected: `sent: false`, `reason: "no_evidence"`.
  7. `POST /api/transactions/inject` with a supported notification text (see `lib/notification.ts` `FORMATS`, or the mobile demo samples). Expected: a `purchase` row within about 2 s. If the step 5 nudge was sent, also check that its `outcome` was set or stayed null, and report which.
  8. Re-run the step 7 insert's `speak` for the same id (call `speak` from a tsx one-off). Expected: `duplicate`.
  9. postSend check (Task 7): did `moosaPostSend` fire for the nudge? Record yes or no, and apply the fallback if no.
  10. Grep the API log for `[moosa]` lines. They must contain no message bodies.
- [ ] **Step 3: Checkpoint** (no commit). The ledger records the integration results and the postSend finding.

---

### Task 9: Phone: inbox listener and Moosa card on Today

**Goal and rationale:** the jury moment. A Pause on the laptop appears on the phone with no pull, and Today refreshes.

**Files:**
- Create: `apps/mobile/lib/moosa.ts`, `apps/mobile/components/moosa/MoosaCard.tsx`, `apps/mobile/test/moosa.test.ts`
- Modify: `apps/mobile/app/(app)/(tabs)/index.tsx` (render `<MoosaCard />` as the first child inside `<Screen>`, above the error state)
- Read:
  - `apps/mobile/app/(app)/_layout.tsx` (`DotwireProvider` and `getAccessToken` via `/api/chat/token`, which also adds the user to the inbox)
  - `apps/mobile/lib/review.ts` (`reviewKey`)
  - `apps/mobile/lib/transactions.ts` (`transactionsKey`, `reflectionsKey`)
  - `apps/mobile/lib/display.ts` (`formatTime(iso)`)
  - `components/ui` (`Card` variant `"highlight"`, `Text` variants `"body"` and `"caption"`)
  - the `@dotwire/react` README in `node_modules` (`useRoom(roomId, { history })` → `{ messages, status }`)

**Interfaces:**
- Consumes: `moosaMessageSchema`, `MOOSA_SENDER_ID`, `MoosaMessage` (Task 1); `GET /api/chat/rooms` → `{ lobby, inbox, dms }`.
- Produces:
  ```ts
  export function latestMoosa(messages: { seq: number; senderId: string; content: string }[]): (MoosaMessage & { seq: number }) | null;
  export function useInboxId(): string | null;
  export function MoosaCard(): JSX.Element | null;
  ```

**Invariants and failure behavior:**
- **`latestMoosa`:** keeps `senderId === MOOSA_SENDER_ID` whose `JSON.parse(content)` parses with `moosaMessageSchema`, and returns the highest `seq`. Bad JSON is skipped and never throws.
- **`useInboxId`:** `useQuery` on `["chat-rooms", userId]` calling `parseResponse(api.api.chat.rooms.$get())`, returning `inbox`. It's null while loading or on error.
- **`MoosaCard`:**
  - renders nothing until the inbox id is known
  - the inner component calls `useRoom(inbox, { history: 5 })`, because `useRoom` needs a room id at mount
  - when `latest.seq` changes after mount, it invalidates `reviewKey`, `transactionsKey` and `reflectionsKey`
- **Card content:**
  - `● Moosa · ${formatTime(createdAt)}`
  - `body`
  - then a caption line `You said: "${goalWords}"` when present
  - then a caption with `evidence` when present
- **Dismiss:** a `Pressable` "✕" with `accessibilityLabel="Dismiss Moosa message"`. It hides that `seq` until a higher one arrives (local state).
- If dotwire can't connect, the card stays hidden; Today's existing refetch-on-focus behavior is unchanged.

- [ ] **Step 1: Failing tests** `apps/mobile/test/moosa.test.ts` for `latestMoosa`:
  - picks the highest-seq Moosa message
  - ignores a DM notification from `system`
  - ignores a `moosa` message with invalid JSON
  - returns null for `[]`
- [ ] **Step 2: Run** `pnpm --filter @moosa/mobile exec tsx --test test/moosa.test.ts`. Expected: FAIL. If that command form fails, use the same form `display.test.ts` uses.
- [ ] **Step 3: Implement** `lib/moosa.ts`, `MoosaCard.tsx`, and the Today insert.
- [ ] **Step 4: Run.** Expected: PASS. Then `pnpm typecheck && pnpm lint`.
- [ ] **Step 5: Checkpoint** (no commit).

---

### Task 10: Phone: push registration and the demo nudge button

**Goal and rationale:** nudges arrive as a banner when the app is in the background, and the presenter has a one-tap trigger showing Clef's number.

**Files:**
- Create: `apps/mobile/lib/push.ts`, `apps/mobile/lib/demo-time.ts`, `apps/mobile/test/demo-time.test.ts`
- Modify:
  - `apps/mobile/package.json` and `pnpm-lock.yaml` (`pnpm --filter @moosa/mobile exec expo install expo-notifications`)
  - `apps/mobile/app.json` (add `"expo-notifications"` to `plugins`)
  - `apps/mobile/app/(app)/_layout.tsx` (call `usePushRegistration(goals.data !== undefined && goals.data.length > 0)` at the top of `AppLayout`, before any early return)
  - `apps/mobile/lib/demo.ts` (add `useDemoNudge`)
  - `apps/mobile/app/(app)/demo.tsx` (new `Section` "Moosa nudge" with one `Button`)

**Interfaces:**
- Consumes: `POST /api/push-token` (Task 7), `POST /api/demo/nudge` (Task 8).
- Produces:
  ```ts
  export function usePushRegistration(enabled: boolean): void;
  export function lastTuesdayAt(now: Date, time?: string /* "17:15" */): string; // ISO with Budapest offset, e.g. "2026-12-01T17:15:00+01:00"
  export function useDemoNudge(): UseMutationResult<unknown, Error, void>;
  ```

**Invariants and failure behavior:**
- **Module level in `push.ts`:** `Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }) })`. In the foreground, the card covers it.
- **`usePushRegistration`, once per mount when `enabled`:**
  1. Get permissions; request them if they're undetermined.
  2. If granted: `projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId`. If it's missing, `console.warn("[push] no EAS projectId")` and stop.
  3. `token = (await Notifications.getExpoPushTokenAsync({ projectId })).data`, then `api.api["push-token"].$post({ json: { token } })`.
  4. All errors are swallowed with a warning.
- **`lastTuesdayAt`:** the most recent Tuesday **strictly before** `now`'s Budapest local day, because the seed covers only the days before today. Offset from `Intl.DateTimeFormat("en", { timeZone: "Europe/Budapest", timeZoneName: "longOffset" })` (`GMT+01:00` → `+01:00`; `GMT` → `+00:00`).
- **`useDemoNudge`:** posts `{ at: lastTuesdayAt(new Date()) }` and invalidates `reviewKey` on success.
- **Button title:** "Nudge me (last Tuesday 17:15)". On success, show an `Alert`: `sent ? \`Sent · Clef ${decision.speak}\` : \`Not sent: ${reason}${decision?.speak != null ? \` · Clef ${decision.speak}\` : ""}\``.

**Setup that only the user can do (flag it, don't block on it):** the app has no EAS project ID. The user runs `! npx eas-cli init` from `apps/mobile` (interactive Expo login), which writes `extra.eas.projectId` to the app config. Remote push also needs a **physical iPhone**. Whether Expo Go on SDK 58 delivers remote push is unverified; if not, the demo needs a development build.

- [ ] **Step 1: Failing tests** `apps/mobile/test/demo-time.test.ts`:
  - `lastTuesdayAt(new Date("2026-12-06T09:00:00+01:00"))` (Sunday) === `"2026-12-01T17:15:00+01:00"`
  - from Tuesday `2026-12-08T20:00:00+01:00` === `"2026-12-01T17:15:00+01:00"` (strictly before today)
  - from Wednesday `2026-12-09T08:00:00+01:00` === `"2026-12-08T17:15:00+01:00"`
  - a summer date gets `+02:00`
- [ ] **Step 2: Run** `pnpm --filter @moosa/mobile exec tsx --test test/demo-time.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `demo-time.ts`. Run: PASS.
- [ ] **Step 4: Install** `expo-notifications` via `expo install`, add the plugin, implement `push.ts`, the layout call, `useDemoNudge` and the demo section. Then `pnpm typecheck && pnpm lint`. Expected: PASS.
- [ ] **Step 5: Checkpoint** (no commit). The ledger notes "new dependency expo-notifications: announce to the team".

---

### Task 11: Device end-to-end check (tester)

**Goal and rationale:** the three demo moments work on real hardware against the local or deployed API. Tests can't prove this.

**Files:** none (verification only).

- [ ] **Step 1:** Run the app on a physical iPhone pointed at the API that has this branch (local via `EXPO_PUBLIC_API_URL` / `EXPO_PUBLIC_DOTWIRE_URL`, see `apps/mobile/lib/config.ts`). Sign in as the Task 8 user.
- [ ] **Step 2: Pause.** Pause in Chrome with MoosPause signed in as the same user and pick "Leave it". The card appears in under 2 s with no pull, and Today refreshes. **Precondition:** the extension's sign-in (#21) is available in that environment. If it isn't, post the reflection with curl and the same session, and say so.
- [ ] **Step 3: Nudge.** With the app in the foreground, tap "Nudge me": the card plus an alert with Clef's number. With the app in the background, trigger it via curl: a banner within about 5 s, if the EAS project ID is set up; otherwise report it as blocked by setup.
- [ ] **Step 4: Purchase.** Inject a purchase from the demo screen: a card with `Merchant · amount`.
- [ ] **Step 5:** Report the results, including anything skipped and why. No commit.

---

## Self-review notes (planner)

- **Spec coverage:**
  - contract and tables (T1)
  - "now" pack and as-of rule (T2)
  - gate (T3)
  - Clef + Mistral + guard + template (T4)
  - pause, purchase loop, logging, delivery, dedupe, bank "just now" (T5, T6)
  - push, postSend and token route (T7)
  - demo endpoint and integration (T8)
  - phone card (T9)
  - push registration and demo button (T10)
  - device check (T11)
  - routing log (T1)
  - The #21 spec's "live update" line was already updated in the user's checkout during planning.
- **Not run during planning:** none of the new code exists. Only the Clef probe ran (`speak 0.6261` / `0.0538`). The seed's 4-of-5 is a reading of `persona.ts`, confirmed only when Task 8 runs.
