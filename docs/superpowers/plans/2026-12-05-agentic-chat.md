# Agentic chat (#146) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use **custom-implementation** (it wraps superpowers:subagent-driven-development) to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** in Ask Moosa the user can tell Moosa what to do; Moosa answers with a card, one tap runs it over dotwire, and the result and the moved score come back in the thread.

**Architecture:** the existing Mistral call in `apps/api/src/lib/moosa/ask.ts` gains two always-present fields, `lookup` and `action`. Code runs a lookup and asks once more, or turns an action into a card (a Moosa-authored room message). The tap is a `{type:"confirm", seq}` room message; `postSend` in `apps/api/src/dotwire.ts` routes it to an executor that re-reads the card from the room, re-validates and writes. No new table.

**Tech stack:** TypeScript, Hono, Drizzle/Postgres, zod 4, `@dotwire/host` and `@dotwire/react` 0.7.1, Expo React Native, `node:test` through `tsx --test`, Biome.

**Spec:** `docs/superpowers/specs/2026-12-05-agentic-chat-design.md` (same branch). Read it first; where this plan and the spec differ on a detail, the plan says so and wins.

## Global Constraints

- Branch `feat/146-agentic-chat`. Never commit to `main`. **Do not push and do not open a pull request**: the user does that.
- The team merges into `main` all the time. Before Task 1 and again before Task 10, `git fetch` and `git merge origin/main` into the branch (the branch is local only). Open pull requests touch the same files: #158 `packages/shared/src/moosa.ts`; #160 and #153 `docs/CONSENT.md`. On a conflict keep both sides' intent; stop and ask when that is unclear.
- The feature freeze is Sun 6 Dec 12:00. Tasks 1 to 6 are the part that must land; 7 to 9 each add one thing and can be left out.
- Commit after every task: one line, imperative, lower case, no body, no trailers, no co-author line (`git add <paths>` only, never `-A`).
- The pre-commit hook runs `pnpm typecheck` and Biome over the whole workspace, so one implementer at a time in this checkout, and a commit must leave every package type-checking.
- **Add no comments to code**, in new or edited lines. Leave existing comments as they are.
- No new dependency, no new table, no `pnpm db:push`.
- Tests are pure (`node:test`, faked dependencies, no network, no database) unless a step names the local database; database tests skip themselves when it is not running (`pnpm db:up`). Say in the report when a named database test was skipped.
- The AI gate stays first: with "Let the AI read your purchase details" off, `answerFor` returns `ASK_AI_OFF` before any pack, lookup or card is built.
- Code writes every card, title, detail, button label and result line. The model's `body` is used only for `answer` and `no_data`.
- The executor trusts nothing in a tap but `seq`, and checks everything again against the database.
- The goal chat (`lib/goal-chat.ts`, `apps/mobile/components/goals/`) and Today's screens are not touched.
- User-facing strings are exactly the ones given in this plan.
- Commands: from the repo root `pnpm typecheck`, `pnpm lint`; API tests `pnpm --filter @moosa/api exec tsx --test <files>`; phone tests `pnpm --filter @moosa/mobile exec tsx --test <files>`; shared tests `pnpm --filter @moosa/shared exec tsx --test <files>`.

## Review Focus

Inputs the spec implies but that are easy to miss. Each has its test in the task named.

1. **A purchase with no shop name and no category** (a payment to a person): the card must still name something. Title falls back to `A purchase · <amount> · <day>`. Task 3.
2. **A date-only or just-after-midnight purchase**: `time` is null for date-only rows, and 00:30 Budapest belongs to that local day, not the UTC day before. Task 3.
3. **A user message that is JSON but not a confirm** (for example a pasted `{"type":"proposal",…}`): it is a plain question, and a proposal not sent by Moosa is never executed. Tasks 5 and 6.
4. **A lookup with dates the wrong way round, in the future, or not dates at all**: clamped or defaulted, never an error. Task 7.
5. **A card tapped after "Clear conversation", twice at once, or after a newer question**: one execution at most, and a plain line otherwise. Task 5.

## File Structure

| File | Responsibility |
| --- | --- |
| `packages/shared/src/moosa.ts` | the card, confirm and result message shapes; `clarify` reason; card lifetime |
| `packages/shared/src/purchase-context.ts` | the answer labels, shared by phone and server |
| `apps/api/src/lib/purchase-context/{rules,service}.ts` | the 7-day window for `source: "chat"` |
| `apps/api/src/lib/moosa/purchases.ts` (new) | loading purchases for a date range and shaping them for the model |
| `apps/api/src/lib/moosa/ask.ts` | the pack, the answer schema and prompt, the question flow |
| `apps/api/src/lib/moosa/act.ts` (new) | pure: from the model's action to cards or a plain line |
| `apps/api/src/lib/moosa/confirm.ts` (new) | the tap: read the card, check it, run it, answer |
| `apps/api/src/lib/moosa/lookup.ts` (new) | read-only lookups |
| `apps/api/src/lib/goals.ts` (new) | the one write path for goals |
| `apps/api/src/lib/patterns/default.ts` (new) | the one pattern service instance |
| `apps/api/src/dotwire.ts` | route a confirm to the executor |
| `apps/mobile/lib/inbox.ts`, `components/moosa/ActionCard.tsx` (new), `app/(app)/moosa.tsx` | cards in the thread |

The spec puts the executor in `act.ts`; this plan splits it into `confirm.ts` so the pure card builder and the code that writes stay apart.

---

### Task 1: Message shapes and shared answer labels

**Goal and rationale:** every later task speaks these shapes. The phone and the server must agree on what a card, a tap and a result look like, on how long a card lives, and on the words for the five answers.

**Files:**
- Modify: `packages/shared/src/moosa.ts`, `packages/shared/src/purchase-context.ts`, `apps/mobile/lib/purchase-context-copy.ts`
- Test: `packages/shared/test/moosa.test.ts` (extend), `apps/mobile/test/purchase-context.test.ts` (must stay green unchanged)
- Read: `packages/shared/src/goal.ts` (`createGoalSchema`), `packages/shared/src/common.ts` (`idSchema`)

**Context and interactions:**
- `moosa.ts` holds `moosaAnswerSchema` (`type: "answer"`) and `moosaAnswerReasonSchema`. The phone reads `reason` with `.optional().catch(undefined)`, so a new reason is safe for old messages and old builds.
- `CONTEXT_CHOICES` in `apps/mobile/lib/purchase-context-copy.ts` holds the labels today, in the order planned, needed, rough_day, treat, impulse. `apps/mobile/test/purchase-context.test.ts` asserts that order and those labels; `ContextPicker.tsx` maps over it.
- Branch `feat/144-profile` adds the same `PURCHASE_CONTEXT_LABELS` record. Keep the name and values exactly as below so the two merge cleanly.

**Interfaces:**
- Produces, in `packages/shared/src/moosa.ts`:

```ts
export const MOOSA_ACTION_TYPES = ["purchase_context", "goal_add", "goal_update", "goal_remove", "pattern_answer"] as const;
export type MoosaActionType = (typeof MOOSA_ACTION_TYPES)[number];
export const moosaActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("purchase_context"), transactionId: idSchema, kind: purchaseContextKindSchema, note: z.string().max(280).nullable() }),
  z.object({ type: z.literal("goal_add"), goal: createGoalSchema }),
  z.object({ type: z.literal("goal_update"), goalId: idSchema, goal: createGoalSchema }),
  z.object({ type: z.literal("goal_remove"), goalId: idSchema }),
  z.object({ type: z.literal("pattern_answer"), patternId: idSchema, verdict: z.enum(["yes", "tweak", "fine"]) }),
]);
export type MoosaAction = z.infer<typeof moosaActionSchema>;
export const moosaProposalSchema = z.object({
  type: z.literal("proposal"),
  asked: z.number().int().nonnegative(),
  body: z.string().min(1).max(600),
  title: z.string().min(1).max(300),
  detail: z.string().max(300).nullable(),
  confirm: z.string().min(1).max(40),
  action: moosaActionSchema,
});
export type MoosaProposal = z.infer<typeof moosaProposalSchema>;
export type MoosaCard = Omit<MoosaProposal, "type" | "asked">;
export const moosaConfirmSchema = z.object({ type: z.literal("confirm"), seq: z.number().int().nonnegative() });
export const moosaResultSchema = z.object({
  type: z.literal("result"),
  seq: z.number().int().nonnegative(),
  ok: z.boolean(),
  body: z.string().min(1).max(600),
  action: z.enum(MOOSA_ACTION_TYPES).nullable(),
});
export type MoosaResult = z.infer<typeof moosaResultSchema>;
export const MOOSA_PROPOSAL_TTL_MS = 24 * 3_600_000;
export function parseMoosaCard(content: string): MoosaProposal | MoosaResult | z.infer<typeof moosaConfirmSchema> | null;
```

- `moosaAnswerReasonSchema` gains `"clarify"` (keep every existing value).
- Produces, in `packages/shared/src/purchase-context.ts`:

```ts
export const PURCHASE_CONTEXT_LABELS: Record<PurchaseContextKind, string> = {
  planned: "Planned it", needed: "Needed it", rough_day: "Rough day",
  treat: "A treat, on purpose", impulse: "Just wanted it",
};
```

**Invariants and failure behavior:** `parseMoosaCard` returns null for text that is not JSON, for JSON of another `type` (`answer`, `refresh`, a `v: 1` Moosa line) and for a shape that fails its schema. It never throws.

**Implementation guidance:** `moosa.ts` imports `createGoalSchema` from `./goal` and `purchaseContextKindSchema` from `./purchase-context`; neither imports `moosa.ts`, so there is no cycle. In the phone file, build `CONTEXT_CHOICES` from the record, keeping the existing order.

- [ ] **Step 1: Write the failing tests** in `packages/shared/test/moosa.test.ts`:

```ts
test("a card, a tap and a result parse; anything else is null", () => {
  const card = { type: "proposal", asked: 7, body: "Save this?", title: "Wolt · 4 890 Ft · yesterday", detail: "Planned it", confirm: "Save it",
    action: { type: "purchase_context", transactionId: "00000000-0000-4000-8000-000000000001", kind: "planned", note: null } };
  assert.equal(parseMoosaCard(JSON.stringify(card))?.type, "proposal");
  assert.equal(parseMoosaCard('{"type":"confirm","seq":8}')?.type, "confirm");
  assert.equal(parseMoosaCard('{"type":"result","seq":8,"ok":false,"body":"x","action":null}')?.type, "result");
  const { asked: _, ...noAsked } = card;
  assert.equal(parseMoosaCard(JSON.stringify(noAsked)), null);
  assert.equal(parseMoosaCard("yesterday's Wolt was planned"), null);
  assert.equal(parseMoosaCard('{"type":"answer","body":"Hi"}'), null);
  assert.equal(parseMoosaCard('{"type":"confirm","seq":-1}'), null);
});
test("clarify is a reason, and the labels cover every kind", () => {
  assert.equal(moosaAnswerSchema.parse({ type: "answer", body: "Which?", reason: "clarify" }).reason, "clarify");
  assert.deepEqual(Object.keys(PURCHASE_CONTEXT_LABELS).sort(), [...PURCHASE_CONTEXT_KINDS].sort());
  assert.equal(PURCHASE_CONTEXT_LABELS.treat, "A treat, on purpose");
});
```

- [ ] **Step 2: Run** `pnpm --filter @moosa/shared exec tsx --test test/moosa.test.ts`. Expected: FAIL, `parseMoosaCard` is not exported.
- [ ] **Step 3: Implement** the shapes above and switch `CONTEXT_CHOICES` to the shared labels.
- [ ] **Step 4: Verify.** `pnpm --filter @moosa/shared exec tsx --test test/moosa.test.ts` and `pnpm --filter @moosa/mobile exec tsx --test test/purchase-context.test.ts test/inbox.test.ts`: all pass. `pnpm typecheck`: clean.
- [ ] **Step 5: Commit** `git commit -m "add card, tap and result shapes and shared answer labels"`.

---

### Task 2: Chat may add context seven days back

**Goal and rationale:** the issue's example ("that delivery on Thursday was planned") needs an older purchase than the 2-day window allows. Decided by Márk, agreed by Péter: chat gets 7 days; Today's card and the purchase screen keep 2.

**Files:**
- Modify: `apps/api/src/lib/purchase-context/rules.ts` (`contextOpen`), `apps/api/src/lib/purchase-context/service.ts` (`savePurchaseContext`), `docs/SCORE.md` ("Purchase context")
- Test: `apps/api/test/purchase-context-window.test.ts` (new, pure), `apps/api/test/purchase-context-routes.test.ts` (extend, local database)
- Read: `apps/api/src/routes/purchase-context.ts`, `apps/api/src/routes/transactions.ts` (callers that keep 2 days)

**Context and interactions:**
- `contextOpen(occurredAt, now)` is true for today and yesterday (Budapest): `day <= today && day > addDays(today, -CONTEXT_WINDOW_DAYS)`. Callers: `savePurchaseContext`, `deletePurchaseContext` (`service.ts`) and `GET /api/transactions/:id` (`routes/transactions.ts`).
- `savePurchaseContext(userId, transactionId, { kind?, note? }, source, deps)` returns `{ ok: true, context, date }` or `{ ok: false, status: 400 | 404, error }`. With `kind` given it stores `decidedBy: "user"`.
- `putPurchaseContextSchema` only lets the route send `card` or `transaction`; leave it so.
- `docs/SCORE.md` says chat writes "with the same window and the same points". The points stay; the window sentence changes.

**Interfaces:**
- Produces: `contextOpen(occurredAt: Date, now: Date, days = CONTEXT_WINDOW_DAYS): boolean`; `CHAT_CONTEXT_WINDOW_DAYS = 7`; `CHAT_CONTEXT_CLOSED_MESSAGE = "That purchase has settled. I can add context to purchases from the last 7 days."` (both in `rules.ts`). Task 5 calls `savePurchaseContext(…, "chat")`; Task 3 uses `CHAT_CONTEXT_WINDOW_DAYS`.

**Invariants and failure behavior:** only `source === "chat"` gets 7 days and the chat message. `deletePurchaseContext` and the detail route's `contextOpen` keep the default. A purchase dated in the future stays closed.

- [ ] **Step 1: Write the failing pure test** (`purchase-context-window.test.ts`), with `now = new Date("2026-12-06T10:00:00+01:00")`:

```ts
const at = (d: string, t = "12:00") => new Date(`${d}T${t}:00+01:00`);
test("the default window is today and yesterday; chat's is seven days", () => {
  assert.equal(contextOpen(at("2026-12-05"), now), true);
  assert.equal(contextOpen(at("2026-12-04"), now), false);
  assert.equal(contextOpen(at("2026-11-30"), now, CHAT_CONTEXT_WINDOW_DAYS), true);
  assert.equal(contextOpen(at("2026-11-29"), now, CHAT_CONTEXT_WINDOW_DAYS), false);
  assert.equal(contextOpen(at("2026-12-07"), now, CHAT_CONTEXT_WINDOW_DAYS), false);
  assert.equal(contextOpen(at("2026-12-06", "00:30"), now), true);
});
```

- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/purchase-context-window.test.ts`. Expected: FAIL, `CHAT_CONTEXT_WINDOW_DAYS` is not exported.
- [ ] **Step 3: Implement** the third parameter and the two constants; in `savePurchaseContext` pick the days and the message by `source === "chat"`.
- [ ] **Step 4: Extend the database test.** In `purchase-context-routes.test.ts` the purchase `ids.old` is four days old. Add a test (with the file's `skip`): `savePurchaseContext(me, ids.old, { kind: "planned", note: "said in chat" }, "chat")` returns `ok: true`, `context.source === "chat"`, `context.decidedBy === "user"`; the same call with `"card"` returns `{ ok: false, status: 400, error: CONTEXT_CLOSED_MESSAGE }`. Remove the row afterwards so later tests in the file see what they saw before.
- [ ] **Step 5: Edit `docs/SCORE.md`**, "Purchase context". Replace the "Later" sentence about `source: "chat"` being reserved with: chat is live (#146); it writes through `savePurchaseContext` with the same points, and may reach purchases from today and the six days before, while Today's card and the purchase screen keep the 2-day window. Add under "The 2-day window": a chat answer on a day that has settled changes that day's score, and can move the days after it by a point through calibration; the day is not shown as "for now" again.
- [ ] **Step 6: Verify.** `pnpm --filter @moosa/api exec tsx --test test/purchase-context-window.test.ts test/purchase-context-routes.test.ts`: pass (say if the database tests were skipped). `pnpm typecheck` clean.
- [ ] **Step 7: Commit** `git commit -m "let chat add purchase context seven days back"`.

---

### Task 3: What Moosa sees: recent purchases, refs and ready-made dates

**Goal and rationale:** to act on "yesterday's Wolt" the model must see the user's recent purchases, and code must map its pick back to a real row. The model gets positions (`p1`, `g1`, `n1`), never ids, and ready-to-say day words and dates, because the number guard blocks any number the model works out itself.

**Files:**
- Create: `apps/api/src/lib/moosa/purchases.ts`
- Modify: `apps/api/src/lib/moosa/ask.ts` (`AskPack`, `buildPack`, `loadPack`, `AskDeps.loadPack`)
- Test: `apps/api/test/moosa/purchases.test.ts` (new), `apps/api/test/moosa/ask.test.ts` (update)
- Read: `apps/api/src/lib/habits/claims.ts` (`shopName`), `apps/api/src/lib/habits/facts.ts` (`HabitRow`), `apps/api/src/lib/import/normalise.ts` (`FIXED_CATEGORIES`), `apps/api/src/lib/moosa/now.ts` (a bounded transactions query with `transactionFlags`), `apps/api/src/lib/patterns/store.ts` (`dbPatternStore.list`, `fineCategoriesOf`), `apps/api/src/lib/review/dates.ts` (`todayIn`), `apps/api/src/lib/score/util.ts` (`addDays`, `localParts`)

**Context and interactions:**
- `loadPack(userId, at)` today returns an `AskPack` built by `buildPack(now, review, week, habits, goals)`; `answerFor` and the test fakes use it through `AskDeps.loadPack`.
- `shopName(row)` returns the cleaned shop name, or null when the purchase has no known category, the name is over 40 characters or has four digits in a row. That is the privacy rule for names sent to the AI; reuse it, do not copy it.
- `getUserGoals` returns goals in no fixed order.
- The existing test "the pack holds the day's amounts and no dates or private text" asserts that the pack has no `YYYY-MM-DD` string. That promise is replaced: dates are now in the pack; ids must not be.

**Interfaces:**
- Produces, in `purchases.ts`:

```ts
export const RECENT_MAX = 40;
export type PurchaseRow = HabitRow & { id: string };
export type SaidKinds = Map<string, PurchaseContextKind | null>;
export type PackPurchase = { ref?: string; day: string; time: string | null; merchant: string | null; category: string | null; amount: string; currency: string; said?: PurchaseContextKind | null };
export function dayLabel(date: string, today: string): string;
export function purchaseTitle(row: PurchaseRow, today: string): string;
export function packPurchase(row: PurchaseRow, today: string): PackPurchase;
export function recentFor(rows: PurchaseRow[], said: SaidKinds, today: string): { recent: PackPurchase[]; purchases: Map<string, { id: string; title: string }> };
export async function loadPurchases(userId: string, from: string, to: string): Promise<PurchaseRow[]>;
export async function loadSaid(userId: string, ids: string[]): Promise<SaidKinds>;
```

- Produces, in `ask.ts`:

```ts
export type AskRefs = {
  purchases: Map<string, { id: string; title: string }>;
  goals: Map<string, Goal>;
  patterns: Map<string, { id: string; what: string }>;
};
export const NO_REFS: AskRefs;
export type Loaded = { pack: AskPack; refs: AskRefs };
// AskDeps.loadPack: (userId: string, at: Date) => Promise<Loaded>
// buildPack(now, review, week, habits, goals?, more?: { at: Date; recent: PackPurchase[]; patterns: { ref: string; what: string; seen: string; answer: string }[] })
```

- `AskPack` gains `today: { date, weekday, weekAgo, monthAgo, thisMonthFrom, lastMonthFrom, lastMonthTo }`, `recent: PackPurchase[]`, `patterns`, a `ref` on each goal and a `date` on each `week` entry.

**Invariants and failure behavior:**
- `dayLabel`: same date → `today`; one day before → `yesterday`; two to six days before → the weekday name (`Thursday`); anything else → `Thu 19 Nov` (`en-GB`, short weekday, day, short month, no comma).
- `packPurchase`: `merchant` is `shopName(row)`; `category` is `categoryWords(row.category)` or null; `time` is local `HH:MM` (Europe/Budapest), null when `row.dateOnly`; `amount` and `currency` as stored.
- `purchaseTitle`: `` `${merchant ?? category ?? "A purchase"} · ${formatMoney(Number(amount), currency)} · ${day}` ``, with the category's first letter upper-cased when it leads.
- `recentFor`: drops `fixedCost` rows, keeps the newest `RECENT_MAX`, newest first, refs `p1…` in that order, `said` from the map (null when absent).
- `loadPurchases`: the user's rows whose Budapest local day is in `[from, to]`, newest first, with `dateOnly` and `fixedCost` (the flag, or a category in `FIXED_CATEGORIES`), using a query bounded on `occurredAt` with a day of slack each side, then the local-day filter.
- `today` dates: `weekAgo` = date − 7, `monthAgo` = date − 30, `thisMonthFrom` = first of this month, `lastMonthFrom` / `lastMonthTo` = first and last day of the month before.
- Goals: sort by `id`, then refs `g1…`. Patterns: stored rows that are `active`, whose category is not in `fineCategoriesOf(rows)`, refs `n1…` by `key`; `what` is `` `${categoryWords(category)} on ${situation.label}` ``, `seen` is `` `${matched} of your last ${of} ${situation.label}` ``, `answer` is the verdict.
- `loadPack` loads recent with `loadPurchases(userId, addDays(today, -(CHAT_CONTEXT_WINDOW_DAYS - 1)), today)`. If the purchases or patterns read throws, the pack carries an empty list for that part and the question is still answered.

- [ ] **Step 1: Write the failing tests** in `test/moosa/purchases.test.ts`. A `row(over)` helper returns a `PurchaseRow` with `merchantName: "Wolt"`, `category: "delivery"`, `amount: "4890.00"`, `currency: "HUF"`, `occurredAt: new Date("2026-12-05T23:20:00+01:00")`, `dateOnly: false`, `fixedCost: false`.

```ts
const TODAY = "2026-12-06";
test("a day is said the way a person would", () => {
  assert.equal(dayLabel("2026-12-06", TODAY), "today");
  assert.equal(dayLabel("2026-12-05", TODAY), "yesterday");
  assert.equal(dayLabel("2026-12-03", TODAY), "Thursday");
  assert.equal(dayLabel("2026-11-30", TODAY), "Monday");
  assert.equal(dayLabel("2026-11-19", TODAY), "Thu 19 Nov");
});
test("a purchase is shaped for the model without ids or private names", () => {
  assert.deepEqual(packPurchase(row({}), TODAY), { day: "yesterday", time: "23:20", merchant: "Wolt", category: "food delivery", amount: "4890.00", currency: "HUF" });
  assert.equal(packPurchase(row({ category: null, merchantName: "Kovács Anna" }), TODAY).merchant, null);
  assert.equal(packPurchase(row({ dateOnly: true }), TODAY).time, null);
  assert.equal(packPurchase(row({ occurredAt: new Date("2026-12-06T00:30:00+01:00") }), TODAY).day, "today");
});
test("a title always names something", () => {
  assert.equal(purchaseTitle(row({}), TODAY), "Wolt · 4 890 Ft · yesterday");
  assert.equal(purchaseTitle(row({ merchantName: null }), TODAY), "Food delivery · 4 890 Ft · yesterday");
  assert.equal(purchaseTitle(row({ merchantName: null, category: null }), TODAY), "A purchase · 4 890 Ft · yesterday");
  assert.equal(purchaseTitle(row({ amount: "12.50", currency: "EUR" }), TODAY), "Wolt · 12.50 EUR · yesterday");
});
test("recent leaves fixed costs out, caps at forty and numbers from the newest", () => {
  const rows = [row({ id: "a" }), row({ id: "rent", fixedCost: true }), row({ id: "b" })];
  const { recent, purchases } = recentFor(rows, new Map([["b", "planned"]]), TODAY);
  assert.deepEqual(recent.map((r) => r.ref), ["p1", "p2"]);
  assert.equal(recent[1]?.said, "planned");
  assert.equal(purchases.get("p2")?.id, "b");
  const many = Array.from({ length: 45 }, (_, i) => row({ id: String(i) }));
  assert.equal(recentFor(many, new Map(), TODAY).recent.length, RECENT_MAX);
});
```

- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/purchases.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `purchases.ts`.**
- [ ] **Step 4: Update `ask.test.ts` first, then `ask.ts`.**
  - `fakes()`: `loadPack: async () => ({ pack, refs: NO_REFS })`.
  - Rename "the pack holds the day's amounts and no dates or private text" to "the pack holds the day's amounts and no ids or private text"; replace the `!/\d{4}-\d{2}-\d{2}/` assertion with `assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(json))`, and expect `pack.week.map((d) => [d.day, d.date, d.score])` to be `[["Thursday", "2026-12-03", 72], ["Friday", "2026-12-04", 41]]`.
  - New test: with `more = { at: new Date("2026-12-06T10:00:00+01:00"), recent: [{ ref: "p1", day: "yesterday", time: "23:20", merchant: "Wolt", category: "food delivery", amount: "4890.00", currency: "HUF", said: null }], patterns: [] }` and two goals defined in the test, passed with the larger id first, `buildPack(now, review, week, [], [second, first], more)` gives `today` equal to `{ date: "2026-12-06", weekday: "Sunday", weekAgo: "2026-11-29", monthAgo: "2026-11-06", thisMonthFrom: "2026-12-01", lastMonthFrom: "2026-11-01", lastMonthTo: "2026-11-30" }`, `recent` as passed, and goal refs `g1`, `g2` in id order whatever order the goals were passed in. Without `more`: `recent` and `patterns` are `[]`.
- [ ] **Step 5: Verify.** `pnpm --filter @moosa/api exec tsx --test test/moosa/purchases.test.ts test/moosa/ask.test.ts test/goal-chat.test.ts`: pass. `pnpm typecheck` clean.
- [ ] **Step 6: Commit** `git commit -m "show Moosa the last seven days of purchases with refs"`.

---

### Task 4: The question flow: new answer shape and the first card

**Goal and rationale:** the one Mistral call now also says "this is an action" or "I need a lookup". This task wires the new shape, the prompt and the purchase-context card. Goal and pattern actions keep today's behaviour until Tasks 8 and 9; a lookup is answered as "no data" until Task 7. After this task Moosa answers "yesterday's Wolt was planned" with a card.

**Files:**
- Create: `apps/api/src/lib/moosa/act.ts`
- Modify: `apps/api/src/lib/moosa/ask.ts` (`askSchema`, `ASK_TASK`, `answerFor`, `askMoosa`, `AskOutcome`, `recentQuestions`, `turnOf`), `docs/CONSENT.md` (the Ask Moosa row)
- Test: `apps/api/test/moosa/act.test.ts` (new), `apps/api/test/moosa/ask.test.ts` (update and extend)
- Read: the spec's "One question, step by step", "Actions" and the appendix (prompt paragraphs that passed a live probe)

**Context and interactions:**
- `answerFor` today: gates → `decide` (Clef) and `loadPack` in parallel → fixed lines for `goal`, `advice`, `other` at 0.7 or more → `d.ask({ question, history, ...pack })` → a `switch` on `kind`. `askMoosa` wraps the outcome in a `MoosaAnswer` and delivers one room message.
- Test fakes return `{ kind, body }` from `ask`. With the new schema every reply also has `lookup` and `action`; export `NO_LOOKUP` and `NO_ACTION` and use them in the fakes.
- `recentQuestions(messages, userId, at)` counts the user's messages in the last 10 minutes; a tap is a user message too and must not count. Its tests pass objects without `content`.
- `turnOf` turns a room message into a history turn; it must skip a tap and replay a card and a result as text.
- `lib/goal-chat.ts` imports `fetchThread`, `recentHistory`, `recentQuestions`, `HistoryTurn`, `ThreadMessage` from `ask.ts`. Their signatures may only grow by optional parts.
- Live findings (spec, Design validation): the model writes lines like "Got it, that Lidl trip was planned" before anything is saved, so its `body` is never shown for an action. With no history, "that was planned" picked the newest purchase; the card names the purchase, so the user sees the pick before saving.

**Interfaces:**
- Consumes: Task 1 (`MoosaCard`, `moosaProposalSchema`, `parseMoosaCard`, `PURCHASE_CONTEXT_LABELS`), Task 3 (`AskRefs`, `Loaded`, `PackPurchase`).
- Produces, in `ask.ts`:

```ts
export const askSchema = z.object({
  kind: z.enum(["answer", "no_data", "off_topic", "unsupported_claim", "today_pending", "lookup", "act"]),
  body: z.string(),
  lookup: z.object({ what: z.enum(["none", "purchases", "day", "pauses"]), from: z.string().nullable(), to: z.string().nullable(), merchant: z.string().nullable(), category: z.string().nullable() }),
  action: z.object({ type: z.enum(["none", "purchase_context", "goal_draft", "goal_remove", "pattern_answer"]), ref: z.string().nullable(), contextKind: z.enum([...PURCHASE_CONTEXT_KINDS, "unclear"]), verdict: z.enum(["none", "yes", "tweak", "fine"]) }),
});
export type AskReply = z.infer<typeof askSchema>;
export const NO_LOOKUP: AskReply["lookup"];   // what "none", the rest null
export const NO_ACTION: AskReply["action"];   // type "none", ref null, contextKind "unclear", verdict "none"
export function repliesToClarify(thread: ThreadMessage[], seq?: number): boolean;
// AskOutcome gains: cards?: MoosaCard[]
```

- Produces, in `act.ts`:

```ts
export const ASK_WHICH_KIND = "Was it planned, needed, a treat, a rough day, or did you just want it?";
export const ASK_PATTERNS_TAB = "I can't do that from here yet. You can answer it on the Patterns tab.";
export type ActContext = { question: string; pack: AskPack; refs: AskRefs };
export type Acted = { cards: MoosaCard[] } | { line: string; reason: "clarify" | "answered" | "goal" };
export function whichPurchase(recent: PackPurchase[]): string;
export function proposalsFor(action: AskReply["action"], ctx: ActContext): Acted;
```

**Invariants and failure behavior:**
- Order in `answerFor`: rate limit, length, `aiOn` (unchanged) → history → Clef **unless** `repliesToClarify(thread, seq)` → fixed lines for `advice` and `other`, and for now still for `goal` (Task 8 changes that) → the model call → the `switch`.
- Clef's `state.earlier` is the user's own turns only: `history.filter((t) => t.from === "user").map((t) => t.text)`.
- `repliesToClarify`: true when the newest message before `seq` that is sent by Moosa and parses as an answer has `reason === "clarify"`.
- `kind: "act"`: `proposalsFor(reply.action, ctx)`. Cards → `outcome.cards`. A line → an answer with that reason. `kind: "lookup"` → `ASK_NO_DATA` with reason `no_data` (until Task 7). `action.type === "none"` with `kind: "act"` → `ASK_FALLBACK`, reason `blocked`.
- `proposalsFor` in this task: `purchase_context` with a ref in `refs.purchases` and a real kind → one card `{ body: "Save this?", title: <the ref's title>, detail: PURCHASE_CONTEXT_LABELS[kind], confirm: "Save it", action: { type: "purchase_context", transactionId, kind, note: ctx.question.slice(0, 280) } }`. Unknown or null ref → `{ line: whichPurchase(pack.recent), reason: "clarify" }`. `unclear` → `{ line: ASK_WHICH_KIND, reason: "clarify" }`. `goal_draft` and `goal_remove` → `{ line: goalLine(), reason: "goal" }` (today's hand-off; move `goalLine` and `ASK_GOAL_LINES` where both files can use them without a cycle). `pattern_answer` → `{ line: ASK_PATTERNS_TAB, reason: "answered" }`.
- `whichPurchase(recent)`: with rows, `Which purchase do you mean? The latest are ${a}, ${b} and ${c}.` naming up to three as `${merchant ?? category} ${day}` (rows with neither are skipped; one row → "The latest is X."; two → "X and Y"); with none nameable, `"I don't see a purchase from the last 7 days to attach that to."` with reason `answered`.
- `askMoosa`: with cards, deliver one room message per card, `JSON.stringify({ type: "proposal", asked: seq ?? 0, ...card })`, and return the first card's `body`. No suggestion chips with cards.
- `recentQuestions`: accept an optional `content` on each message and skip a message whose content parses as a confirm.
- `turnOf`: the user's confirm → null; Moosa's proposal → `{ from: "moosa", text: `${body} ${title}${detail ? ` (${detail})` : ""}` }`; Moosa's result → `{ from: "moosa", text: body }`.
- `ASK_TASK`: replace the `kind` paragraph and extend the input paragraph with the appendix text of the spec; keep every other paragraph. Add to the `pauses` wording that a Pause is MoosPause stopping an online checkout, and to `purchase_context` that with no purchase named and none in the history, `ref` is null.

**Implementation guidance:** keep `act.ts` free of imports from `ask.ts` at run time (types only), so `ask.ts` can import it. `ASK_MODEL` and the temperature stay.

- [ ] **Step 1: Write the failing tests** in `test/moosa/act.test.ts`, with a `ctx` holding `recent` of three rows (`p1` Lidl today, `p2` Wolt yesterday, `p3` no merchant and no category) and `refs.purchases` for `p1` and `p2`:

```ts
const act = (over: Partial<AskReply["action"]>) => proposalsFor({ ...NO_ACTION, ...over }, ctx);
test("a named purchase and a reason become one card", () => {
  assert.deepEqual(act({ type: "purchase_context", ref: "p2", contextKind: "planned" }), { cards: [{
    body: "Save this?", title: "Wolt · 4 890 Ft · yesterday", detail: "Planned it", confirm: "Save it",
    action: { type: "purchase_context", transactionId: WOLT_ID, kind: "planned", note: "yesterday's Wolt was planned" } }] });
});
test("no purchase or no reason asks back instead of guessing", () => {
  assert.deepEqual(act({ type: "purchase_context", ref: "p9", contextKind: "planned" }), { line: "Which purchase do you mean? The latest are Lidl today and Wolt yesterday.", reason: "clarify" });
  assert.deepEqual(act({ type: "purchase_context", ref: "p2", contextKind: "unclear" }), { line: ASK_WHICH_KIND, reason: "clarify" });
  assert.equal(whichPurchase([]), "I don't see a purchase from the last 7 days to attach that to.");
});
test("a long message is cut to a note of 280", () => {
  const out = proposalsFor({ ...NO_ACTION, type: "purchase_context", ref: "p2", contextKind: "treat" }, { ...ctx, question: "x".repeat(300) });
  assert.equal("cards" in out && out.cards[0]?.action.type === "purchase_context" && out.cards[0].action.note?.length, 280);
});
```

- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/act.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `act.ts`.**
- [ ] **Step 4: Update and extend `ask.test.ts`** (write these before changing `ask.ts`):
  - Every faked `ask` reply gains `lookup: NO_LOOKUP, action: NO_ACTION`.
  - "a goal request hands off…": the Clef half stays; the model half becomes `ask: async () => ({ kind: "act", body: "x", lookup: NO_LOOKUP, action: { ...NO_ACTION, type: "goal_draft" } })` and still expects `reason: "goal"` and a line from `ASK_GOAL_LINES`.
  - New "an action is delivered as a card that names the question": `thread` empty, `ask` returns `act` / `purchase_context` / `p2` / `planned`, `loadPack` returns refs with `p2`; `askMoosa("u1", "yesterday's Wolt was planned", deps, at, 41)`; the one sent message parses with `moosaProposalSchema`, `asked === 41`, `title === "Wolt · 4 890 Ft · yesterday"`, and the function returns `"Save this?"`.
  - New "a reply to Moosa's own question skips the topic check": thread `[mine(3, 60_000, "that was planned"), { seq: 4, senderId: "moosa", time: ago(50_000), content: JSON.stringify({ type: "answer", body: "Which purchase do you mean?", reason: "clarify" }) }]`, `decide` throws if called; `askMoosa("u1", "the Wolt one", deps, at, 5)` reaches `ask` (`calls.asked.length === 1`).
  - New "the topic check sees only the user's earlier words": capture `decide`'s `state.earlier`; with a Moosa answer in the thread it holds the user's line only.
  - New "a tap is not a question": nine messages from `u1` with `content: '{"type":"confirm","seq":4}'` in the window → `recentQuestions` is 0; history built from a thread holding a confirm, a proposal and a result has no turn for the confirm, `"Save this? Wolt · 4 890 Ft · yesterday (Planned it)"` for the proposal and the result's body.
  - New "with the AI switch off nothing is loaded": `aiOn: async () => false`, `loadPack` and `ask` throw if called; the reply is `ASK_AI_OFF`.
  - New "a lookup is no data for now": `ask` returns `kind: "lookup"` → the sent answer has `reason: "no_data"` and body `ASK_NO_DATA`.
- [ ] **Step 5: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/ask.test.ts`. Expected: FAIL on the new tests and on type errors in the fakes.
- [ ] **Step 6: Implement the `ask.ts` changes.**
- [ ] **Step 7: Edit `docs/CONSENT.md`**, the "Ask Moosa (chat)" row. Replace "no merchant strings, calendar titles or Pause reasons" with what is true now: while the switch is on, Mistral also receives the purchases of the last 7 days (shop name, category, amount, day and time; a payment to a person has no name), the user's goals and the patterns Moosa noticed; berget.ai (Clef) receives only the user's own messages; Moosa's cards, with the purchase they name, are stored by the chat service like any message and removed by Clear.
- [ ] **Step 8: Verify.** `pnpm --filter @moosa/api exec tsx --test test/moosa/act.test.ts test/moosa/ask.test.ts test/goal-chat.test.ts`: pass. `pnpm typecheck` and `pnpm lint` clean.
- [ ] **Step 9: Commit** `git commit -m "answer an action with a card in ask moosa"`.

---

### Task 5: The tap: read the card back, check it, run it, answer

**Goal and rationale:** this is where something changes. The tap carries only a `seq`; the server reads its own card from the room, so nothing a client sends is trusted. After this task a tap on the Task 4 card saves the purchase context and Today reloads.

**Files:**
- Create: `apps/api/src/lib/moosa/confirm.ts`
- Modify: `apps/api/src/dotwire.ts` (`postSend`)
- Test: `apps/api/test/moosa/confirm.test.ts` (new)
- Read: `apps/api/src/lib/moosa/refresh.ts` (`refreshLater`), `apps/api/src/lib/review/after-answer.ts` (`dayAfterAnswer`), `apps/api/src/lib/purchase-context/service.ts`, `apps/api/src/lib/moosa/ask.ts` (`fetchThread`, the `deliver` default)

**Context and interactions:**
- `postSend` in `dotwire.ts` sends every user message in the user's inbox room to `askLater(senderUserId, ctx.content, seq)`. Moosa's own messages return earlier through `moosaPostSend`.
- `dotwire.getMessages(roomId, { asUserId, beforeSeq, afterSeq, limit })` returns `{ messages: { seq, time, senderId, content }[] }`.
- `refreshLater(userId)` sends the system refresh message that makes the phone reload the review and the purchases.
- `dayAfterAnswer(userId, date, now)` returns `{ date, score, tier, provisional, askAbout, askLeft, askTotal }` from stored data, with no AI call.
- A proposal counts only when dotwire says its sender is `MOOSA_SENDER_ID`: users send as themselves.

**Interfaces:**
- Consumes: Task 1 shapes, Task 2 (`savePurchaseContext` with `"chat"`, `CHAT_CONTEXT_CLOSED_MESSAGE`), Task 3 (`dayLabel`).
- Produces, in `confirm.ts`:

```ts
export const CARD_GONE = "I can't find that card any more.";
export const CARD_SUPERSEDED = "That card is from an earlier question. Ask me again.";
export const CARD_EXPIRED = "That card has expired. Ask me again.";
export const ACT_FAILED = "That didn't go through. Try again.";
export const PURCHASE_GONE = "I can't find that purchase any more.";
export type Ran = { ok: boolean; body: string; then?: MoosaCard[] };
export type RunDeps = { saveContext: typeof savePurchaseContext; dayAfter: typeof dayAfterAnswer; now: () => Date };
export async function runAction(userId: string, card: MoosaProposal, deps?: Partial<RunDeps>): Promise<Ran>;
export type ConfirmDeps = {
  messageAt: (userId: string, seq: number) => Promise<ThreadMessage | null>;
  messagesAfter: (userId: string, seq: number) => Promise<ThreadMessage[]>;
  run: (userId: string, card: MoosaProposal) => Promise<Ran>;
  deliver: (userId: string, content: string) => Promise<unknown>;
  refresh: (userId: string) => void;
  now: () => Date;
};
export async function confirmAction(userId: string, seq: number, deps?: Partial<ConfirmDeps>): Promise<MoosaResult | null>;
export function confirmLater(userId: string, seq: number): void;
export function inboxRoute(content: string): { to: "confirm"; seq: number } | { to: "ask" };
```

**Invariants and failure behavior** (`confirmAction`, in this order):
1. One run at a time per `userId` and `seq`: an in-memory map of running promises; a second call while one runs waits for it and returns null.
2. `messageAt(userId, seq)`: must exist, have `senderId === MOOSA_SENDER_ID` and parse as a proposal. Otherwise send and return `{ type: "result", seq, ok: false, body: CARD_GONE, action: null }`.
3. `messagesAfter(userId, seq)` (up to 100): an `ok` result for this `seq` from Moosa → return null, send nothing. A Moosa proposal with `asked` greater than this card's → `CARD_SUPERSEDED`. `now − card time > MOOSA_PROPOSAL_TTL_MS` → `CARD_EXPIRED`. Both are `ok: false` results with the card's action type.
4. `run(userId, card)`. If it throws → `ok: false`, `ACT_FAILED`.
5. Send the result `{ type: "result", seq, ok, body, action: card.action.type }`; then each card in `then` as a proposal with the same `asked` as the confirmed card; then `refresh(userId)` when `ok`.
- A failed delivery is logged with `console.warn("[moosa] result undelivered")` and never thrown; the write has happened.
- `runAction`, `purchase_context`: `saveContext(userId, transactionId, { kind, note }, "chat")`. `ok` → body `` `Saved. ${card.title}: ${card.detail}.` ``, and, only when the saved `date` is before today (Budapest) and `dayAfter(...)` gives a score, plus `` ` ${Day}'s score is now ${score}.` `` where `Day` is `dayLabel(date, today)` with its first letter upper-cased. Status 400 → `CHAT_CONTEXT_CLOSED_MESSAGE`; 404 → `PURCHASE_GONE`. Every other action type → `{ ok: false, body: ACT_FAILED }` until Tasks 8 and 9. If `dayAfter` throws, the body is the saved line without the score.
- `inboxRoute`: `{ to: "confirm", seq }` only when `parseMoosaCard(content)?.type === "confirm"`; anything else, including a pasted proposal, is `{ to: "ask" }`.
- `dotwire.ts`: in the inbox-room branch, `const r = inboxRoute(ctx.content)`; `confirm` → `confirmLater(senderUserId, r.seq)`, else `askLater` as today.

**Implementation guidance:** defaults for `messageAt` and `messagesAfter` use `dotwire.getMessages` on `inboxRoomId(userId)` with `beforeSeq: seq + 1, limit: 1` (accept the message only if its `seq` matches) and `afterSeq: seq, limit: 100`; import `../../dotwire` lazily inside the functions, as `ask.ts` does, to avoid a cycle. `confirmLater` is `void confirmAction(...)` with a `catch` that logs.

- [ ] **Step 1: Write the failing tests** in `test/moosa/confirm.test.ts`. Helpers: `card(seq, asked, action?)` builds a Moosa proposal message at `seq` with a `time`; `deps(over)` returns fakes that record `sent` and `refreshed` and whose `run` returns `{ ok: true, body: "Saved." }`.

```ts
test("a tap on Moosa's card runs it once and answers", async () => {
  const d = deps({ messageAt: async () => card(8, 7) });
  const r = await confirmAction("u1", 8, d.deps);
  assert.deepEqual(r, { type: "result", seq: 8, ok: true, body: "Saved.", action: "purchase_context" });
  assert.equal(d.ran.length, 1); assert.deepEqual(d.refreshed, ["u1"]);
  assert.deepEqual(JSON.parse(d.sent[0] ?? ""), r);
});
test("a card that is missing, not Moosa's or not a card is refused", async () => {
  for (const found of [null, { ...card(8, 7), senderId: "u1" }, { seq: 8, senderId: "moosa", time: T, content: '{"type":"answer","body":"x"}' }]) {
    const d = deps({ messageAt: async () => found });
    assert.deepEqual(await confirmAction("u1", 8, d.deps), { type: "result", seq: 8, ok: false, body: CARD_GONE, action: null });
    assert.equal(d.ran.length, 0);
  }
});
test("done, superseded and expired cards do nothing", async () => {
  const done = deps({ messageAt: async () => card(8, 7), messagesAfter: async () => [result(9, 8, true)] });
  assert.equal(await confirmAction("u1", 8, done.deps), null); assert.equal(done.sent.length, 0);
  const failedBefore = deps({ messageAt: async () => card(8, 7), messagesAfter: async () => [result(9, 8, false)] });
  assert.equal((await confirmAction("u1", 8, failedBefore.deps))?.ok, true);
  const newer = deps({ messageAt: async () => card(8, 7), messagesAfter: async () => [card(12, 11)] });
  assert.equal((await confirmAction("u1", 8, newer.deps))?.body, CARD_SUPERSEDED);
  const sibling = deps({ messageAt: async () => card(8, 7), messagesAfter: async () => [card(9, 7)] });
  assert.equal((await confirmAction("u1", 8, sibling.deps))?.ok, true);
  const old = deps({ messageAt: async () => card(8, 7), now: () => new Date(Date.parse(T) + MOOSA_PROPOSAL_TTL_MS + 1) });
  assert.equal((await confirmAction("u1", 8, old.deps))?.body, CARD_EXPIRED);
});
test("two taps at once run once; a throw is a calm line", async () => {
  const d = deps({ messageAt: async () => card(8, 7), run: async () => { await new Promise((r) => setTimeout(r, 20)); d.ran.push(1); return { ok: true, body: "Saved." }; } });
  const [a, b] = await Promise.all([confirmAction("u1", 8, d.deps), confirmAction("u1", 8, d.deps)]);
  assert.equal(d.ran.length, 1); assert.ok((a === null) !== (b === null));
  const boom = deps({ messageAt: async () => card(8, 7), run: async () => { throw new Error("db"); } });
  assert.deepEqual(await confirmAction("u1", 8, boom.deps), { type: "result", seq: 8, ok: false, body: ACT_FAILED, action: "purchase_context" });
  assert.deepEqual(boom.refreshed, []);
});
test("saving context says what was saved and the day's new score", async () => {
  const saved = { ok: true as const, context: null, date: "2026-12-05" };
  const run = (over = {}) => runAction("u1", proposal(), { saveContext: async () => saved, dayAfter: async () => ({ score: 38 }) as never, now: () => new Date("2026-12-06T10:00:00+01:00"), ...over });
  assert.deepEqual(await run(), { ok: true, body: "Saved. Wolt · 4 890 Ft · yesterday: Planned it. Yesterday's score is now 38." });
  assert.equal((await run({ saveContext: async () => ({ ...saved, date: "2026-12-06" }) })).body, "Saved. Wolt · 4 890 Ft · yesterday: Planned it.");
  assert.equal((await run({ dayAfter: async () => { throw new Error("x"); } })).body, "Saved. Wolt · 4 890 Ft · yesterday: Planned it.");
  assert.deepEqual(await run({ saveContext: async () => ({ ok: false, status: 400, error: "x" }) }), { ok: false, body: CHAT_CONTEXT_CLOSED_MESSAGE });
  assert.deepEqual(await run({ saveContext: async () => ({ ok: false, status: 404, error: "x" }) }), { ok: false, body: PURCHASE_GONE });
});
test("only a confirm is routed to the executor", () => {
  assert.deepEqual(inboxRoute('{"type":"confirm","seq":8}'), { to: "confirm", seq: 8 });
  for (const text of ["why was yesterday red?", '{"type":"proposal","asked":1}', JSON.stringify(JSON.parse(card(8, 7).content)), "{"])
    assert.deepEqual(inboxRoute(text), { to: "ask" });
});
```

- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/confirm.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `confirm.ts`** and the branch in `dotwire.ts`.
- [ ] **Step 4: Verify.** `pnpm --filter @moosa/api exec tsx --test test/moosa/confirm.test.ts test/moosa/ask.test.ts test/routes-auth.test.ts`: pass. `pnpm typecheck`, `pnpm lint` clean.
- [ ] **Step 5: Commit** `git commit -m "run a confirmed card and answer in the thread"`.

---

### Task 6: Cards on the phone

**Goal and rationale:** show Moosa's card with one button, send the tap over dotwire, show the result, and reload what changed. After this task the issue's smallest version works end to end.

**Files:**
- Create: `apps/mobile/components/moosa/ActionCard.tsx`
- Modify: `apps/mobile/lib/inbox.ts`, `apps/mobile/app/(app)/moosa.tsx`
- Test: `apps/mobile/test/inbox.test.ts` (extend)
- Read: `apps/mobile/components/ui/` (`Card`, `Button`, `Text`), `apps/mobile/lib/goal-chat.ts` (how "only the newest drafts are live" is done), `apps/mobile/lib/{goals,review,transactions,patterns-data}.ts` (query keys)

**Context and interactions:**
- `threadItems(messages, userId)` builds the thread from room messages; a Moosa message becomes an item when `moosaBody` can read it, and the user's messages become plain bubbles. `awaitingAnswer(items, ackSeq)` keeps the typing dots until a Moosa answer newer than the ack arrives. `hintItem` and the tests around it must keep working.
- `useRoom(inbox).send(content, { idempotencyKey })` sends a room message.
- `useMoosaInbox` (mounted on Today) already reloads the review and purchases on the server's refresh message. This screen also invalidates directly, so it does not depend on Today being mounted.

**Interfaces:**
- Consumes: Task 1 (`parseMoosaCard`, `MOOSA_PROPOSAL_TTL_MS`, `MoosaActionType`).
- Produces, in `inbox.ts`:

```ts
export type CardState = "open" | "done" | "failed" | "closed";
// ThreadItem gains kind "proposal" and: card?: { title: string; detail: string | null; confirm: string; action: MoosaActionType; asked: number; state: CardState; results: number }
export function threadItems(messages: InboxMessage[], userId: string | undefined, now?: Date): ThreadItem[];
export function confirmKey(seq: number, results: number): string;        // `confirm:${seq}:${results}`
export function touchedBy(action: MoosaActionType | null): ("goals" | "review" | "transactions" | "patterns")[];
```

**Invariants and failure behavior:**
- A Moosa proposal → `{ kind: "proposal", from: "moosa", body, card }`. A Moosa result → an answer bubble with its `body`, and it sets its card's state: `ok` → `done`; not ok → `failed`; `results` counts the results that card has. The user's confirm message is no item.
- `closed`: the card is not `done` and either a later proposal has a larger `asked`, or it is older than `MOOSA_PROPOSAL_TTL_MS` (by the message's `time` against `now`; no `time` → not expired). `done` wins over `closed`; `closed` wins over `failed`.
- `awaitingAnswer` also ends on a proposal newer than the ack.
- `touchedBy`: `purchase_context` → `["review", "transactions"]`; the three goal actions → `["goals", "review"]`; `pattern_answer` → `["patterns", "review"]`; null → `[]`.
- `ActionCard` props: `{ title, detail, confirm, state, busy, onConfirm }`. `open` and `failed` show the button (`busy` shows it loading and disabled); `done` shows the text "Done" instead; `closed` shows no button.
- Screen: the tap calls `send(JSON.stringify({ type: "confirm", seq }), { idempotencyKey: confirmKey(seq, card.results) })` and marks that `seq` busy until its result count grows or 20 seconds pass; a failed send clears busy and shows the existing "Couldn't send. Try again." under the input. A new `ok` result with `seq` above the screen's fresh mark invalidates the keys from `touchedBy`.
- Copy: the hero line becomes "Ask about your spending, or tell Moosa what to change."; add "Yesterday's delivery was planned" as a fourth entry of `SUGGESTIONS`.

- [ ] **Step 1: Write the failing tests** in `test/inbox.test.ts`, with helpers `proposal(seq, asked, time?)`, `result(seq, of, ok)` and `tap(seq, of)` (a user message with a confirm):

```ts
test("a proposal is a card, a tap is no bubble, a result closes the card", () => {
  const items = threadItems([proposal(4, 3), tap(5, 4), result(6, 4, true)], "u1");
  assert.deepEqual(items.map((i) => i.kind), ["proposal", "answer"]);
  assert.equal(items[0]?.card?.state, "done");
  assert.equal(threadItems([proposal(4, 3), result(6, 4, false)], "u1")[0]?.card?.state, "failed");
  assert.equal(threadItems([proposal(4, 3), result(6, 4, false)], "u1")[0]?.card?.results, 1);
});
test("a card from an earlier question, or over a day old, is closed", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  assert.equal(threadItems([proposal(4, 3), proposal(8, 7)], "u1")[0]?.card?.state, "closed");
  assert.equal(threadItems([proposal(4, 3), proposal(5, 3)], "u1")[0]?.card?.state, "open");
  assert.equal(threadItems([proposal(4, 3, "2026-12-05T11:00:00Z")], "u1", now)[0]?.card?.state, "closed");
  assert.equal(threadItems([proposal(4, 3, "2026-12-05T13:00:00Z")], "u1", now)[0]?.card?.state, "open");
  assert.equal(threadItems([proposal(4, 3), result(5, 4, true), proposal(8, 7)], "u1")[0]?.card?.state, "done");
});
test("a pasted card from the user is only text", () => {
  const pasted = { ...proposal(4, 3), senderId: "u1" };
  assert.equal(threadItems([pasted], "u1")[0]?.kind, "message");
});
test("typing ends on a card, and a retry gets a new key", () => {
  assert.equal(awaitingAnswer(threadItems([proposal(4, 3)], "u1"), 3), false);
  assert.equal(confirmKey(4, 0), "confirm:4:0"); assert.equal(confirmKey(4, 1), "confirm:4:1");
  assert.deepEqual(touchedBy("goal_remove"), ["goals", "review"]); assert.deepEqual(touchedBy(null), []);
});
```

- [ ] **Step 2: Run** `pnpm --filter @moosa/mobile exec tsx --test test/inbox.test.ts`. Expected: FAIL on the new tests.
- [ ] **Step 3: Implement** the `inbox.ts` changes, `ActionCard.tsx` and the screen wiring.
- [ ] **Step 4: Verify.** `pnpm --filter @moosa/mobile exec tsx --test test/inbox.test.ts test/goal-chat.test.ts`: pass. `pnpm typecheck`, `pnpm lint` clean.
- [ ] **Step 5 (higher-capability testing): run the real thing.** Local API with `.env` keys (`pnpm --filter @moosa/api dev`), the app pointed at it (`EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_DOTWIRE_URL`), a seeded persona with a purchase from yesterday. In Ask Moosa send "yesterday's delivery was planned": a card names that purchase; tap "Save it": the card shows "Done", a line starting "Saved." arrives, and Today's score for yesterday has changed. On a persona reset the same morning with the goal "limit, delivery, 10 000 Ft a week", Márton's check of 5 Dec gives the numbers to expect on Sun 6 Dec: yesterday is 33 and asks about a Wolt purchase; "planned" moves it to 47 (the seed is dated from the reset, so a persona reset the evening before has an empty yesterday). Tap twice quickly on a fresh card: one result. With the AI switch off, the same message gets the Settings line and no card. Use `agent-browser` for anything in a browser; do not install other browser tooling. Report exactly what was run and seen, and what could not be run.
- [ ] **Step 6: Commit** `git commit -m "show action cards in ask moosa and confirm with a tap"`.

---

### Task 7: Lookups

**Goal and rationale:** "what did I spend on delivery last month?" needs data the pack does not hold. The model asks for a lookup, code checks and runs it, and the model answers once more with the result. Read-only and bounded.

**Files:**
- Create: `apps/api/src/lib/moosa/lookup.ts`
- Modify: `apps/api/src/lib/moosa/ask.ts` (`AskDeps`, `answerFor`, `guardAnswer`), `docs/CONSENT.md`
- Test: `apps/api/test/moosa/lookup.test.ts` (new), `apps/api/test/moosa/ask.test.ts` (extend)
- Read: `apps/api/src/lib/review/service.ts` (`getReviewDays`), `apps/api/src/lib/review/insight.ts` (`insightInput`), `apps/api/src/lib/pause/store.ts` (`listChecks`)

**Context and interactions:**
- `getReviewDays(userId, from, to)` returns `{ days: { review, purchases }[] }` without an AI insight call. `insightInput(review)` shapes a review the way `yesterday` is shaped in the pack (null while learning).
- `listChecks(userId, { limit })` returns Pause checks with `site`, `createdAt` and `reflection: { reason, decision } | null`.
- `guardAnswer(body, pack)` allows only numbers found in `JSON.stringify(pack)`.
- Task 4 answers `kind: "lookup"` with `ASK_NO_DATA`; this task replaces that.

**Interfaces:**
- Consumes: Task 3 (`loadPurchases`, `loadSaid`, `packPurchase`, `PurchaseRow`, `AskRefs`), Task 4 (`AskReply`).
- Produces, in `lookup.ts`:

```ts
export const LOOKUP_MAX_ROWS = 30; export const LOOKUP_MAX_DAYS = 31; export const LOOKUP_BACK_DAYS = 92;
export const LOOKUP_DEFAULT_DAYS = 30; export const DAY_BACK_DAYS = 28; export const PAUSES_MAX = 10;
export function clampRange(from: string | null, to: string | null, today: string): { from: string; to: string };
export type LookupDeps = {
  purchases: (userId: string, from: string, to: string) => Promise<PurchaseRow[]>;
  day: (userId: string, date: string) => Promise<Record<string, unknown> | null>;
  pauses: (userId: string) => Promise<{ at: string; site: string; decision: string | null; reason: string | null }[]>;
};
export async function runLookup(userId: string, lookup: AskReply["lookup"], at: Date, refs: AskRefs, deps?: Partial<LookupDeps>): Promise<Record<string, unknown>>;
```

- `AskDeps` gains `lookup: (userId: string, lookup: AskReply["lookup"], at: Date, refs: AskRefs) => Promise<Record<string, unknown>>`.
- `guardAnswer(body: string, allowed: unknown): boolean` (same behaviour, wider type).

**Invariants and failure behavior:**
- `clampRange`: a value that is not `YYYY-MM-DD` counts as missing. `to` missing or after today → today. `from` missing → `to` − (`LOOKUP_DEFAULT_DAYS` − 1). `from` after `to` → swapped. `from` before today − `LOOKUP_BACK_DAYS` → that day; if `to` is also before it → both that day. A range longer than `LOOKUP_MAX_DAYS` keeps its last 31 days.
- `purchases`: rows in the clamped range, fixed costs left out; `category` kept only when it is one of `CATEGORY_PRESETS` (compared on the stored key); `merchant` is a case-insensitive substring match on the cleaned shop name. Result: `{ what: "purchases", from, to, category?, merchant?, count, total, currency, rows }`: `count` and `total` (two decimals, the most common currency, other currencies not summed) over every match; `rows` the newest `LOOKUP_MAX_ROWS` as `packPurchase` rows, with `ref` added for a row that is in `refs.purchases`.
- `day`: `from` must be a date from today − `DAY_BACK_DAYS` up to yesterday, else `{ what: "day", count: 0 }`. Result: `{ what: "day", day: dayLabel, date, review, rows }`; a null review → `count: 0`.
- `pauses`: `{ what: "pauses", count, rows: [{ day, site, decision, reason }] }`, newest first, at most `PAUSES_MAX`.
- Any throw inside → `{ what, count: 0 }`.
- `answerFor`: on `kind: "lookup"` with `what !== "none"`: `found = await d.lookup(...)`; call `d.ask({ question, history, ...pack, lookupDone: true, found })`; a second `lookup` → `ASK_NO_DATA`, reason `no_data`; otherwise the usual `switch`, with `guardAnswer(body, { ...pack, found })`. An `act` reply after a lookup is handled as an action (a row inside the 7-day window carries its `ref`).

- [ ] **Step 1: Write the failing tests** in `test/moosa/lookup.test.ts` (`today = "2026-12-06"`):

```ts
test("a range is always usable", () => {
  assert.deepEqual(clampRange("2026-11-01", "2026-11-30", today), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(clampRange(null, null, today), { from: "2026-11-07", to: "2026-12-06" });
  assert.deepEqual(clampRange("2026-11-30", "2026-11-01", today), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(clampRange("2026-12-01", "2027-01-01", today), { from: "2026-12-01", to: "2026-12-06" });
  assert.deepEqual(clampRange("last month", "soon", today), { from: "2026-11-07", to: "2026-12-06" });
  assert.deepEqual(clampRange("2026-01-01", "2026-12-06", today), { from: "2026-11-06", to: "2026-12-06" });
  assert.deepEqual(clampRange("2026-01-01", "2026-02-01", today), { from: "2026-09-05", to: "2026-09-05" });
});
test("purchases are counted and summed in code", async () => {
  const rows = [row({ id: "a", amount: "5680.00" }), row({ id: "b", amount: "6800.00" }), row({ id: "c", category: "groceries", merchantName: "Lidl", amount: "900.00" }), row({ id: "rent", fixedCost: true })];
  const found = await runLookup("u1", { what: "purchases", from: "2026-11-01", to: "2026-11-30", merchant: null, category: "delivery" }, at, NO_REFS, { purchases: async () => rows });
  assert.equal(found.count, 2); assert.equal(found.total, "12480.00");
  const byShop = await runLookup("u1", { what: "purchases", from: null, to: null, merchant: "lidl", category: "nonsense" }, at, NO_REFS, { purchases: async () => rows });
  assert.equal(byShop.count, 1);
  const none = await runLookup("u1", { what: "purchases", from: null, to: null, merchant: null, category: null }, at, NO_REFS, { purchases: async () => { throw new Error("db"); } });
  assert.deepEqual(none, { what: "purchases", count: 0 });
});
test("a day must be a past day inside four weeks", async () => {
  const day = async () => ({ score: 44 });
  assert.equal((await runLookup("u1", { ...NO_LOOKUP, what: "day", from: "2026-12-01" }, at, NO_REFS, { day, purchases: async () => [] })).day, "Tuesday");
  for (const from of ["2026-12-06", "2026-10-01", null, "tuesday"])
    assert.deepEqual(await runLookup("u1", { ...NO_LOOKUP, what: "day", from }, at, NO_REFS, { day, purchases: async () => [] }), { what: "day", count: 0 });
});
```

- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/lookup.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `lookup.ts`.**
- [ ] **Step 4: Extend `ask.test.ts`**: replace "a lookup is no data for now" with
  - "a lookup is run and the model answers from what was found": first `ask` reply `kind: "lookup"`, `what: "purchases"`; faked `lookup` returns `{ what: "purchases", count: 12, total: "61240.00", rows: [] }`; second reply `{ kind: "answer", body: "12 orders, 61 240 Ft in all." }`; the sent answer is that body, `calls.asked[1].lookupDone === true` and `calls.asked[1].found.count === 12`.
  - "a second lookup is no data": both replies are `lookup` → `ASK_NO_DATA`, and `ask` was called exactly twice.
  - "a number that is in neither the pack nor what was found is blocked": second reply says "99 999 Ft" → `ASK_FALLBACK`, reason `blocked`.
- [ ] **Step 5: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/ask.test.ts`. Expected: FAIL on the three new tests.
- [ ] **Step 6: Implement the `ask.ts` changes.** Add to `docs/CONSENT.md`'s Ask Moosa row: when a question needs it, Mistral also receives up to 30 older purchases in the same form with their count and total, one past day's score reasons, or the reasons written at the last 10 Pauses.
- [ ] **Step 7: Verify.** `pnpm --filter @moosa/api exec tsx --test test/moosa/lookup.test.ts test/moosa/ask.test.ts`: pass. `pnpm typecheck`, `pnpm lint` clean.
- [ ] **Step 8: Commit** `git commit -m "let Moosa look up older purchases, a past day and Pause reasons"`.

---

### Task 8: Goals in the thread

**Goal and rationale:** a goal request is handled where it is asked. Moosa drafts with the existing drafter, decides in code whether the draft changes a goal the user has or adds one, and offers a card; "remove my delivery goal" gets a remove card. The goal chat stays as it is.

**Files:**
- Create: `apps/api/src/lib/goals.ts`
- Modify: `apps/api/src/routes/goals.ts` (use the lib; same responses), `apps/api/src/lib/moosa/act.ts`, `apps/api/src/lib/moosa/ask.ts` (`AskDeps.draft`, the `goal` branches, `turnOf`), `apps/api/src/lib/moosa/confirm.ts` (`runAction`, `RunDeps`)
- Test: `apps/api/test/moosa/act.test.ts`, `apps/api/test/moosa/ask.test.ts`, `apps/api/test/moosa/confirm.test.ts` (extend)
- Read: `apps/api/src/lib/goal-draft.ts` (`draftGoals`, `GoalDraftResult`), `apps/api/src/lib/goal-chat.ts` (`goalTurn`), `apps/api/src/lib/score/days.ts` (`categoryKey`)

**Context and interactions:**
- `routes/goals.ts` holds `toRow` and the insert, update and delete inline; the phone calls `POST /api/goals`, `PATCH /api/goals/:id`, `DELETE /api/goals/:id` (201 with the goal, 200 with the goal, 204). Nothing on the server stops a fourth goal or deleting the last one; the phone does. The app drops into onboarding with no goals, so chat must refuse both.
- `draftGoals(text, today, history)` returns `{ goals: CreateGoal[]; body? }` or `{ followUp: string }`. With a history turn that holds a drafted goal as JSON (the way `goalTurn` replays `goal_drafts`: the goal without `originalWords`, in an array), it tweaks that goal on "make it 8000". It has keyword rules for when the model is unavailable.
- Task 4 left `goal_draft` and `goal_remove` on the goal-chat hand-off, and Clef's `goal` on the fixed line. Both go now.

**Interfaces:**
- Produces, in `lib/goals.ts`:

```ts
export const MAX_GOALS = 3;
export const toRow: (goal: CreateGoal) => { type: CreateGoal["type"]; originalWords: string; details: Record<string, unknown> };
export async function addGoal(userId: string, goal: CreateGoal): Promise<Goal>;
export async function updateGoal(userId: string, id: string, goal: CreateGoal): Promise<Goal | null>;
export async function removeGoal(userId: string, id: string): Promise<boolean>;
```

- Produces, in `act.ts`:

```ts
export const ASK_WHICH_GOAL = "Which goal do you mean?";
export const ASK_ONLY_GOAL = "That's your only goal, and Moosa needs one. I can change it instead.";
export const ASK_GOALS_FULL = "You already have three goals. Tell me which one this should replace, or remove one first.";
export function goalLine(goal: CreateGoal): string;
export function targetFor(draft: CreateGoal, goals: Goal[]): Goal | null;
export function goalCards(drafts: CreateGoal[], goals: Goal[]): Acted;
// ActContext gains: goals: Goal[]
```

- `AskDeps` gains `draft: typeof draftGoals`. `RunDeps` gains `goals: (userId: string) => Promise<Goal[]>` (default `getUserGoals`), `addGoal: typeof addGoal`, `updateGoal: typeof updateGoal`, `removeGoal: typeof removeGoal`.

**Invariants and failure behavior:**
- `goalLine`: limit → `` `At most ${formatMoney(cap)} a ${period} on ${categoryWords(subject)}` ``; swap → `` `${Situation}: ${categoryWords(prefer)} instead of ${categoryWords(avoid)}` `` with the situation's first letter upper-cased; save_toward → `` `Save ${formatMoney(target)} by ${date}` `` with the date as `1 June 2027` (`en-GB`, UTC).
- `targetFor`: limit → the user's limit goal with the same `categoryKey(subject)`; swap → the swap goal with the same `categoryKey(avoid)`; save_toward → the user's save_toward goal when there is exactly one; else null.
- `goalCards`: for each draft in order, a target → `{ body: "Change this goal?", title: goalLine(draft), detail: `replaces: ${goalLine(target)}`, confirm: "Change it", action: { type: "goal_update", goalId, goal: draft } }`; no target and `goals.length + adds so far < MAX_GOALS` → `{ body: "Add this goal?", title: goalLine(draft), detail: null, confirm: "Add it", action: { type: "goal_add", goal: draft } }`; otherwise that draft gets no card. No cards at all → `{ line: ASK_GOALS_FULL, reason: "answered" }`.
- `proposalsFor`: `goal_remove` with a ref in `refs.goals`: one goal only → `{ line: ASK_ONLY_GOAL, reason: "answered" }`; else `{ body: "Remove this goal?", title: goalLine(goal), detail: null, confirm: "Remove it", action: { type: "goal_remove", goalId } }`. No ref → `{ line: ASK_WHICH_GOAL, reason: "clarify" }`. `goal_draft` is handled in `answerFor`, because it needs the drafter.
- `answerFor`: Clef's `goal` at 0.7 or more no longer returns; remember it. On `action.type === "goal_draft"`, **or** when the model call returned null and Clef said `goal`: `d.draft(question, localDate(at), history)`; `{ followUp }` → an answer with that text, reason `answered`; `{ goals }` → `goalCards(goals, userGoals)`. The model returning null without Clef's `goal` stays `ASK_FALLBACK`.
- `turnOf`: a Moosa proposal whose action is `goal_add` or `goal_update` replays as `JSON.stringify([goalWithoutOriginalWords])`.
- `runAction`: `goal_add` → refuse with "You already have three goals. Remove one first." at `MAX_GOALS`, else add → `` `Done. “${goalLine}” is one of your goals now.` ``. `goal_update` → null from `updateGoal` → "I can't find that goal any more."; else `` `Done. Your goal now reads: ${goalLine}.` ``. `goal_remove` → one goal left → `ASK_ONLY_GOAL`; not found → "I can't find that goal any more."; else `` `Removed “${goalLine}”.` `` (read the goal before deleting, for its line).
- The route keeps its exact responses: 201 with the goal, 200 with the goal or 404 `{ error: "Goal not found" }`, 204 or 404.

- [ ] **Step 1: Write the failing tests.** In `act.test.ts`, with `delivery` (limit, subject "delivery", 10 000 a week) and `gym` (swap, avoid "fast_food") as the user's goals:

```ts
test("a goal reads as one line", () => {
  assert.equal(goalLine(limit("delivery", "8000", "week")), "At most 8 000 Ft a week on food delivery");
  assert.equal(goalLine(swap("gym days", "fast_food", "groceries")), "Gym days: groceries instead of fast food");
  assert.equal(goalLine(save("100000", "2027-06-01")), "Save 100 000 Ft by 1 June 2027");
});
test("a draft about something the user already has a goal for changes it; otherwise it is added", () => {
  const changed = goalCards([limit("delivery", "8000", "week")], [delivery, gym]);
  assert.ok("cards" in changed);
  assert.deepEqual(changed.cards[0], { body: "Change this goal?", title: "At most 8 000 Ft a week on food delivery", detail: "replaces: At most 10 000 Ft a week on food delivery", confirm: "Change it", action: { type: "goal_update", goalId: delivery.id, goal: limit("delivery", "8000", "week") } });
  const added = goalCards([limit("coffee", "5000", "week")], [delivery, gym]);
  assert.ok("cards" in added && added.cards[0]?.action.type === "goal_add" && added.cards[0].confirm === "Add it");
  assert.deepEqual(goalCards([limit("coffee", "5000", "week")], [delivery, gym, saveGoal]), { line: ASK_GOALS_FULL, reason: "answered" });
  const two = goalCards([limit("coffee", "5000", "week"), limit("bars", "9000", "week")], [delivery, gym]);
  assert.ok("cards" in two && two.cards.length === 1);
});
test("removing asks which, refuses the last, or offers a card", () => {
  assert.deepEqual(act({ type: "goal_remove", ref: null }), { line: ASK_WHICH_GOAL, reason: "clarify" });
  assert.deepEqual(proposalsFor({ ...NO_ACTION, type: "goal_remove", ref: "g1" }, oneGoalCtx), { line: ASK_ONLY_GOAL, reason: "answered" });
  const out = act({ type: "goal_remove", ref: "g1" });
  assert.ok("cards" in out && out.cards[0]?.confirm === "Remove it" && out.cards[0].action.type === "goal_remove");
});
```

  In `ask.test.ts`: replace "a goal request hands off…" with "a goal request is drafted in the thread": Clef `goal`, `ask` returns `act` / `goal_draft`, `draft` returns `{ goals: [limit("coffee", "5000", "week")] }` → one proposal sent with `action.type === "goal_add"`; with `draft` returning `{ followUp: "By when?" }` → an answer "By when?". Add "a goal request still works when the model is down": `ask` returns null and Clef says `goal` → the drafter is called and a card is sent; with Clef `own` → `ASK_FALLBACK`. Add "a goal card is replayed as the goal": history from a thread with a `goal_add` proposal has the Moosa turn `JSON.stringify([{ type: "limit", subject: "coffee", cap: { amount: "5000", currency: "HUF" }, period: "week" }])`.
  In `confirm.test.ts`: `runAction` for `goal_add` at three goals → `{ ok: false, body: "You already have three goals. Remove one first." }` and `addGoal` not called; at two → the "Done." line; `goal_update` with `updateGoal` returning null → "I can't find that goal any more."; `goal_remove` with one goal → `ASK_ONLY_GOAL` and `removeGoal` not called; with two → `` "Removed “At most 10 000 Ft a week on food delivery”." ``.
- [ ] **Step 2: Run** the three test files. Expected: FAIL on the new tests.
- [ ] **Step 3: Implement** `lib/goals.ts`, switch the route to it, then `act.ts`, `ask.ts`, `confirm.ts`. Remove `ASK_GOAL_LINES`' use in `answerFor` and `proposalsFor`; keep the constant exported only if a test still needs it, otherwise delete it with its last use. `reason: "goal"` stays in the shared enum for old messages.
- [ ] **Step 4: Verify.** `pnpm --filter @moosa/api exec tsx --test test/moosa/act.test.ts test/moosa/ask.test.ts test/moosa/confirm.test.ts test/routes-auth.test.ts test/goal-chat.test.ts test/goal-draft.test.ts`: pass. `pnpm typecheck`, `pnpm lint` clean. With the local API and database running, as a signed-in user: `POST /api/goals` → 201 and the goal, `PATCH` → 200 and the goal, `DELETE` → 204, `DELETE` again → 404 `{"error":"Goal not found"}`; say so if this was not run.
- [ ] **Step 5: Commit** `git commit -m "draft, change and remove goals from ask moosa"`.

---

### Task 9: Pattern answers

**Goal and rationale:** "that Tuesday burger thing is fine for me" sets the same answer as the Patterns tab, after one tap. "Yes" and "Tweak" save the answer and offer the goal the Patterns tab would draft.

**Files:**
- Create: `apps/api/src/lib/patterns/default.ts`
- Modify: `apps/api/src/routes/patterns.ts` (import the instance), `apps/api/src/lib/moosa/act.ts`, `apps/api/src/lib/moosa/confirm.ts`
- Test: `apps/api/test/moosa/act.test.ts`, `apps/api/test/moosa/confirm.test.ts` (extend); `apps/api/test/patterns/routes.test.ts` (must stay green unchanged)
- Read: `apps/api/src/lib/patterns/service.ts` (`makePatternService`, `verdict`)

**Context and interactions:**
- `routes/patterns.ts` builds the service inline: `makePatternService({ detect: detectPatterns })`. `service.verdict(userId, id, verdict)` returns `{ pattern, draft: CreateGoal | null }` (`draft` null for `fine`), or null for a pattern that is not the user's.
- `refs.patterns` (Task 3) maps `n1…` to `{ id, what }`.
- Task 4 left `pattern_answer` on `ASK_PATTERNS_TAB`; remove that constant with its use.

**Interfaces:**
- Produces: `export const patternService` in `lib/patterns/default.ts` (the instance the route used to build). `ASK_WHICH_PATTERN = "Which pattern do you mean?"` in `act.ts`. `RunDeps` gains `verdict: (userId, id, verdict) => Promise<{ draft: CreateGoal | null } | null>` and uses `goals` and `goalCards` from Task 8.

**Invariants and failure behavior:**
- `proposalsFor`, `pattern_answer`: no ref or an unknown one, or verdict `none` → `{ line: ASK_WHICH_PATTERN, reason: "clarify" }`. `fine` → `{ body: "Mark this as fine for you?", title: <what, first letter upper-cased>, detail: "I'll stop bringing it up.", confirm: "It's fine", action: { type: "pattern_answer", patternId, verdict: "fine" } }`. `yes` or `tweak` → `{ body: "Work on this one?", title, detail: "I'll draft a goal for it.", confirm: "Yes", action: { …, verdict } }`.
- `runAction`, `pattern_answer`: `verdict(...)` null → `{ ok: false, body: "I can't find that pattern any more." }`. `fine` → `` `Got it. I won't bring up ${title, first letter lower-cased} again.` ``. `yes` or `tweak` → `{ ok: true, body: "Noted.", then }` where `then` is `goalCards([draft], userGoals)`'s cards; when that gives a line instead, the body is `` `Noted. ${line}` `` and `then` is empty.
- `confirmAction` (Task 5) already sends `then` cards with the confirmed card's `asked`.

- [ ] **Step 1: Write the failing tests.** `act.test.ts`: `fine` on `n1` → the card above with title "Fast food on long Tuesdays"; `yes` → confirm "Yes"; unknown ref and verdict `none` → `ASK_WHICH_PATTERN` with `clarify`. `confirm.test.ts`: `fine` → "Got it. I won't bring up fast food on long Tuesdays again."; `yes` with `verdict` returning a swap draft and two user goals → `body: "Noted."` and one `then` card with `action.type === "goal_add"`; with three goals → `` `Noted. ${ASK_GOALS_FULL}` `` and no `then`; `verdict` returning null → the "can't find" line; and in `confirmAction`, a `run` that returns `then: [aCard]` sends two messages, the second a proposal with the confirmed card's `asked`.
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/act.test.ts test/moosa/confirm.test.ts`. Expected: FAIL on the new tests.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Verify.** The two files plus `test/patterns/routes.test.ts test/patterns/service.test.ts test/routes-auth.test.ts`: pass. `pnpm typecheck`, `pnpm lint` clean.
- [ ] **Step 5: Commit** `git commit -m "answer a pattern from ask moosa"`.

---

### Task 10: Routing log and the whole flow, run for real

**Goal and rationale:** the living docs must say where this idea went, and the feature must have been run, not only tested in pieces (the repo's rule for "finished").

**Files:**
- Modify: `docs/FEATURES_LATER.md` (routing log)
- Read: `docs/DEMO.md` (do not edit: it is Márton's)

- [ ] **Step 1: Add one row** at the end of the routing log table in `docs/FEATURES_LATER.md`: date `5 Dec`; idea "Ask Moosa acts from the conversation: cards the user confirms with one tap (purchase context up to 7 days back, goals, pattern answers) and lookups of older purchases, past days and Pause reasons"; where it went "Issue #146, branch `feat/146-agentic-chat`; spec docs/superpowers/specs/2026-12-05-agentic-chat-design.md. The tap is a dotwire message and the room is the action log; no new table. Consent wording changed (`docs/CONSENT.md`, Ask Moosa row)".
- [ ] **Step 2: Full checks.** From the repo root: `pnpm typecheck`, `pnpm lint`, `pnpm test`. Expected: no type errors, no new Biome errors, every test passes. Report the counts and anything skipped.
- [ ] **Step 3 (higher-capability testing): run the whole flow** on the local API with keys and the app, with a seeded persona that has two goals. Each line is one check; report what happened for each, in the user's words where a line was typed:
  1. "yesterday's delivery was planned" → card → tap → "Saved." line with yesterday's new score → Today shows it.
  2. A purchase from five days ago: "<shop> on <weekday> was a treat" → card → tap → saved. A purchase from ten days ago, reached through a lookup answer, cannot be saved: Moosa says it has settled.
  3. "what did I spend on delivery last month?" → an answer with a count and a total that match the database.
  4. "why was Tuesday's score low?" → an answer from that day's reasons.
  5. "make my delivery limit 8000 a week" → "Change this goal?" card → tap → the Goals tab shows 8 000. Then "make it 9000" → a new card; the old one is closed.
  6. "remove my delivery goal" with two goals → card → tap → gone. With one goal left: the "only goal" line and no card.
  7. "<a pattern> is fine for me" → card → tap → the pattern leaves the Patterns tab.
  8. "that was planned" with nothing before it → Moosa asks which purchase; "the Wolt one" → card.
  9. AI switch off → the Settings line, no card; a card made before still saves on tap.
  10. Clear the conversation, then tap a card still on screen from before (if any is cached) → "I can't find that card any more."
- [ ] **Step 4: Commit** `git commit -m "log the agentic chat in the routing log"`.

After the last task: stop. Do not push and do not open a pull request; report the branch state and what was and was not verified, and list for the user the two things that need a person: the consent wording and a demo step for Márton.
