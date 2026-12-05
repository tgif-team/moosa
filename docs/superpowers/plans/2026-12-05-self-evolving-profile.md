# Self-evolving profile (#144) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use **custom-implementation** (it wraps superpowers:subagent-driven-development) to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a page that shows what Moosa has learned about the user, where each line came from and what Moosa does with it; a way to take a line back; one rule that lets an answer change the score; and Moosa looking for new habits after onboarding and asking before it uses one.

**Architecture:** the profile is computed on read from the tables that already hold each fact (`noticed_habits`, `patterns`, `purchase_context`, `purchase_reflections`, the purchase summary). Taking a line back uses the fact's own off state. A pattern marked "Fine for me" becomes a default "treat" answer for its purchases, filled in by the review loader with the engine's own matching. A re-check of habits runs when the app opens and announces a new one as a Moosa line over dotwire.

**Tech stack:** TypeScript, Hono, Drizzle/Postgres, zod 4, `@dotwire/host` 0.7.1, Expo React Native with TanStack Query, `node:test` through `tsx --test`, Biome.

**Spec:** `docs/superpowers/specs/2026-12-05-self-evolving-profile-design.md` (same branch). Read it first.

## Global Constraints

- Branch `feat/144-profile`. Never commit to `main`. **Do not push and do not open a pull request**: the user does that.
- The team merges into `main` all the time. Before Task 1, before Task 5 and before Task 7, `git fetch` and `git merge origin/main` into the branch (the branch is local only). Open pull requests touch the same files: #155 `apps/mobile/app/(app)/_layout.tsx`; #158 `packages/shared/src/moosa.ts`; #160 and #153 `docs/CONSENT.md`. Branch `feat/146-agentic-chat` adds the same `PURCHASE_CONTEXT_LABELS` record. On a conflict keep both sides' intent; stop and ask when that is unclear.
- Commit after every task: one line, imperative, lower case, no body, no trailers, no co-author line (`git add <paths>` only, never `-A`).
- The pre-commit hook runs `pnpm typecheck` and Biome over the whole workspace: one implementer at a time in this checkout, and every commit must type-check.
- **Add no comments to code**, in new or edited lines. Leave existing comments as they are.
- No new dependency, no new table, no `pnpm db:push`, no new AI prompt.
- Tests are pure (`node:test`, faked dependencies, no network, no database) unless a step names the local database; database tests skip themselves when it is not running.
- The profile is never stored: it is built on every read.
- No weight or constant in `apps/api/src/lib/score/constants.ts` changes.
- A habit that is not answered "yes" is never used anywhere.
- User-facing strings are exactly the ones given in this plan.
- The feature freeze is Sun 6 Dec 12:00. Tasks 1 to 4 are the part that must land; 5 and 6 each add one thing and can be left out.
- Commands: from the repo root `pnpm typecheck`, `pnpm lint`; API tests `pnpm --filter @moosa/api exec tsx --test <files>`; phone tests `pnpm --filter @moosa/mobile exec tsx --test <files>`; shared tests `pnpm --filter @moosa/shared exec tsx --test <files>`.

## Review Focus

1. **A user with nothing learned yet** (new account, a few purchases): the read returns empty lists and the page shows its empty line, not an error. Tasks 2 and 4.
2. **A pattern that is no longer detected but still has an answer** (`active: false`, evidence emptied): its line shows without evidence and can still be taken back. Task 2.
3. **Long or odd text** (a 300-character Pause reason, a habit text with quotes): evidence is cut so the response always matches its schema. Task 2.
4. **A fine pattern and the user's own answer on one of its purchases**: the user's answer wins, in points and in the reason. Task 5.
5. **No purchases in the main currency, or none at all** (`currency: null`): no "usual" lines, nothing thrown. Task 2.

## File Structure

| File | Responsibility |
| --- | --- |
| `packages/shared/src/knows.ts` (new) | the profile response shape |
| `packages/shared/src/purchase-context.ts` | the answer labels, shared by phone and server |
| `apps/api/src/lib/knows.ts` (new) | pure builder of the lines, and the loader of its five inputs |
| `apps/api/src/routes/profile.ts` | `GET /api/profile/knows` |
| `apps/api/src/lib/habits/store.ts` | every habit row for the profile; room for new habits on a refresh |
| `apps/api/src/routes/{habits,patterns}.ts`, `lib/patterns/service.ts` | taking a line back; telling Today to reload |
| `apps/mobile/lib/knows.ts`, `app/(app)/knows.tsx`, `components/knows/` (new) | the page |
| `apps/api/src/lib/patterns/swap-draft.ts` (new) | `swapDraft`, moved so the review loader can use it |
| `apps/api/src/lib/review/fine.ts` (new) | which purchases a fine pattern covers |
| `apps/api/src/lib/review/load.ts`, `lib/score/{types,days,choices}.ts` | the default answer and its reason wording |
| `apps/api/src/lib/habits/renotice.ts` (new) | the re-check on app open and the line it sends |

---

### Task 1: The profile's shape and shared answer labels

**Goal and rationale:** the phone and the server agree on what a profile line is, and the server gets the words for the five purchase answers, which only the phone has today.

**Files:**
- Create: `packages/shared/src/knows.ts`
- Modify: `packages/shared/src/index.ts` (one re-export line), `packages/shared/src/purchase-context.ts`, `apps/mobile/lib/purchase-context-copy.ts`
- Test: `packages/shared/test/knows.test.ts` (new); `apps/mobile/test/purchase-context.test.ts` (must stay green unchanged)
- Read: `packages/shared/src/habits.ts` (`noticedHabitSchema`), `packages/shared/src/common.ts` (`idSchema`)

**Context and interactions:** `CONTEXT_CHOICES` in `apps/mobile/lib/purchase-context-copy.ts` holds the labels today, in the order planned, needed, rough_day, treat, impulse; its test asserts that order and `ContextPicker.tsx` maps over it. Branch `feat/146-agentic-chat` adds the same record with the same name and values; keep them identical so the two merge cleanly.

**Interfaces:**
- Produces, in `knows.ts`:

```ts
export const knowsLineSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["habit", "pattern", "answers", "pauses", "usual"]),
  text: z.string().min(1).max(200),
  evidence: z.string().max(120).nullable(),
  source: z.string().min(1).max(120),
  effect: z.string().max(160).nullable(),
  remove: z.object({ type: z.enum(["habit", "pattern"]), id: idSchema }).nullable(),
  link: z.enum(["pauses", "patterns"]).nullable(),
});
export type KnowsLine = z.infer<typeof knowsLineSchema>;
export const knowsResponseSchema = z.object({ lines: z.array(knowsLineSchema), asking: z.array(noticedHabitSchema) });
export type KnowsResponse = z.infer<typeof knowsResponseSchema>;
```

- Produces, in `purchase-context.ts`:

```ts
export const PURCHASE_CONTEXT_LABELS: Record<PurchaseContextKind, string> = {
  planned: "Planned it", needed: "Needed it", rough_day: "Rough day",
  treat: "A treat, on purpose", impulse: "Just wanted it",
};
```

- [ ] **Step 1: Write the failing test** `packages/shared/test/knows.test.ts`:

```ts
test("a profile line needs a source and may carry a way back", () => {
  const line = { id: "habit:1", kind: "habit", text: "Sundays are your biggest food delivery day.", evidence: "9 of the last 12 Sundays", source: "Noticed in your purchases. You said yes.", effect: null, remove: { type: "habit", id: "00000000-0000-4000-8000-000000000001" }, link: null };
  assert.equal(knowsResponseSchema.parse({ lines: [line], asking: [] }).lines.length, 1);
  assert.equal(knowsLineSchema.safeParse({ ...line, source: "" }).success, false);
  assert.equal(knowsLineSchema.safeParse({ ...line, evidence: "x".repeat(121) }).success, false);
  assert.deepEqual(Object.keys(PURCHASE_CONTEXT_LABELS).sort(), [...PURCHASE_CONTEXT_KINDS].sort());
});
```

- [ ] **Step 2: Run** `pnpm --filter @moosa/shared exec tsx --test test/knows.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement**, and build `CONTEXT_CHOICES` from the shared record in its existing order.
- [ ] **Step 4: Verify.** The shared test and `pnpm --filter @moosa/mobile exec tsx --test test/purchase-context.test.ts` pass; `pnpm typecheck` clean.
- [ ] **Step 5: Commit** `git commit -m "add the profile shape and shared answer labels"`.

---

### Task 2: Build the profile and serve it

**Goal and rationale:** one read that brings together what is already stored, with a source on every line. No AI call, nothing written. This is the first acceptance box: at least three things for the demo persona, each with its source.

**Files:**
- Create: `apps/api/src/lib/knows.ts`
- Modify: `apps/api/src/lib/habits/store.ts` (add `habitRows`), `apps/api/src/routes/profile.ts` (add the route)
- Test: `apps/api/test/knows.test.ts` (new); `apps/api/test/routes-auth.test.ts` (covers the new route by itself)
- Read: `apps/api/src/lib/patterns/store.ts` (`dbPatternStore.list`, `StoredPattern`), `apps/api/src/lib/import/history.ts` (`userSummary`), `packages/shared/src/import.ts` (`HabitSummary`), `packages/db/src/tables/{purchase-context,purchase-check}.ts`, `apps/api/src/lib/money.ts`

**Context and interactions:**
- `noticed_habits` rows have `id`, `factKey`, `kind`, `text`, `evidence`, `answer` (`"yes"`, `"no"` or null), `createdAt`. `rowsOf` in `habits/store.ts` is private and `shown()` caps at four; the profile needs every row.
- `dbPatternStore.list(userId)` returns every stored pattern, also ones no longer detected: `{ id, key, active, verdict, data }`, where `data` has `category`, `situation.label` ("long Tuesdays"), `matched`, `of`.
- `userSummary(userId)` returns a `HabitSummary`: `currency` (null without purchases), `daysCovered`, `usualMonthlyFlexible`, `usualPerWeekday` (`mon`…`sun` → whole units), `topCategories[0]` (`label`, `share` 0–1), `learning.stage` (`learning`, `early`, `full`).
- `routes-auth.test.ts` walks every route of the app and expects 401 or 400 when signed out, so the new route is covered once it follows the file's existing `userId(c.req.raw.headers)` check.

**Interfaces:**
- Consumes: Task 1 (`KnowsLine`, `KnowsResponse`, `PURCHASE_CONTEXT_LABELS`).
- Produces, in `habits/store.ts`: `export function habitRows(userId: string): Promise<{ id: string; factKey: string; kind: string; text: string; evidence: string; answer: string | null; createdAt: Date }[]>` (ordered as `rowsOf`). Task 6 uses it too.
- Produces, in `lib/knows.ts`:

```ts
export const ANSWERS_MIN = 3;
export const ANSWERS_DAYS = 90;
export type KnowsInput = {
  habits: { id: string; kind: string; text: string; evidence: string; answer: string | null }[];
  patterns: { id: string; active: boolean; verdict: PatternVerdict; category: string; label: string; matched: number; of: number }[];
  answers: PurchaseContextKind[];
  pauses: { decision: "continued" | "left"; reason: string }[];
  summary: HabitSummary | null;
};
export function buildKnows(input: KnowsInput): KnowsResponse;
export type KnowsDeps = { [K in keyof KnowsInput]: (userId: string) => Promise<KnowsInput[K]> };
export async function knowsFor(userId: string, deps?: Partial<KnowsDeps>): Promise<KnowsResponse>;
```

- Produces: `GET /api/profile/knows` → 200 `KnowsResponse`, 401 `{ error: "Unauthorized" }`.

**Invariants and failure behavior** (lines in this order; `cut(s, n)` shortens to `n` characters, ending in `…` when cut):

| Lines | When | `id` | `text` | `evidence` | `source` | `effect` | `remove` / `link` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| one per habit with answer `yes` | always | `habit:<id>` | the row's text, `cut` 200 | the row's evidence, `cut` 120, or null when empty | `Noticed in your purchases. You said yes.` | `Used in your daily insight, Ask Moosa and the Pause question.` | `{ type: "habit", id }` / null |
| one per pattern with verdict `fine`, `yes` or `tweak` | always | `pattern:<id>` | fine: `` `${Category} on ${label} is fine for you.` ``; yes or tweak: `` `You want to change ${category} on ${label}.` `` (category through `categoryWords`, first letter upper-cased when it leads) | active: `` `${matched} of your last ${of}` ``; else null | `Your answer about this pattern.` | fine: `Moosa doesn't nudge about it.`; else null | `{ type: "pattern", id }` / `patterns` |
| `answers` | `answers.length >= ANSWERS_MIN` | `answers` | `` `When Moosa asked what was behind a purchase, you most often said: ${label}.` `` with the most frequent kind's label (a tie goes to the earlier kind in `PURCHASE_CONTEXT_KINDS`) | `` `${n} of ${total} answers` `` | `Your answers on Today, on a purchase and in chat.` | null | null / null |
| `pauses` | one or more | `pauses` | `` `At checkout you left it ${left} of ${total} ${total === 1 ? "time" : "times"}.` `` | the newest non-empty reason as `` `Latest reason: “${cut(reason, 80)}”` ``, else null | `MoosPause.` | `Shown at your next Pause in the same kind of shop.` | null / `pauses` |
| `usual:month` | `summary` not null, `currency` not null, `learning.stage !== "learning"` | `usual:month` | `` `Your usual month is about ${formatMoney(usualMonthlyFlexible, currency)}, not counting rent and bills.` `` | null | `` `From ${daysCovered} days of purchases.` `` | `Your score compares each day with this, not with other people.` | null / null |
| `usual:weekday` | as above, and the highest weekday is above 0 | `usual:weekday` | `` `${Weekday}s are your biggest day, about ${formatMoney(value, currency)}.` `` | null | same source | null | null / null |
| `usual:category` | as above, and `topCategories[0].share > 0` | `usual:category` | `` `Most goes to ${label in lower case} (${Math.round(share * 100)}%).` `` | null | same source | null | null / null |

- `asking`: the habits with `answer === null`, as `NoticedHabit` (`answer: null`, `kind` through `noticedHabitKindSchema.catch("other")`).
- A habit answered `no` appears nowhere.
- `knowsFor` loads the five inputs side by side; a loader that throws gives that input's empty value (`[]`, or null for the summary) and a `console.warn("[knows] <name> not read")`. Defaults: `habitRows`; `dbPatternStore.list` mapped to the input shape; a query on `purchase_context` for this user with a kind and `updated_at` in the last `ANSWERS_DAYS` days; a query on `purchase_reflections` for this user, newest first; `userSummary`.
- The result always parses with `knowsResponseSchema`.

- [ ] **Step 1: Write the failing tests** in `apps/api/test/knows.test.ts`, with `EMPTY: KnowsInput = { habits: [], patterns: [], answers: [], pauses: [], summary: null }` and a `summary(over)` helper returning a `HabitSummary` with `currency: "HUF"`, `daysCovered: 42`, `usualMonthlyFlexible: 142000`, `usualPerWeekday` with `fri: 7400` highest, `topCategories: [{ category: "delivery", label: "Food delivery", amount: 30000, share: 0.23, purchases: 6 }]`, `learning: { daysWithData: 42, purchases: 100, stage: "full" }`:

```ts
const lines = (over: Partial<KnowsInput>) => buildKnows({ ...EMPTY, ...over }).lines;
test("nothing learned gives an empty, valid profile", () => {
  assert.deepEqual(knowsResponseSchema.parse(buildKnows(EMPTY)), { lines: [], asking: [] });
});
test("habits: yes is a line with a way back, no is gone, unanswered is asked", () => {
  const out = buildKnows({ ...EMPTY, habits: [h(ID[1], "yes"), h(ID[2], "no"), h(ID[3], null)] });
  assert.deepEqual(out.lines.map((l) => l.id), [`habit:${ID[1]}`]);
  assert.deepEqual(out.lines[0]?.remove, { type: "habit", id: ID[1] });
  assert.equal(out.lines[0]?.source, "Noticed in your purchases. You said yes.");
  assert.deepEqual(out.asking.map((x) => x.id), [ID[3]]);
});
test("patterns: fine and yes read differently; a faded one keeps its line without evidence", () => {
  const [fine, yes, faded] = lines({ patterns: [p(ID[1], "fine"), p(ID[2], "yes"), { ...p(ID[3], "tweak"), active: false }, p(ID[4], "none")] });
  assert.equal(fine?.text, "Fast food on long Tuesdays is fine for you.");
  assert.equal(fine?.evidence, "4 of your last 5");
  assert.equal(fine?.effect, "Moosa doesn't nudge about it.");
  assert.equal(yes?.text, "You want to change fast food on long Tuesdays.");
  assert.equal(faded?.evidence, null); assert.deepEqual(faded?.remove, { type: "pattern", id: ID[3] });
  assert.equal(lines({ patterns: [p(ID[4], "none")] }).length, 0);
});
test("answers need three, name the commonest, and break a tie by the kinds' order", () => {
  assert.equal(lines({ answers: ["planned", "treat"] }).length, 0);
  const [line] = lines({ answers: ["treat", "planned", "planned", "impulse"] });
  assert.equal(line?.text, "When Moosa asked what was behind a purchase, you most often said: Planned it.");
  assert.equal(line?.evidence, "2 of 4 answers");
  assert.match(lines({ answers: ["treat", "planned", "impulse"] })[0]?.text ?? "", /Planned it\.$/);
});
test("pauses count what was left and quote the newest reason, cut short", () => {
  const [line] = lines({ pauses: [{ decision: "left", reason: "r".repeat(300) }, { decision: "continued", reason: "need it" }] });
  assert.equal(line?.text, "At checkout you left it 1 of 2 times.");
  assert.ok((line?.evidence ?? "").length <= 120); assert.equal(line?.link, "pauses");
  assert.equal(lines({ pauses: [{ decision: "continued", reason: "" }] })[0]?.text, "At checkout you left it 0 of 1 time.");
  assert.equal(lines({ pauses: [{ decision: "continued", reason: "" }] })[0]?.evidence, null);
});
test("the usual needs a currency and a finished learning stage", () => {
  const usual = lines({ summary: summary({}) });
  assert.deepEqual(usual.map((l) => l.id), ["usual:month", "usual:weekday", "usual:category"]);
  assert.equal(usual[0]?.text, "Your usual month is about 142 000 Ft, not counting rent and bills.");
  assert.equal(usual[1]?.text, "Fridays are your biggest day, about 7 400 Ft.");
  assert.equal(usual[2]?.text, "Most goes to food delivery (23%).");
  assert.equal(usual[0]?.source, "From 42 days of purchases.");
  assert.equal(lines({ summary: summary({ currency: null }) }).length, 0);
  assert.equal(lines({ summary: summary({ learning: { daysWithData: 3, purchases: 4, stage: "learning" } }) }).length, 0);
});
test("one source failing leaves the others standing", async () => {
  const out = await knowsFor("u1", { habits: async () => { throw new Error("db"); }, patterns: async () => [p(ID[1], "fine")], answers: async () => [], pauses: async () => [], summary: async () => null });
  assert.deepEqual(out.lines.map((l) => l.id), [`pattern:${ID[1]}`]);
});
test("every profile parses, whatever the text", () => {
  const out = buildKnows({ ...EMPTY, habits: [{ id: ID[1], kind: "weird", text: "“q”".repeat(100), evidence: "e".repeat(300), answer: "yes" }, { id: ID[2], kind: "weird", text: "t", evidence: "e", answer: null }] });
  assert.doesNotThrow(() => knowsResponseSchema.parse(out));
});
```

  Helpers: `ID[n]` is `` `00000000-0000-4000-8000-00000000000${n}` `` (ids must be GUIDs: `idSchema` is `z.guid()`); `h(id, answer)` returns `{ id, kind: "weekday", text: "Sundays are your biggest food delivery day.", evidence: "9 of the last 12 Sundays", answer }`; `p(id, verdict)` returns `{ id, active: true, verdict, category: "fast_food", label: "long Tuesdays", matched: 4, of: 5 }`.
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/knows.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `buildKnows`, `knowsFor`, `habitRows` and the route.
- [ ] **Step 4: Verify.** `pnpm --filter @moosa/api exec tsx --test test/knows.test.ts test/routes-auth.test.ts test/habits.test.ts`: pass. `pnpm typecheck`, `pnpm lint` clean. With the local API and database up and a signed-in seeded persona, `GET /api/profile/knows` returns 200 with at least the three `usual` lines; say so if this was not run.
- [ ] **Step 5: Commit** `git commit -m "serve what Moosa knows about you from stored facts"`.

---

### Task 3: Taking a line back

**Goal and rationale:** "that's not me" must stop a line being used at once. A confirmed habit already has an off state (`no`); a pattern answer needs a way back to unanswered. Today must reload after either, because the insight and the nudges depend on them.

**Files:**
- Modify: `apps/api/src/lib/patterns/service.ts` (add `clearVerdict`), `apps/api/src/routes/patterns.ts` (the `DELETE`, and a reload after both verdict routes), `apps/api/src/routes/habits.ts` (seams, and a reload after an answer)
- Test: `apps/api/test/patterns/routes.test.ts` (extend), `apps/api/test/habits-routes.test.ts` (new, pure through the seams)
- Read: `apps/api/src/lib/moosa/refresh.ts` (`refreshLater`), `apps/api/test/patterns/memory-store.ts`

**Context and interactions:**
- `confirmedHabits` and `confirmedHabitRows` read only `answer = 'yes'`, and they are the single source for the review insight (`lib/review/service.ts`), Ask Moosa's pack (`lib/moosa/ask.ts`) and the Pause question (`routes/purchase-check.ts`). Setting `no` through the existing `PUT /api/habits/noticed/:id` therefore needs no consumer change; the review's fingerprint holds the confirmed habit ids, so the insight is worded again.
- `PatternStore.setVerdict(userId, id, verdict)` accepts `none`; the route only accepts `yes`, `tweak`, `fine`. `fineCategoriesOf` (nudges, the Patterns list) reads `verdict === "fine"`.
- `patternsRoute(service, userIdOf)` and `habitsRouter(deps)` are factories with test seams. `refreshLater(userId)` sends the dotwire message that makes the phone reload the review; it swallows its own errors.

**Interfaces:**
- Produces: `clearVerdict(userId: string, id: string): Promise<boolean>` on the pattern service; `DELETE /api/patterns/:id/verdict` → 204, or 404 `{ error: "Pattern not found" }`; `patternsRoute(service, userIdOf?, refresh?: (userId: string) => void)`; `HabitsDeps` gains `answer?: typeof answerHabit` and `refresh?: (userId: string) => void`. Task 6 adds one more seam to `HabitsDeps`.

**Invariants and failure behavior:** the reload is called only after a successful change (200 or 204), once. An id that is not a UUID, or not the user's, is 404 with no reload. Signed out is 401 before anything else.

- [ ] **Step 1: Write the failing tests.** In `test/patterns/routes.test.ts`, add the two tests below on **a second app of their own**: `const fresh = patternsRoute(makePatternService({ …the same fakes as the file's service, with its own memoryStore()… }), async (h) => h.get("x-user") ?? undefined, (u) => refreshed.push(u))`, with `list()` and `post()` helpers bound to it, so answers left by the file's earlier tests cannot change what these see:

```ts
test("taking a fine answer back lists the pattern again and tells Today", async () => {
  const id = (await list()).patterns[0]?.id as string;
  assert.equal((await post(id, '{"verdict":"fine"}')).status, 200);
  assert.equal((await list()).patterns.length, 0);
  const res = await fresh.request(`/${id}/verdict`, { method: "DELETE", headers: { "x-user": "a" } });
  assert.equal(res.status, 204);
  assert.equal((await list()).patterns[0]?.verdict, "none");
  assert.deepEqual(refreshed, ["a", "a"]);
  assert.equal((await fresh.request(`/${id}/verdict`, { method: "DELETE", headers: { "x-user": "a" } })).status, 204);
});
test("another user's pattern, a bad id and a signed-out call change nothing", async () => {
  const id = (await list()).patterns[0]?.id as string;
  const before = refreshed.length;
  assert.equal((await fresh.request(`/${id}/verdict`, { method: "DELETE", headers: { "x-user": "b" } })).status, 404);
  assert.equal((await fresh.request("/nope/verdict", { method: "DELETE", headers: { "x-user": "a" } })).status, 404);
  assert.equal((await fresh.request(`/${id}/verdict`, { method: "DELETE" })).status, 401);
  assert.equal(refreshed.length, before);
});
```

  (`list()` is `GET /` on `fresh` with `x-user: a`, parsed with `patternsResponseSchema`. Clearing an answer that is already `none` is still 204.) In `test/habits-routes.test.ts`, with `habitsRouter({ userId: async (h) => h.get("x-user"), answer: async (_u, id, answer) => (id === KNOWN ? { id, kind: "weekday", text: "t", evidence: "e", answer } : null), refresh: (u) => refreshed.push(u) })`: a `PUT /noticed/<KNOWN>` with `{"answer":"no"}` is 200 and pushes one reload; an unknown id is 404 with none; a body `{"answer":"maybe"}` is 400 with none.
- [ ] **Step 2: Run** both files. Expected: FAIL (405 or 404 on the `DELETE`; the seams do not exist).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Verify.** `pnpm --filter @moosa/api exec tsx --test test/patterns/routes.test.ts test/patterns/service.test.ts test/habits-routes.test.ts test/routes-auth.test.ts`: pass. `pnpm typecheck`, `pnpm lint` clean.
- [ ] **Step 5: Commit** `git commit -m "take a habit or a pattern answer back and reload Today"`.

---

### Task 4: The page on the phone

**Goal and rationale:** the user sees what Moosa knows, where it came from, and can take a line back or answer a new habit. Reached from Settings. After this task the issue's smallest version is done.

**Files:**
- Create: `apps/mobile/lib/knows.ts`, `apps/mobile/app/(app)/knows.tsx`, `apps/mobile/components/knows/KnowsLineRow.tsx`
- Modify: `apps/mobile/app/(app)/_layout.tsx` (register the screen), `apps/mobile/app/(app)/settings.tsx` (one row)
- Test: `apps/mobile/test/knows.test.ts` (new)
- Read: `apps/mobile/lib/settings-data.ts` (the query and mutation pattern), `apps/mobile/app/(app)/settings.tsx` and `apps/mobile/app/(app)/pauses.tsx` (a full glass page), `apps/mobile/components/ui/` (`GlassSheet`, `Group`, `GroupRow`, `RowAction`, `Section`, `Text`, `Loading`, `ErrorState`), `apps/mobile/components/onboarding/HabitCard.tsx`, `apps/mobile/lib/onboarding/api.ts` (how the habit answer is sent today)

**Context and interactions:**
- Settings pages are screens registered in `app/(app)/_layout.tsx` with `sheetOptions`, drawn with `<GlassSheet variant="full" title=…>`.
- Queries follow `settings-data.ts`: a key constant, `useQuery` enabled once the user id is known, mutations that invalidate on settle and call `refreshToday`.
- `HabitCard` takes `{ habit, onAnswer }` and already says "Yes, that's me" and "Not quite".
- Use the typed client (`api.api.profile.knows.$get()`, `api.api.patterns[":id"].verdict.$delete(...)`, `api.api.habits.noticed[":id"].$put(...)`) where it type-checks; where a route's type is not exposed, use the `raw` helper pattern from `lib/onboarding/api.ts`.

**Interfaces:**
- Consumes: Task 1 (`KnowsResponse`, `KnowsLine`), Task 2 (the read), Task 3 (the `DELETE`, the habit `PUT`).
- Produces, in `apps/mobile/lib/knows.ts`:

```ts
export const knowsKey = ["knows"] as const;
export function knowsSections(res: KnowsResponse): { title: string; lines: KnowsLine[] }[];
export function knowsDetail(res: KnowsResponse | undefined): string | undefined;
export function useKnows(): UseQueryResult<KnowsResponse>;
export function useTakeBack(): UseMutationResult<unknown, Error, NonNullable<KnowsLine["remove"]>>;
export function useAnswerNoticed(): UseMutationResult<unknown, Error, { id: string; answer: "yes" | "no" }>;
```

**Invariants and failure behavior:**
- `knowsSections`: `habit` → "You confirmed"; `pattern` and `answers` → "Your answers"; `pauses` → "At checkout"; `usual` → "Your usual"; in that order, a section without lines is left out, lines keep the server's order.
- `knowsDetail`: undefined while loading; `Nothing yet` with no lines and nothing asked; otherwise `` `${n} ${n === 1 ? "thing" : "things"}` `` plus `` `, ${m} new` `` when something is asked (with no lines but something asked: `` `${m} new` ``).
- Page, top to bottom: title "What Moosa knows about you"; the line "Each line says where it came from."; when `asking` is not empty, a section "New: is this you?" with one `HabitCard` each; then the sections. A line shows `text`, then `evidence` and `source` as captions, then `effect` as a caption when present. `remove` → a `RowAction` "That's not me". `link: "pauses"` → a row "Your pauses" to `/pauses`; `link: "patterns"` → a row "Open Patterns" to `/patterns`.
- Taking a habit back asks first: alert title "Stop using this?", message "Moosa will stop using this and won't suggest it again.", buttons "Cancel" and "That's not me". A pattern is taken back at once (it only goes back to unanswered).
- Empty: "Moosa is still learning you. Come back after a few days of purchases." Load error: the file's usual `ErrorState` with a retry.
- Both mutations invalidate `knowsKey`, `patternsKey` and `reviewKey` on settle.
- Settings: one `GroupRow` in the first group, after "What you do": icon `sparkles`, title "What Moosa knows about you", `detail={knowsDetail(knows.data)}`, chevron, opens `/knows`.

- [ ] **Step 1: Write the failing test** `apps/mobile/test/knows.test.ts`:

```ts
const line = (kind: KnowsLine["kind"], id: string): KnowsLine => ({ id, kind, text: "t", evidence: null, source: "s", effect: null, remove: null, link: null });
test("lines are grouped under four headings, empty ones left out", () => {
  const res = { asking: [], lines: [line("habit", "h"), line("pattern", "p"), line("answers", "a"), line("usual", "u")] };
  assert.deepEqual(knowsSections(res).map((s) => [s.title, s.lines.map((l) => l.id)]), [["You confirmed", ["h"]], ["Your answers", ["p", "a"]], ["Your usual", ["u"]]]);
  assert.deepEqual(knowsSections({ asking: [], lines: [] }), []);
});
test("the Settings row counts what is known and what is new", () => {
  const asked = { id: "x", kind: "weekday" as const, text: "t", evidence: "e", answer: null };
  assert.equal(knowsDetail(undefined), undefined);
  assert.equal(knowsDetail({ lines: [], asking: [] }), "Nothing yet");
  assert.equal(knowsDetail({ lines: [line("usual", "u")], asking: [] }), "1 thing");
  assert.equal(knowsDetail({ lines: [line("usual", "u"), line("habit", "h")], asking: [asked] }), "2 things, 1 new");
  assert.equal(knowsDetail({ lines: [], asking: [asked] }), "1 new");
});
```

- [ ] **Step 2: Run** `pnpm --filter @moosa/mobile exec tsx --test test/knows.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the lib, the page, the row and the screen registration.
- [ ] **Step 4: Verify.** The phone test passes; `pnpm typecheck`, `pnpm lint` clean.
- [ ] **Step 5 (higher-capability testing): open it for real.** Local API and database, the app pointed at them, a seeded persona. Settings → "What Moosa knows about you": at least three lines, each with a source. Confirm a habit under "New" (if one is asked): it moves to "You confirmed". Take it back: the alert, then the line is gone and does not return on reload. Answer a pattern "Fine for me" on the Patterns tab, open the page: the line is there; "That's not me": gone, and the pattern is back on the Patterns tab. Report exactly what was run and seen.
- [ ] **Step 6: Commit** `git commit -m "show what Moosa knows about you in settings"`.

---

### Task 5: The scoring rule: "Fine for me" answers in advance

**Goal and rationale:** an answer changes how a day is scored, and the app says so. Agreed by Péter in person on 5 Dec: a pattern marked "Fine for me" scores like "A treat, on purpose" for that pattern's purchases. The engine already knows the points for a kind; this task supplies the kind and a reason wording.

**Before starting:** `git fetch && git merge origin/main`, then check whether #145 ("Score reads the day", Péter) is on `main` (`git log origin/main --oneline | head -30`, and look for a second default answer in `apps/api/src/lib/review/load.ts` or `lib/review/ai-decide.ts`). If it is, read how it supplies its "Rough day" guess and keep this order when merging kinds: the user's stored answer, then this rule, then #145's guess. If it is unclear how to place this rule above #145's, stop and ask.

**Files:**
- Create: `apps/api/src/lib/patterns/swap-draft.ts`, `apps/api/src/lib/review/fine.ts`
- Modify: `apps/api/src/lib/patterns/service.ts` (re-export `swapDraft`), `apps/api/src/lib/review/load.ts` (`RawWindow`, `ReviewWindow`, `loadRawWindow`, `buildWindow`, `scoreInputFor`), `apps/api/src/lib/score/types.ts`, `apps/api/src/lib/score/days.ts`, `apps/api/src/lib/score/choices.ts`, `apps/api/src/lib/knows.ts` (the fine line's `effect`), `docs/SCORE.md`
- Test: `apps/api/test/review/fine.test.ts` (new), `apps/api/test/score/purchase-context.test.ts`, `apps/api/test/review/load.test.ts`, `apps/api/test/knows.test.ts` (extend); `apps/api/test/patterns/swap-draft.test.ts` (must stay green unchanged)
- Read: `apps/api/test/score/helpers.ts` (`makeBuilder`, `input`, `steadyHistory`), `apps/api/src/lib/score/goals.ts` (`swapHits`), `apps/api/src/lib/score/match.ts` (`matchGoals`), `apps/api/src/lib/score/ask.ts`

**Context and interactions:**
- `swapDraft({ situation, category })` in `patterns/service.ts` drafts the Swap goal a "Yes" would create, with a `situation` the engine's `parseSituation` reads. `test/patterns/swap-draft.test.ts` proves that such a goal, put through `prepare` and `swapHits`, counts the purchases its words name. This task reuses exactly that to find the purchases a fine pattern covers.
- `patterns/service.ts` imports `review/load.ts`. The loader must not import `service.ts` back, so `swapDraft` (with its two private constants) moves to a leaf file and `service.ts` re-exports it.
- `matchGoals(t, goals, phrases, override)`: for a purchase listed in `ScoreInput.goalMatches` only the listed goals are used. A made-up goal would never match such a purchase, so the fine step must run **without** `goalMatches`.
- `scoreInputFor(w, date)` builds `purchaseContext` with `kindsFor`, which sorts keys so the review fingerprint is stable. `fingerprint(input)` in `review/service.ts` hashes the whole input: a user without fine patterns must get byte-identical input to before.
- `purchaseEvents` in `score/choices.ts` words a planned-like purchase as `` `${SAID_PLANNED_WORDS[said] ?? "Planned"} ${what}` `` and gives it `PLANNED_PURCHASE_POINTS`.
- `askSetFor` (`score/ask.ts`) ranks the day's three questions with `purchaseContext: {}`, and `askStateFor` counts a purchase with a kind as answered. So a covered purchase keeps its place in the set and is not asked about. That is intended; do not change `score/ask.ts`.
- `loadRawWindow` is also used by the patterns service and by `dayAfterAnswer`; `RawWindow` literals exist in tests, so the new field is optional.

**Interfaces:**
- Produces:

```ts
// lib/review/fine.ts
export type FinePattern = { key: string; category: string; situation: PatternSituation };
export function fineKinds(input: ScoreInput, fine: FinePattern[]): { kinds: Record<string, "treat">; labels: Record<string, string> };
// lib/review/load.ts
// RawWindow.finePatterns?: FinePattern[]      ReviewWindow.fine?: FinePattern[]
// lib/score/types.ts
// ScoreInput.fineLabels?: Record<string, string>
// lib/score/days.ts
// Purchase.fine: string | null
```

**Invariants and failure behavior:**
- `fineKinds`: with no patterns, `{ kinds: {}, labels: {} }` and no `prepare` call. Otherwise, for each pattern build `{ ...swapDraft(pattern), id: `fine:${pattern.key}` }`; run `prepare({ ...input, goals: <those goals>, goalMatches: undefined, purchaseContext: {}, plannedTransactionIds: [], fineLabels: undefined })`; for every day and goal take `swapHits(day, goal).avoid`; each hit gets kind `treat` and label `pattern.situation.label`. A purchase covered by two patterns takes the first by `key` order.
- `scoreInputFor`: build the input as today; when `w.fine?.length`, merge: `purchaseContext = { ...fine.kinds, ...stored }` with keys sorted, and `fineLabels` holding only the ids whose kind came from the rule (not the ones the user answered), keys sorted. When no id is covered, the returned input has no `fineLabels` key and the same `purchaseContext` as before.
- `prepare`: `fine: input.fineLabels?.[t.id] ?? null` on each purchase.
- `purchaseEvents`: in the planned-like branch, when `x.fine` is set the reason is `` `Fine for you (${x.fine}): ${what}` ``; points unchanged.
- `loadRawWindow`: one more read, the user's patterns with `verdict = 'fine'`, mapped to `{ key, category: data.category, situation: data.situation }`.
- A purchase made after a Pause (it has a reflection) is scored as a Pause, as today: `purchaseEvents` is not reached for it.
- `buildKnows`: the fine line's `effect` becomes `Counts as a treat on purpose in your score. Moosa doesn't nudge about it.`

- [ ] **Step 1: Write `docs/SCORE.md` first.** Add a section "What Moosa learned (#144)" after "Purchase context", with the paragraph from the spec ("The scoring rule") and one more line: the order when more than one answer exists for a purchase is the user's own answer, then a pattern marked "Fine for me", then any guess Moosa makes by itself.
- [ ] **Step 2: Write the failing tests.** In `test/review/fine.test.ts`, with the helpers from `test/score/helpers.ts`, a Monday `D`, a steady history, and on `D` a late delivery on a deadline day (`{ hoursBooked: 4, deadline: true }`) plus a coffee; the user's goal is the helpers' delivery limit:

```ts
const FINE: FinePattern = { key: "deadline:delivery", category: "delivery", situation: { kind: "deadline", weekday: null, timeOfDay: null, label: "days before a deadline" } };
test("a fine pattern covers its category in its situation, and nothing else", () => {
  const { i, delivery, coffee, otherDay } = scenario();
  const { kinds, labels } = fineKinds(i, [FINE]);
  assert.equal(kinds[delivery], "treat"); assert.equal(labels[delivery], "days before a deadline");
  assert.equal(kinds[coffee], undefined); assert.equal(kinds[otherDay], undefined);
  assert.deepEqual(fineKinds(i, []), { kinds: {}, labels: {} });
});
test("an AI goal decision on the purchase does not hide it from the rule", () => {
  const { i, delivery } = scenario();
  const withMatch = { ...i, goalMatches: { [delivery]: [GOAL_LIMIT] } };
  assert.equal(fineKinds(withMatch, [FINE]).kinds[delivery], "treat");
});
```

  (`otherDay` is a delivery on a day without a deadline.) In `test/score/purchase-context.test.ts`:

```ts
test("a fine pattern's purchase scores as a treat and says why", () => {
  const { i, id } = lateBurger();
  const fine = { ...said(i, { [id]: "treat" }), fineLabels: { [id]: "gym days" } };
  assert.equal(choices(fine), choices(said(i, { [id]: "treat" })));
  const reason = explainScore(fine).raw.contributors.find((c) => c.key === "conscious_choices")?.reason ?? "";
  assert.match(reason, /^Fine for you \(gym days\): fast food \(4 500 Ft\)/);
  assert.deepEqual(askAboutFor(fine), []);
});
```

  In `test/review/load.test.ts`, with a window built by `buildWindow({ ...raw, finePatterns: [FINE] }, D, D)` whose day has a covered delivery: `scoreInputFor(w, D).purchaseContext[id] === "treat"` and `fineLabels[id]` is the label; with a stored answer `impulse` for the same purchase (`purchaseContexts: [{ transactionId: id, kind: "impulse" }]`) the kind is `impulse` and `fineLabels` is absent; and for the same raw data without `finePatterns`, `scoreInputFor` deep-equals what it returned before this task and `"fineLabels" in input` is false. In `test/knows.test.ts`: the fine line's `effect` is the new sentence.
- [ ] **Step 3: Run** the four files. Expected: FAIL (`fine.ts` missing, `fineLabels` unknown, old wording).
- [ ] **Step 4: Implement**: move `swapDraft`, then `fine.ts`, the loader, the three engine edits, the `effect`.
- [ ] **Step 5: Verify.** `pnpm --filter @moosa/api exec tsx --test test/review/fine.test.ts test/score/purchase-context.test.ts test/score/engine.test.ts test/score/persona.test.ts test/review/load.test.ts test/review/settle.test.ts test/patterns/swap-draft.test.ts test/patterns/service.test.ts test/knows.test.ts`: pass (say which database tests were skipped). `pnpm typecheck`, `pnpm lint` clean.
- [ ] **Step 6 (higher-capability testing): the persona's day.** On a persona reset the same morning with the goal "limit, delivery, 10 000 Ft a week" (Márton's check of 5 Dec: Sun 6 Dec shows yesterday at 33 and asks about a late Wolt purchase; a "treat" answer gives 47): mark "delivery on deadline days" fine on the Patterns tab. Expected: yesterday reads 47 without a tap on the purchase, the day card no longer asks about it, and the Conscious choices reason starts "Fine for you (". Take the answer back on the profile page: 33 again. Report the numbers seen; if they differ, report them and why, do not adjust the rule.
- [ ] **Step 7: Commit** `git commit -m "score a fine pattern's purchases as a treat on purpose"`.

---

### Task 6: Staying current: new habits after onboarding

**Goal and rationale:** today habits are looked for once, in onboarding, and never after four are answered. Moosa should look again when enough has happened, ask before using anything new, and put the question where it is seen: Today's card, delivered over dotwire, opening the profile.

**Files:**
- Create: `apps/api/src/lib/habits/renotice.ts`
- Modify: `packages/shared/src/habits.ts` (`NOTICED_HABIT_LIMITS.refreshItems`), `packages/shared/src/moosa.ts` (`moosaKindSchema`), `apps/api/src/lib/habits/store.ts` (room on a refresh), `apps/api/src/routes/chat.ts` (`/token`), `apps/api/src/routes/habits.ts` (retire the line on an answer), `apps/mobile/components/today/MoosaCard.tsx`, `docs/CONSENT.md`
- Test: `apps/api/test/habits-renotice.test.ts` (new), `apps/api/test/habits-routes.test.ts` and `apps/mobile/test/inbox.test.ts` (extend)
- Read: `apps/api/src/lib/moosa/open.ts` (`nudgeOnOpen`: the in-memory cooldown to copy), `apps/api/src/lib/moosa/refresh.ts` (reading the last 50 inbox messages and redacting), `apps/api/src/lib/moosa/speak.ts` (the default `deliver`)

**Context and interactions:**
- `noticedHabitsFor(userId, { refresh })`: builds when the user has no rows, or with `refresh` (at most once in ten minutes). A build deletes every unanswered row and inserts fresh ones; its room is `maxItems − answered`, so after four answers nothing new is ever found. Nothing on the phone passes `refresh` today.
- `GET /api/chat/token` runs when the app connects to dotwire and already calls `nudgeOnOpen(userId)`.
- Today's `MoosaCard` shows the newest message that parses with `moosaMessageSchema` (`{ v: 1, id, kind, body, goalWords, evidence, option?, createdAt }`) and opens Ask Moosa on a tap. `moosaPostSend` pushes only `kind: "nudge"`. The Ask Moosa thread shows any such message as a Moosa line.
- Live check (spec, Design validation): on the seed persona the build returned four habits, and asked again with two marked answered it returned new ones and none of the two.

**Interfaces:**
- Consumes: Task 2 (`habitRows`), Task 3 (`HabitsDeps` seams).
- Produces, in `renotice.ts`:

```ts
export const RENOTICE_EVERY_MS = 24 * 3_600_000;
export const RENOTICE_PURCHASES = 10;
export type HabitRowLite = { id: string; factKey: string; text: string; evidence: string; answer: string | null; createdAt: Date };
export function isDue(rows: HabitRowLite[], purchasesSince: number): boolean;
export function noticedLine(habit: { id: string; text: string; evidence: string }, at: Date): MoosaMessage;
export type RenoticeDeps = {
  rows: (userId: string) => Promise<HabitRowLite[]>;
  purchasesSince: (userId: string, since: Date) => Promise<number>;
  build: (userId: string, refresh: boolean) => Promise<unknown>;
  deliver: (userId: string, content: string) => Promise<unknown>;
  now: () => Date;
};
export async function renotice(userId: string, deps?: Partial<RenoticeDeps>): Promise<"not_due" | "nothing_new" | "asked">;
export function noticeOnOpen(userId: string, now?: number, run?: (userId: string) => void): boolean;
export async function retireNoticed(userId: string, habitId: string, deps?: { messages: (userId: string) => Promise<{ seq: number; senderId: string; content: string }[]>; redact: (userId: string, seq: number) => Promise<unknown> }): Promise<number>;
```

- `HabitsDeps` gains `retire?: (userId: string, habitId: string) => void`.

**Invariants and failure behavior:**
- `isDue`: false while any row has `answer === null`. With no rows: true. Otherwise true when `purchasesSince >= RENOTICE_PURCHASES` (purchases dated after the newest row's `createdAt`).
- `renotice`: read rows; not due → `not_due` (and `purchasesSince` is not read when a question is waiting or there are no rows). Remember the `factKey`s; `build(userId, rows.length > 0)`; read rows again; the first unanswered row whose `factKey` is new → `deliver(userId, JSON.stringify(noticedLine(row, now)))` → `asked`; none → `nothing_new`. A throw anywhere is caught, logged with `console.warn("[habits] renotice failed")` and returns `nothing_new`.
- `noticedLine`: `{ v: 1, id: habit.id, kind: "noticed", body: `I noticed something: ${text} Is that you?`, goalWords: null, evidence: habit.evidence || null, createdAt: at.toISOString() }`, with `text` cut so `body` stays within 300 characters.
- `noticeOnOpen`: like `nudgeOnOpen`, one run per user per `RENOTICE_EVERY_MS`, kept in memory; returns whether it ran; the default `run` is `void renotice(userId)`.
- `store.ts`: `const room = refresh ? NOTICED_HABIT_LIMITS.refreshItems : NOTICED_HABIT_LIMITS.maxItems - answered.length;` with `refreshItems: 2`. The first build and `shown()` are unchanged.
- `retireNoticed`: among the last 50 inbox messages, redact each one sent by Moosa that parses as a `noticed` message with `id === habitId`; returns how many. Errors are swallowed.
- `routes/habits.ts`: after a successful `PUT`, call `(deps.retire ?? retireLater)(userId, id)` and then the reload from Task 3.
- `routes/chat.ts`: `noticeOnOpen(userId)` on the line after `nudgeOnOpen(userId)`.
- `MoosaCard.tsx`: a `noticed` message opens `/knows`, with the accessibility label "Open what Moosa knows about you"; every other kind behaves as today.
- The newest Moosa line wins Today's card, as today. The question is never lost: it waits under "New" on the profile page.

- [ ] **Step 1: Write the failing tests** in `apps/api/test/habits-renotice.test.ts`, with `row(key, answer)` returning `{ id: <a GUID per key>, factKey: key, text: `Text ${key}.`, evidence: `evidence ${key}`, answer, createdAt: new Date("2026-12-01T10:00:00Z") }`, and `deps(over)` returning fakes that record `built` (as `[userId, refresh]` pairs) and `sent`, with `purchasesSince` 0 and `now` fixed unless overridden:

```ts
test("a re-check is due only with no open question and enough new purchases", () => {
  assert.equal(isDue([], 0), true);
  assert.equal(isDue([row("a", "yes")], 9), false);
  assert.equal(isDue([row("a", "yes")], 10), true);
  assert.equal(isDue([row("a", "yes"), row("b", null)], 50), false);
});
test("a new fact is asked about once, with its evidence", async () => {
  let rows = [row("a", "yes")];
  const d = deps({ rows: async () => rows, purchasesSince: async () => 12, build: async () => { rows = [...rows, row("b", null)]; } });
  assert.equal(await renotice("u1", d.deps), "asked");
  const line = moosaMessageSchema.parse(JSON.parse(d.sent[0] ?? ""));
  assert.equal(line.kind, "noticed"); assert.equal(line.body, "I noticed something: Text b. Is that you?"); assert.equal(line.evidence, "evidence b");
  assert.equal(await renotice("u1", d.deps), "not_due");
  assert.equal(d.sent.length, 1);
});
test("nothing new, not due and a failing build send nothing", async () => {
  const same = deps({ rows: async () => [row("a", "yes")], purchasesSince: async () => 12 });
  assert.equal(await renotice("u1", same.deps), "nothing_new");
  const quiet = deps({ rows: async () => [row("a", "yes")], purchasesSince: async () => 2 });
  assert.equal(await renotice("u1", quiet.deps), "not_due"); assert.equal(quiet.built.length, 0);
  const boom = deps({ rows: async () => [], build: async () => { throw new Error("ai"); } });
  assert.equal(await renotice("u1", boom.deps), "nothing_new"); assert.equal(boom.sent.length, 0);
});
test("the first build for a user without habits is not a refresh", async () => {
  const d = deps({ rows: async () => [] });
  await renotice("u1", d.deps);
  assert.deepEqual(d.built, [["u1", false]]);
});
test("once a day per user", () => {
  const ran: string[] = [];
  const run = (u: string) => ran.push(u);
  assert.equal(noticeOnOpen("u9", 1_000, run), true);
  assert.equal(noticeOnOpen("u9", 1_000 + RENOTICE_EVERY_MS - 1, run), false);
  assert.equal(noticeOnOpen("u9", 1_000 + RENOTICE_EVERY_MS, run), true);
  assert.deepEqual(ran, ["u9", "u9"]);
});
test("answering retires the line that asked", async () => {
  const redacted: number[] = [];
  const messages = async () => [
    { seq: 4, senderId: "moosa", content: JSON.stringify(noticedLine({ id: HABIT, text: "T.", evidence: "e" }, new Date())) },
    { seq: 5, senderId: "moosa", content: JSON.stringify(noticedLine({ id: OTHER, text: "T.", evidence: "e" }, new Date())) },
    { seq: 6, senderId: "u1", content: JSON.stringify(noticedLine({ id: HABIT, text: "T.", evidence: "e" }, new Date())) },
  ];
  assert.equal(await retireNoticed("u1", HABIT, { messages, redact: async (_u, seq) => { redacted.push(seq); } }), 1);
  assert.deepEqual(redacted, [4]);
});
```

  In `test/habits-routes.test.ts`: a successful `PUT` calls `retire` with the user and the habit id; a 404 does not. In `apps/mobile/test/inbox.test.ts`: a Moosa message `{ v: 1, id: <uuid>, kind: "noticed", body: "I noticed something: T. Is that you?", goalWords: null, evidence: "e", createdAt: <iso> }` becomes a thread item with that body.
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/habits-renotice.test.ts test/habits-routes.test.ts` and `pnpm --filter @moosa/mobile exec tsx --test test/inbox.test.ts`. Expected: FAIL (module missing; `noticed` is not a kind).
- [ ] **Step 3: Implement.** Defaults: `rows` is `habitRows`; `purchasesSince` counts the user's transactions with `occurred_at` after the date; `build` is `(u, refresh) => noticedHabitsFor(u, { refresh })`; `deliver` is the same room send `speak.ts` uses (add Moosa and the user to the inbox room, `sendAsUser` as `MOOSA_SENDER_ID`), imported lazily.
- [ ] **Step 4: Edit `docs/CONSENT.md`**: in the row that covers habits, say that Moosa looks for new habits again after onboarding (when the app opens, at most once a day, once enough new purchases have arrived), with the same data and under the same switch, and asks before it uses one. Add where the profile is described, or as a new row "What Moosa knows about you": it is put together on the server from data already stored there (habits you confirmed, your answers about patterns and purchases, your Pause reasons, your usual spending); it is not kept on the phone; opening it sends nothing to an AI service.
- [ ] **Step 5: Verify.** The three test files plus `test/habits.test.ts test/moosa/push.test.ts test/routes-auth.test.ts`: pass. `pnpm typecheck`, `pnpm lint` clean.
- [ ] **Step 6 (higher-capability testing): see it happen.** Local API with keys and dotwire, a freshly seeded persona without habits. Open the app: within a minute Today's card says "I noticed something: … Is that you?"; a tap opens the profile page with that habit under "New"; "Yes, that's me" moves it to "You confirmed" and the card on Today no longer shows the question. Open the app again: no second question. Report what was run and seen, and what could not be.
- [ ] **Step 7: Commit** `git commit -m "look for new habits after onboarding and ask on today"`.

---

### Task 7: Routing log and the whole thing, run for real

**Goal and rationale:** the living docs say where the idea went, and the feature has been run, not only tested in pieces.

**Files:**
- Modify: `docs/FEATURES_LATER.md` (routing log)
- Read: `docs/DEMO.md` (do not edit: it is Márton's)

- [ ] **Step 1: Merge `origin/main`** into the branch and resolve any conflict as the Global Constraints say.
- [ ] **Step 2: Add one row** at the end of the routing log table in `docs/FEATURES_LATER.md`: date `5 Dec`; idea "A profile that updates itself: what Moosa knows about you with where each line came from, a way to take a line back, new habits looked for after onboarding, and a 'Fine for me' pattern scoring as a treat on purpose"; where it went "Issue #144, branch `feat/144-profile`; spec docs/superpowers/specs/2026-12-05-self-evolving-profile-design.md. Computed on read, no new table; the rule is in `docs/SCORE.md` ('What Moosa learned'); weights do not move".
- [ ] **Step 3: Full checks.** From the repo root: `pnpm typecheck`, `pnpm lint`, `pnpm test`. Expected: no type errors, no new Biome errors, every test passes. Report the counts and anything skipped.
- [ ] **Step 4 (higher-capability testing): the acceptance, on the seeded persona.**
  1. The page shows at least three things, each with a source.
  2. Take a confirmed habit back, then: the next review's insight is worded without it; Ask Moosa "what habits do you know about me?" does not name it; a MoosPause check on a shop of that kind does not use it (or, without the extension at hand, the `POST /api/purchase-check` response for such a shop).
  3. The persona's day with the pattern marked fine and taken back, as in Task 5 step 6.
  4. A new account with no purchases: the page shows its empty line.
- [ ] **Step 5: Commit** `git commit -m "log the self-evolving profile in the routing log"`.

After the last task: stop. Do not push and do not open a pull request; report the branch state and what was and was not verified, and list for the user what needs a person: the order of this rule and #145's guess (Péter), and the persona's demo number and setup steps (Márton).
