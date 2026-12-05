# Today in One Request Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use **custom-implementation** (it wraps superpowers:subagent-driven-development) to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Today draws from one fast request, `GET /api/review/today`. No request waits for the bank, the calendar or the model. AI work happens in the background and reaches the phone through the dotwire refresh. A cold start draws the last answer from a file.

**Architecture:**
- **Server:** a pure per-day compute, plus one batched upsert that never lets a rules row replace an AI insight for the same inputs (#135). `/today` scores the 28 days from stored decisions only, answers, then runs one background step: full window load, re-store of changed days, Y+T insight upgrade, one `refreshLater`.
- **Phone:** one TanStack query under `reviewKey`. A file cache seeds it as stale `initialData`. The optimistic answer update and the purchase placeholder learn the new shape.

**Tech Stack:** Hono, Drizzle (drizzle-orm 0.45.4, `onConflictDoUpdate` with `setWhere`), Postgres, zod in `@moosa/shared`, Expo 58 + `expo-file-system` (`File`, `Paths`, `textSync`), TanStack Query 5, `node:test` via `tsx --test`, Biome.

**Spec:** `docs/superpowers/specs/2026-12-05-today-one-request-design.md` (read it first; it wins over this plan on intent).

## Global Constraints

- Branch `feat/173-week-load-speed`, based on `origin/main` 5066ff8. Never push to `main`.
- No code comments of any kind, not even `shortcut:` notes (user rule). It overrides the codebase's comment-heavy style.
- Commits: local, one line, imperative (`add today review endpoint`). No body. No `Co-Authored-By`, `Claude-Session` or any other trailer. Stage only the files you changed. Never push or open a PR; Márk does that after the final review.
- One implementer at a time. The lefthook pre-commit typechecks the whole workspace.
- New API route goes in the existing `review` router (`apps/api/src/routes/review.ts`). New shared schemas go in `packages/shared/src/review.ts`, exported through the package's existing barrel.
- No new dependencies.
- `REVIEW_CACHE_VERSION` stays `"review-v8"`: the stored row content does not change.
- `GET /api/review`, `/api/review/range` and `/api/review/week` keep their request and response contracts.
- Checks, from the repo root:
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm --filter @moosa/api test`
  - `pnpm --filter @moosa/mobile test`

  DB-backed API tests need `pnpm db:up` (Postgres on 5433) and skip themselves when it is down. Run `pnpm db:push` if main added columns.
- Live runs: the API is pinned to port 3001. Check `lsof -iTCP:3001` first and don't stop another session's server; ask Márk.

## Review Focus

1. **Two Today opens in quick succession:** the second must not start a second model call or a second refresh. The background guard covers this, and a test pins it in Task 4.
2. **Signing out and in as another user on the same phone:** no flash of the first user's week. The file is cleared on session loss, and `read` checks `userId` (Task 5).
3. **The app left open across midnight:** the query key includes `today`, so the next render asks for the new day. The file from yesterday is ignored because of the date check (Task 5 test).
4. **Saving "what was going on?" on a day shown from `/today`:** the hero and that day's column move before the refetch (Task 7 test).
5. **The background step failing** (model down, calendar fetch error, DB hiccup): the response is already sent, nothing throws unhandled, and the next open simply retries (Task 4 test with a throwing stub).

---

### Task 1: Baseline timings on main (testing role, before any code)

**Goal and rationale:** #173's acceptance needs "before" numbers taken before anything changes.

**Files:**
- Create: the timing script in the session scratchpad, not in the repo.
- Read: `apps/mobile/lib/config.ts` (deployed URL `https://aibuilders.pasztormark.dev`), `docs/DEMO.md` (persona, `pnpm db:seed <email>`), `apps/api/src/routes/review.ts`.

**Context and interactions:**
- Today's open is three GETs fired together:
  - `/api/review` (Yesterday)
  - `/api/review?date=<today>`
  - `/api/review/range?from=<today-27>&to=<today>`
- A tap on an older day is `/api/review?date=<that day>`.
- Sign in with better-auth: `POST /api/auth/sign-in/email` with `{email, password}`, then keep the cookie jar.

**Acceptance and verification:**
- **Local:**
  - Register a throwaway account on the local API (3001) and run `pnpm db:seed <email>`.
  - **Cold** = delete that user's `review_cache` rows (`delete from review_cache where user_id = ...` against 5433).
  - Measure "open" as the wall time until all three parallel GETs have returned, and "tap" as one `/api/review?date=<today-3>`.
  - Take each figure 3 times, cold and warm, and record the median.
- **Deployed:** only if Márk supplies a persona session cookie. Same open and tap figures, warm cache only. Cold needs Márk to clear rows on the server, so give him the SQL and don't run it.
- Write the numbers to `docs/superpowers/2026-12-05-today-timings.md` as a table: case, cold/warm, local/deployed, before, after (blank). Commit `record today load baseline timings`.
- [ ] Step 1: start the local API on 3001 (`pnpm --filter @moosa/api dev`), seed the persona, write the timing script.
- [ ] Step 2: run cold and warm, 3× each; record the medians.
- [ ] Step 3: commit the timings file.

---

### Task 2: Bank check on open never waits

**Goal and rationale:** every `/review/*` GET awaits up to 5 s of bank sync. Answer from what is stored and let the bank finish in the background.

**Files:**
- Modify: `apps/api/src/lib/bank/refresh.ts`, in `refreshBankOnOpen`: `budgetMs: 5000` becomes `budgetMs: 0`.
- Test: `apps/api/test/bank-refresh-budget.test.ts`, new and DB-backed. Copy the skip pattern from `apps/api/test/review/ai-store.test.ts:1-33`.
- Read: `apps/api/src/lib/bank/store.ts` `refreshStaleBanks` (around line 518), `connectionRows`, `syncConnection`, the `BankClient` type; `apps/api/src/app.ts:44`.

**Context and interactions:**
- `refreshStaleBanks` races the sync against `budgetMs` and never throws.
- `lastAttemptAt` is set when a sync starts.
- `everyMs` is 60 s when a `psu` header is present and 6 h otherwise, so a refetch caused by the dotwire refresh does not sync again. There is no loop.
- The background schedule (`startBankSchedule`) is untouched.

**Interfaces:** Produces nothing new.

**Invariants and failure behavior:**
- With `budgetMs: 0`, `refreshStaleBanks` resolves on the next tick even if the sync never settles.
- A sync failure is still logged, never thrown.

- [ ] **Step 1: Write the failing test** `test("a zero budget does not wait for a slow bank")`:
  - Insert a throwaway user and one bank connection row (fields per `bankConnections` in `@moosa/db`, `lastSyncedAt` null).
  - Call `refreshStaleBanks(userId, () => slowClient, { psu: null, everyMs: 0, budgetMs: 0 })`, where `slowClient`'s first method `syncConnection` calls returns a promise that never resolves.
  - Assert the call resolves within 200 ms (`Promise.race` with a 200 ms timer that rejects).
  - Also assert `refreshBankOnOpen`'s source passes `budgetMs: 0`. A simple `readFileSync` + `match(/budgetMs: 0/)` is acceptable, since the middleware needs a session to exercise.
  - Clean up the rows in `after`.
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/bank-refresh-budget.test.ts`. Expected: the source assertion FAILS; the zero-budget race may already pass.
- [ ] **Step 3: Implement:** change `budgetMs: 5000` to `budgetMs: 0` in `refreshBankOnOpen`.
- [ ] **Step 4: Verify:** the same command PASSES, and `pnpm typecheck` PASSES.
- [ ] **Step 5: Commit** `stop review requests waiting on the bank`.

---

### Task 3: Per-day compute without awaits, one batched write, #135 guard

**Goal and rationale:**
- `getReviewDays` awaits `reviewFor` for each of 28 days, and every miss awaits its own write.
- A rules row stored by a range can replace an AI insight for the same inputs (#135).
- Make the compute synchronous, store all misses in one statement, and guard AI rows. `/range`, `/week`, `ask.ts` and `pause/room.ts` all gain.

**Files:**
- Modify: `apps/api/src/lib/review/service.ts`: `reviewFor`, `store`, `getReviewDays`.
- Test: `apps/api/test/review/review-cache.test.ts`, new and DB-backed.
- Read:
  - `service.ts` in full.
  - Callers: `getDailyReview` (same file), `getReviewRange` → `routes/review.ts`, `lib/moosa/ask.ts:337`, `lib/pause/room.ts:79` (400 ms timeout); `getWeekSummary` in `weekly-service.ts`.
  - Existing tests: `apps/api/test/review/ai-store.test.ts`, `apps/api/test/settings-routes.test.ts:195-222`.

**Context and interactions:**
- `reviewFor(userId, w, date, cached, withLlm, context, now)` does three things today:
  - builds `input` with `reviewIsToday: date === todayIn(now)` (this must be kept);
  - on a fingerprint hit, optionally upgrades the insight (`withLlm` path, used only by `getDailyReview`);
  - on a miss, computes and stores.
- `getDailyReview` must keep its exact behaviour: single day, awaits the AI upgrade, returns `cache: "hit" | "miss"`.

**Interfaces:**
- Produces, in `service.ts`. Exported so Task 4 can use them:
  - `export type DayRow = { date: string; fingerprint: string; review: DailyReview; insightSource: "rules" | "llm" }`
  - `export function computeDay(w: ReviewWindow, date: string, cached: CacheRow | undefined, context: InsightContext, now: Date): { review: DailyReview; input: ScoreInput; kinds: ReturnType<typeof dayKinds>; fingerprint: string; hit: boolean }`
    - Pure; no I/O. On a hit it returns the cached review. On a miss it returns `computeDailyReview(input)`, whose `insight` is the rules text.
  - `export async function storeDays(userId: string, rows: DayRow[]): Promise<void>`
    - Does nothing for `[]`.
    - One `insert(reviewCache).values([...]).onConflictDoUpdate({ target: [reviewCache.userId, reviewCache.date], set: { fingerprint: sql\`excluded.fingerprint\`, review: sql\`excluded.review\`, insight_source: sql\`excluded.insight_source\`, computed_at: sql\`excluded.computed_at\` }, setWhere: <guard> })`, using the Drizzle column names the existing `store` uses.
    - The guard is `not (review_cache.insight_source = 'llm' and review_cache.fingerprint = excluded.fingerprint and excluded.insight_source = 'rules')`.
  - `export async function cachedRows(userId, from, to)` and `export async function insightContext(userId)`: export the existing functions unchanged.
  - `getReviewDays` keeps its signature and return type. Internally it does one `Promise.all` load (unchanged: `loadReviewWindow`), then `computeDay` for each day, then one `storeDays` call with the misses (`insightSource: "rules"`).
  - `getDailyReview`: keep its behaviour. It may use `computeDay` + `storeDays` for the miss path and keep the `composeInsight` upgrade with a single-row `storeDays(userId, [{..., insightSource: "llm"}])`. Delete the old `store` and `reviewFor` once unused.

**Invariants and failure behavior:**
- A miss with a changed fingerprint overwrites any row, including an `llm` one: the old insight described other data.
- An `llm` upgrade overwrites a rules row with the same fingerprint, because the guard only blocks rules-over-llm.
- The returned review for a guarded day may carry the rules insight in that one response. That is acceptable: the stored row stays `llm`, and the next read serves it.
- Day order in `getReviewDays` output stays oldest first, with no gaps (`weeklySummary` depends on it).

- [ ] **Step 1: Write the failing tests** in `review-cache.test.ts`. Throwaway user; seed 3 transactions on `daysAgo(2)` like `ai-store.test.ts`:
  - `test("a rules write keeps an AI insight for the same inputs")`:
    1. Call `getReviewDays(ME, DAY, DAY)` to store the rules row.
    2. `update review_cache set insight_source='llm', review = jsonb_set(review, '{insight}', '"AI words"')`.
    3. Call `storeDays(ME, [{date: DAY, fingerprint: <same fp from the row>, review: <rules review>, insightSource: "rules"}])`.
    4. Read the row back. Assert `insight_source === "llm"` and `review.insight === "AI words"`.
  - `test("a rules write with new inputs replaces an AI insight")`: same setup, but `storeDays` with `fingerprint: "other"`. Assert `insight_source === "rules"` and `fingerprint === "other"`.
  - `test("a 28-day range stores every day in one go")`:
    - Call `getReviewDays(ME, daysAgo(27), daysAgo(0))`.
    - Assert `days.length === 28`, dates strictly ascending, `misses === 28` on the first call, 28 rows in `review_cache` for ME.
    - On a second call, assert `hits === 28`.
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/review/review-cache.test.ts`. Expected: FAIL, because `storeDays` is not exported.
- [ ] **Step 3: Implement** `computeDay`, `storeDays`, the exports and the `getReviewDays` / `getDailyReview` rewiring as specified in the Interfaces block.
- [ ] **Step 4: Verify:**
  - The new tests PASS.
  - `pnpm --filter @moosa/api test` PASSES, including `ai-store.test.ts`, `settings-routes.test.ts` and `weekly*.test.ts`.
  - `pnpm typecheck` PASSES.
- [ ] **Step 5: Commit** `build review days without awaits and keep stored AI insights`.

---

### Task 4: `GET /api/review/today` with a fast window and one background step

**Goal and rationale:**
- One request gives Today everything.
- It answers from stored decisions only (no calendar refresh, no model).
- Then one background step:
  1. Refreshes calendars and runs the AI decisions.
  2. Re-stores changed days.
  3. Upgrades the Y+T insight.
  4. Sends one dotwire refresh if anything changed.

**Files:**
- Modify: `apps/api/src/lib/review/load.ts`. Add `loadStoredWindow`.
- Modify: `apps/api/src/lib/review/after-answer.ts`. Use `loadStoredWindow`; behaviour is unchanged.
- Modify: `apps/api/src/lib/review/service.ts`. Add `getTodayReview` and `todayBackground`.
- Modify: `apps/api/src/routes/review.ts`. Add `.get("/today", ...)`.
- Modify: `packages/shared/src/review.ts`. Add `reviewTodayQuerySchema` and `reviewTodayResponseSchema`, with types.
- Test: `apps/api/test/review/today.test.ts` (new, DB-backed, stubs `globalThis.fetch` and `MISTRAL_API_KEY` like `ai-store.test.ts:97-140`). Also add `/api/review/today` to `apps/api/test/routes-auth.test.ts` if that file lists routes that must 401.
- Read:
  - `ai-decide.ts` `storedDecisions` (line 355) and `aiDecisions`.
  - `after-answer.ts:39-52`.
  - `insight.ts` `composeInsight(review, llm?, timeoutMs?, knownHabits?, purchaseContext?)` and `insightLlm.isLive`.
  - `settle.ts` `dayKinds`, `settleState`.
  - `load.ts` `timelineFor`, `loadReviewWindow`.
  - `lib/moosa/refresh.ts` `refreshLater(userId, deliver?)`.
  - `dates.ts` `reviewDateError`, `todayIn`.

**Context and interactions:**
- `loadReviewWindow` awaits two slow things:
  - `refreshStaleCalendars`, up to 3 s;
  - `aiDecisions`: model calls for goal matches, event kinds and hard days.
- `dayAfterAnswer` already avoids both with `loadRawWindow` + `privacySettings` + `buildWindow` + `storedDecisions`. Its doc comment explains why a later full load's different fingerprint is correct.
- The mobile `useMoosaInbox` (`apps/mobile/lib/moosa.ts`) invalidates `reviewKey` one second after a new `{type:"refresh"}` in the inbox room. `refreshLater` sends exactly that, fire-and-forget.

**Interfaces:**
- Consumes from Task 3: `computeDay`, `storeDays`, `DayRow`, `cachedRows`, `insightContext`.
- Produces:
  - `load.ts`: `export async function loadStoredWindow(userId: string, from: string, to: string): Promise<ReviewWindow>`
    - `Promise.all([loadRawWindow(userId, from, to), privacySettings(userId)])` → `buildWindow` → `{...w, ...(await storedDecisions(userId, w, settings))}`.
    - `after-answer.ts` calls it with its existing `deps` stores. Extend the signature with an optional 4th `deps` param matching what `dayAfterAnswer` passes (`store`, `hardDayStore`, `patternStore`).
  - `packages/shared/src/review.ts`:
    - `reviewTodayQuerySchema = z.object({ date: dateSchema })`
    - `reviewTodayResponseSchema = z.object({ date: dateSchema, range: z.array(reviewRangeItemSchema).length(28), days: z.array(todayResponseSchema).length(7) })`
    - `export type ReviewTodayResponse`
    - `export const TODAY_RANGE_DAYS = 28`, `export const TODAY_FULL_DAYS = 7`
  - `service.ts`:
    - `export async function getTodayReview(userId: string, date: string, now: Date = new Date(), deps: { onBackground?: (p: Promise<void>) => void } = {}): Promise<ReviewTodayResponse>`
    - `export async function todayBackground(userId: string, from: string, date: string, served: Map<string, string>, now: Date): Promise<void>`. `served` maps date → fingerprint.
  - Route: `GET /api/review/today?date=YYYY-MM-DD`.
    - 401 signed out (`requireUser`).
    - 400 `Invalid query` on a malformed date (the `invalid` helper).
    - 400 `{error}` when `reviewDateError(date, now)` is set.
    - 200 with `ReviewTodayResponse`.
    - Header `X-Review-Cache: hits=<n>; misses=<m>` like `/range`.
    - It runs behind `refreshBankOnOpen` automatically, since it is under `/review/*`.

**`getTodayReview` behaviour:**
1. `from = addDays(date, -27)`.
2. `Promise.all([loadStoredWindow(userId, from, date), cachedRows(userId, from, date), insightContext(userId)])`.
3. `computeDay` for each of the 28 days; `storeDays` the misses as `"rules"`, awaited.
4. `range` = 28 × `{date, stage, score, tier}`.
5. `days` = the last 7 × `{...review, timeline: timelineFor(w, input), ...settleState(w, input, review, now)}`, the same body `getDailyReview` builds.
6. Start `todayBackground(userId, from, date, served, now)` and pass the promise to `deps.onBackground` (tests await it). Otherwise `void` it, with a `.catch` that logs `today background failed: <name>`.
7. Return.

**`todayBackground` behaviour:**
- Guarded by a module `Set<string>` keyed `${userId}:${date}`. If the key is present, return at once. Remove it in `finally`.
- The guard is in-process because the API runs as one process. That limit is recorded in the spec, not in a code comment.

Steps:
1. `w = await loadReviewWindow(userId, from, date)`.
2. `[cached, context] = await Promise.all([cachedRows(...), insightContext(userId)])`.
3. For each of the 28 days: `computeDay(w, d, cached.get(d), context, now)`. Where the result's `fingerprint !== served.get(d)` and it is a miss, collect it. `storeDays(collected as "rules")`. Set `changed = collected.length > 0`.
4. If `context.ai && insightLlm.isLive`: for `d` in `[addDays(date, -1), date]` whose stored or just-computed row is not `"llm"`, call `composeInsight(review, undefined, undefined, context.habits, kinds)`. If `source === "llm"`, `storeDays(userId, [{date: d, fingerprint, review: {...review, insight: text}, insightSource: "llm"}])` and set `changed = true`.
5. If `changed`, call `refreshLater(userId)` once.

**Invariants and failure behavior:**
- The response never awaits `refreshStaleCalendars`, `aiDecisions` or `composeInsight`.
- The background never throws to the caller.
- A second `getTodayReview` while one background runs does not start another.
- A quiet second open (nothing undecided, insights already `llm`) makes no model call and sends no refresh, so the refetch it triggers does not loop.
- Settings off (`aiUsesPurchaseDetails` false): no insight upgrade. `aiDecisions` follows the user's switches as before.

- [ ] **Step 1: Write the failing tests** in `today.test.ts`. Seed like `ai-store.test.ts`, with the AI setting on and `MISTRAL_API_KEY` set. The `fetch` stub records calls and is controllable:
  - `test("answers without waiting for the model")`:
    - Stub `fetch` to never resolve.
    - `getTodayReview(ME, today, now, { onBackground: (p) => (bg = p) })` resolves within 1500 ms.
    - Assert `range.length === 28` and `days.length === 7`.
    - Assert `days.at(-1).date === today` and `days[i].timeline` is an array.
    - Assert `range.at(-1).score === days.at(-1).score`.
  - `test("the background stores the AI insight once and sends one refresh")`:
    - Stub `fetch` to answer the insight task with `{insight: "AI words"}` and the decision tasks with valid empty answers.
    - Inject a recording `deliver` by stubbing what `refreshLater` uses, or assert on the inbox via the same seam `apps/api/test/moosa/refresh.test.ts` uses.
    - Await `bg`. Assert the `review_cache` rows for yesterday and today have `insight_source === "llm"`, and exactly one refresh was delivered.
    - Call `getTodayReview` again and await its `bg`. Assert no new insight fetch and no second refresh.
  - `test("two quick opens run one background")`:
    - Call twice without awaiting the first `bg`; await both.
    - Assert the insight task was fetched at most 2 times in total (Y+T), not 4.
  - `test("a failing background does not reject")`: `fetch` throws. `getTodayReview` resolves, and `bg` resolves (it does not reject).
  - Route tests (same file, through `app.request` like `apps/api/test/purchase-context-routes.test.ts`):
    - Signed out → 401.
    - `?date=nope` → 400.
    - A future date → 400.
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/review/today.test.ts`. Expected: FAIL, because `getTodayReview` is not exported.
- [ ] **Step 3: Implement** the schemas, `loadStoredWindow` (with `after-answer.ts` switched to it), `getTodayReview`, `todayBackground` and the route, as specified.
- [ ] **Step 4: Verify:**
  - The new tests PASS.
  - `pnpm --filter @moosa/api test` PASSES, including the after-answer and purchase-context route tests.
  - `pnpm typecheck` and `pnpm lint` PASS.
  - Run `curl -s -b <jar> "http://localhost:3001/api/review/today?date=<today>" | jq '.range|length, .days|length'` against a live local API. Expected `28` and `7`.
- [ ] **Step 5: Commit** `add today review endpoint that never waits for the model`.

---

### Task 5: File cache for the last `/today` answer, cleared on sign-out

**Goal and rationale:** a cold start draws the week at once. The file must never show another user's data or a stale day as fresh.

**Files:**
- Create: `apps/mobile/lib/today-cache.ts`.
- Modify: `apps/mobile/app/_layout.tsx` (`RootLayout`): clear the file when the session goes from present to absent.
- Test: `apps/mobile/test/today-cache.test.ts`.
- Read: `apps/mobile/lib/week-store.ts` (an injected-store pattern, errors swallowed), `apps/mobile/lib/connections-data.ts:10` (how `File` from `expo-file-system` is already imported).

**Interfaces:**
- Consumes: `ReviewTodayResponse` from `@moosa/shared` (Task 4).
- Produces:
  - `export type TextFile = { exists: boolean; textSync(): string; write(content: string): void | Promise<void>; delete(): void }`
  - `export function createTodayCache(file: TextFile): { read(userId: string, date: string): ReviewTodayResponse | undefined; write(userId: string, data: ReviewTodayResponse): void; clear(): void }`
  - `export const todayCache = createTodayCache(new File(Paths.document, "today-review.json"))`
- The stored JSON is `{ userId, data }`. `read` returns `data` only when `userId` matches and `data.date === date`. Otherwise it returns `undefined`.

**Invariants and failure behavior:**
- Every method swallows errors.
- A corrupt or missing file reads as `undefined`.
- `read` is synchronous, because it is used for `initialData`.
- `write` is fire-and-forget.

- [ ] **Step 1: Write the failing tests** with an in-memory `TextFile` stand-in:
  - `"reads back what it wrote for the same user and day"`
  - `"ignores another user's answer"`
  - `"ignores an answer from an earlier day"`
  - `"treats a corrupt file as missing"`
  - `"clear removes it"`
  - `"a throwing file never throws"`
- [ ] **Step 2: Run** `pnpm --filter @moosa/mobile exec tsx --test test/today-cache.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `today-cache.ts`. In `_layout.tsx`, add a `useEffect` on `session?.user.id` that calls `todayCache.clear()` when the previous id was defined and the current one is not (keep the previous id in a `useRef`). This covers all four `signOut` sites: `settings.tsx`, `onboarding/goal.tsx`, `DeletionPending.tsx` and `DeleteDataGroup.tsx`.
- [ ] **Step 4: Verify:** the tests PASS, and `pnpm typecheck` and `pnpm lint` PASS.
- [ ] **Step 5: Commit** `keep the last today answer on the phone`.

---

### Task 6: Today and the contributor screen read one query

**Goal and rationale:** one request per open. A column tap does no request. The first paint comes from the file.

**Files:**
- Modify: `apps/mobile/lib/review.ts`. Add `useReviewToday`; delete `useReview` and `REVIEW_DAYS`/`ReviewDay` if unused afterwards (`rg -n "useReview\b|REVIEW_DAYS|ReviewDay" apps/mobile`).
- Modify: `apps/mobile/lib/week-data.ts`. Delete `useReviewRange` (its only caller is Today).
- Modify: `apps/mobile/app/(app)/(tabs)/index.tsx`.
- Modify: `apps/mobile/app/(app)/contributor/[key].tsx` (line 43 reads `useReview(day ?? "Yesterday").data`).
- Read:
  - `apps/mobile/lib/week.ts`: `dateOf`, `selectionFor`, `remapSelection`, `DaySelection`.
  - `components/today/WeekColumns.tsx`: `days: ReviewRangeItem[] | undefined`, the last 7 drawn.
  - `components/today/ScoreHero.tsx`: `loading` prop.
  - `components/today/DayCard.tsx`, `Contributors`.

**Context and interactions:**
- Today currently calls `useReview(day)`, `useReview(other)` and `useReviewRange(today-27, today)`.
- Pull-to-refresh refetches the day and the range. Focus refetches both.
- Every `reviewKey` invalidation must hit the new query. They all invalidate by the `["review"]` prefix, so the key must start with `reviewKey`. The sites are: `demo.ts`, `purchase-context.ts`, `settings-data.ts`, `connections-data.ts`, `moosa.ts` (×2), `transactions.ts`, `gym.ts`, `knows-data.ts`, `patterns-data.ts`, and the `KEYS` map in `app/(app)/moosa.tsx`.

**Interfaces:**
- Consumes: `todayCache` (Task 5), `ReviewTodayResponse` (Task 4), and the hono client `api.api.review.today.$get({ query: { date } })`.
- Produces:
  - `export function useReviewToday(): UseQueryResult<ReviewTodayResponse>`, in `lib/review.ts`.
    - Key `[...reviewKey, userId, "today", today]` with `today = localDate(new Date())`.
    - `queryFn` fetches with `parseResponse`, then `todayCache.write(userId, data)`, and returns `data`.
    - `initialData: () => userId ? todayCache.read(userId, today) : undefined`, with `initialDataUpdatedAt: 0`.
    - `enabled: userId !== undefined`, `retry: 1`.
  - `export function dayFrom(data: ReviewTodayResponse | undefined, date: string): TodayResponse | undefined`, a pure helper in `lib/review.ts`.

**Today (`index.tsx`):**
- `const today = useReviewToday()`.
- `review = dayFrom(today.data, dateOf(day, today))`.
- `<WeekColumns days={today.data?.range} ...>`.
- ScoreHero `loading={today.isPending}`, which is false once file data is present.
- The placeholder cards show only while `today.isPending`.
- The error state uses `today.isError` and `today.refetch`.
- Pull-to-refresh: `today.refetch()`. Focus: `today.refetch({ cancelRefetch: false })`. Keep the `mounted` ref logic.
- Keep `remapSelection`. Rename the local variable if `today` clashes with the existing date string.

**Contributor screen:** `dayFrom(useReviewToday().data, dateOf(day ?? "Yesterday", localDate(new Date())))`.

**Invariants:**
- No other `/api/review` or `/api/review/range` request from Today.
- A day outside the last 7 cannot be selected (the columns only offer 7).
- `dayFrom` returns `undefined` for a missing date rather than throwing.

- [ ] **Step 1: Write the failing test** `apps/mobile/test/today-day.test.ts`:
  - `dayFrom` returns the matching day.
  - It returns `undefined` for a date not among the 7, and for `undefined` data.
- [ ] **Step 2: Run** `pnpm --filter @moosa/mobile exec tsx --test test/today-day.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the hook, `dayFrom`, the Today and contributor changes, and the deletions.
- [ ] **Step 4: Verify:**
  - `pnpm --filter @moosa/mobile test`, `pnpm typecheck` and `pnpm lint` PASS.
  - `rg -n "review\.range|useReviewRange|useReview\(" apps/mobile/app apps/mobile/lib apps/mobile/components` shows no Today/contributor use.
- [ ] **Step 5: Commit** `load today from one request`.

---

### Task 7: Optimistic answer and purchase placeholder understand the new shape

**Goal and rationale:** saving "what was going on?" must still move the hero and the column at once (#102). Opening a purchase from the timeline must still fill in instantly. Márk asked to keep this optimistic.

**Files:**
- Modify: `apps/mobile/lib/day-card.ts` (`isDayReview`, `applyAnswer`, around lines 66-95).
- Modify: `apps/mobile/lib/purchase-context.ts` (`useSaveContext`, `setQueriesData` around line 30).
- Modify: `apps/mobile/lib/transactions.ts` (`useTransaction` `placeholderData`, around line 31).
- Test: `apps/mobile/test/day-card.test.ts` (extend it).

**Context and interactions:**
- `useSaveContext` writes `applyAnswer(cached, saved)` over every `reviewKey` entry that passes `isDayReview` (has `date` and `timeline`), then invalidates.
- `/today` data has `date`, `range` and `days`, but no `timeline`, so it is skipped today.
- `useTransaction`'s placeholder searches `review?.timeline?.find` over all `reviewKey` entries.

**Interfaces:**
- Produces, in `day-card.ts`:
  - `export function isTodayReview(data: unknown): data is ReviewTodayResponse`. True when it is an object with array `days` and array `range`.
  - `export function applyAnswerToToday(data: ReviewTodayResponse, saved: Partial<PurchaseContextResponse>): ReviewTodayResponse`
    - Maps `days` through `applyAnswer`.
    - For the matching `range` item (`date === saved.date`), sets `score` and `tier` from `saved` when both are defined.
    - Returns the same object reference when nothing matched.
- `useSaveContext`'s updater: `isDayReview(c) ? applyAnswer(c, saved) : isTodayReview(c) ? applyAnswerToToday(c, saved) : c`.
- `useTransaction`'s placeholder: for each entry, look in `review.timeline` if present, else in `review.days?.flatMap(d => d.timeline)`.

- [ ] **Step 1: Write the failing tests** in `day-card.test.ts`:
  - `"an answer moves that day in today's days and its column"`. Assert the new `score`/`tier` in `days[i]` and `range[j]`; the other days are unchanged.
  - `"an answer for a day outside today's seven changes nothing"`. Assert the same reference is returned.
  - `"isTodayReview tells the shapes apart"`. A day review gives false; a range response (`{from, to, days: ReviewRangeItem[]}`, no `range` key) gives false.
- [ ] **Step 2: Run** `pnpm --filter @moosa/mobile exec tsx --test test/day-card.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the two functions and wire `useSaveContext` and `useTransaction`.
- [ ] **Step 4: Verify:** `pnpm --filter @moosa/mobile test`, `pnpm typecheck` and `pnpm lint` PASS.
- [ ] **Step 5: Commit** `keep answers and purchase details instant with the today request`.

---

### Task 8: After timings and live run (testing role)

**Goal and rationale:** #173's acceptance, and "tested and working" per CLAUDE.md: the real thing is exercised.

**Files:** update `docs/superpowers/2026-12-05-today-timings.md`.

**Acceptance and verification:**
- **Local timings, same method as Task 1:**
  - "open" = one `GET /api/review/today?date=<today>`.
  - "tap" = 0 requests; record "no request".
  - Cold and warm, 3× each, medians.
  - Expected: open, cold and warm, below the baseline; no figure waits on the model. Check with the Mistral key set: the response time does not grow with a slow model. Use the stub from Task 4 if no key is available locally.
- **Simulator/phone run with the local API** (`EXPO_PUBLIC_API_URL=http://localhost:3001`, `EXPO_PUBLIC_DOTWIRE_URL=http://localhost:8080`):
  1. Open Today and check the week columns and the hero.
  2. Tap all 7 columns. Each must be instant, with no placeholder cards.
  3. Pull to refresh.
  4. Answer a purchase's "what was going on?". The hero rolls before the refetch.
  5. Open a purchase from the timeline. It fills in at once.
  6. Kill and reopen the app. The week shows before the network answers.
  7. Sign out and in as another account. There is no flash of the old week.
  8. With the AI setting on and a key set, the insight swaps to the AI text a moment after open (dotwire refresh).
- Screenshots via `agent-browser` are not applicable to the native app. Note what was checked by hand.
- **Deployed "after" numbers:** only after merge. Leave the column marked "after merge".
- [ ] Step 1: run the local timings and record them.
- [ ] Step 2: run the live checklist and record pass/fail per item.
- [ ] Step 3: commit `record today load timings after the change`.
