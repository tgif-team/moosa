# Today in one request (#173, #135, bank add-on)

- **Work:** Today gets everything it shows from one request, `GET /api/review/today`: the full review for each of the last 7 days and score/tier for all 28. The server builds the 28 days without awaiting each one and stores them in one write. No request waits for the model or the bank. AI insights for Yesterday and Today are written in the background and pushed to the phone through the existing dotwire refresh. The phone keeps the last answer in a file and draws it at once on a cold start.
- **Scope:** `apps/api/src/lib/review/service.ts`, `apps/api/src/routes/review.ts`, `apps/api/src/lib/bank/refresh.ts`, `packages/shared/src/review.ts`, `apps/mobile/app/(app)/(tabs)/index.tsx`, `apps/mobile/app/(app)/contributor/[key].tsx`, `apps/mobile/lib/review.ts` (or `week-data.ts`), `apps/mobile/lib/transactions.ts`, a small file-cache module in `apps/mobile/lib/`, and the sign-out path. `/api/review`, `/api/review/range` and `/api/review/week` keep their contracts.
- **Locked decisions:**
  - One request (option A), chosen over prefetching separate days. It removes the 3× window load, the 3× bank check and the #135 duplicate model calls at the root.
  - Background AI for Yesterday and Today only, followed by a live dotwire refresh. Model cost stays at today's level (≤ 2 calls per changed day), and taps never wait.
  - The last `/today` answer is kept in a file (`expo-file-system`, already installed) and shown on a cold start, ignored on a new local day. No new dependency.
  - `refreshBankOnOpen` budget goes from 5000 to 0. The handoff decided this; the 60 s / 6 h `everyMs` prevents a refetch loop.
  - Extra care for invalidation: every existing `reviewKey` invalidation must refresh the new query, the file never beats a server answer, and it is gone after sign-out.
  - The optimistic fill of a purchase from Today's cache (`useTransaction` placeholder) keeps working with the new shape.
- **Open assumptions:**
  - Deployed "before" timings need a persona session cookie from Márk. Without one, timings are taken locally (seeded persona, `main` vs branch). Deployed "after" timings can only come after merge, because the server deploys from `main`.
  - `REVIEW_CACHE_VERSION` is not bumped: what is stored per row stays the same. Bump it if the builder changes the stored review.
  - Builder check done; its findings are folded in (#102 optimistic update, more invalidation sites, single-process guard). Márk chose to move the window's own AI decisions and the calendar refresh to the background as well (option 1).

## Intent and constraints

Máté sees Today stall on open (the week card on empty tracks until 28 days are built) and on the first tap of each older day (hero back to loading, placeholders, sometimes a model call). #135 is the same code: Today loads the review window three times per open, and a range miss can store the rule-based insight over a fresh AI one. The bank add-on: every review GET awaits up to 5 s of bank sync.

Success, from #173's acceptance:
- Timings written down before and after (open → columns drawn, tap → day drawn, cold and warm cache).
- The seven columns appear without waiting for the 21 days behind "usual". With one request they arrive together, so the whole request has to be fast: no model, no bank, no 28 sequential awaits.
- A column tap never waits for a model call. With this design a tap does no request at all.
- The second open draws the week faster than the first (file cache).
- `REVIEW_CACHE_VERSION` is bumped only if what is stored changes.

Constraints: hackathon mode, smallest diff, few files. New API route goes in the existing `review` router. Shared zod schemas go in `packages/shared/src/review.ts`. No code comments (user rule).

Rejected:
- (B) Keep `/review` per day and prefetch the 7 days: still 3+ window loads and bank checks per open.
- AI for all 7 days: up to 7 model calls per data change.
- No live swap: the first open of the day would always show the rule text.
- TanStack persister + AsyncStorage: 2–3 new dependencies for one query.
- No persistence: a cold start still shows the loading state.

## Proposed design

### API

**`GET /api/review/today?date=YYYY-MM-DD`** (`date` is the phone's local today; validate with the existing `reviewDateError`). The response is a new shared schema, `reviewTodayResponseSchema`:

```ts
{
  date: string,                // today
  range: ReviewRangeItem[],    // 28, oldest first, ending today (same items as /range)
  days: TodayResponse[],       // 7, oldest first, ending today (same body as GET /api/review)
}
```

**`getTodayReview(userId, date, now)`** in `service.ts`:
1. Load a **fast window**: `loadRawWindow` + `privacySettings`, then `buildWindow`, then `storedDecisions` (`ai-decide.ts:355`), the same path `dayAfterAnswer` uses (`after-answer.ts:39-52`). This avoids `loadReviewWindow`, which awaits `refreshStaleCalendars` (≤ 3 s) and `aiDecisions` (goal matches, event kinds, hard days: model calls). Run it alongside `cachedRows(userId, from, date)` and `insightContext(userId)`, where `from = date - 27`. One window load per open. Add a small exported helper in `load.ts` (`loadStoredWindow`) so this and `after-answer.ts` share it.
2. For each of the 28 days, compute without awaiting:
   - cache hit (same fingerprint): reuse the row;
   - miss: `computeDailyReview`, with the rules insight.
   Collect the misses.
3. Store all misses in **one** batched upsert: `insert(...).values(rows).onConflictDoUpdate`, with `set` taken from `excluded`. **#135 rule:** the conflict update has a `setWhere` that skips a row where the stored `insight_source = 'llm'` and the stored `fingerprint = excluded.fingerprint`. A rules row then never replaces an AI insight for the same inputs. A changed fingerprint still overwrites, because the old insight described other data.
4. For the last 7 days, build `TodayResponse` as `getDailyReview` does now: `{...review, timeline: timelineFor(w, input), ...settleState(w, input, review, now)}`. The `reviewIsToday` input added on main (`date === todayIn(now)`) must be kept; `reviewFor` already takes `now`.
5. Return, then start the background step without awaiting it.

**Refactor `getReviewDays`** onto the same no-await + one-write path, so `/range`, `/week`, `ask.ts` and the pause room (`room.ts`) gain the speed and the #135 rule too. Factor the shared part into a helper; `reviewFor`'s miss path stops calling `store` itself and returns the row to store. `getDailyReview` keeps its current behaviour (single day, awaits the AI upgrade). It is no longer used by Today but stays for compatibility.

**Background step**: one async function, not awaited, errors caught and logged, guarded per user by the in-process `Set` below. It runs in this order:
1. `loadReviewWindow(userId, from, date)`: refreshes stale calendars and runs `aiDecisions`, which asks the model only for what is undecided and stores its answers.
2. Recompute the 28 fingerprints on this full window. For each day whose fingerprint differs from the one just served, compute and store it (the same batched upsert). If any day changed, mark `changed`.
3. The insight upgrade below, run on the full window.
4. If anything changed or was upgraded, call `refreshLater(userId)` once.

The score can shift a moment after open; the user accepted this. A changed day is computed and stored twice; that is accepted too. With nothing undecided and fresh calendars, step 1 makes no model calls and step 4 sends nothing, so there is no loop.

**Insight upgrade** (step 3, only when `context.ai && insightLlm.isLive`): for each of Yesterday and Today whose stored `insightSource !== "llm"`, run `composeInsight(...)` (same arguments as `reviewFor` passes now: `habits`, `dayKinds(w, input)`). If it returns `source === "llm"`, store it with the same fingerprint and `"llm"`. The refresh is `refreshLater(userId)` (`apps/api/src/lib/moosa/refresh.ts`): it sends `{type:"refresh"}` to the inbox room, and `useMoosaInbox` then invalidates `reviewKey`.
- Errors are caught and logged, never thrown.
- Guard duplicates with an in-process `Set` keyed `userId:date`: two quick opens must not both call the model. My call: the API runs as one process, so this is enough. If the API ever runs more than one instance, it moves to a conditional update on `insight_source` (no code comment: user rule).
- The follow-up refetch finds `insightSource = "llm"` and does no further AI work, so there is no loop.

**Bank** (`apps/api/src/lib/bank/refresh.ts`, `refreshBankOnOpen`): `budgetMs: 5000` becomes `0`. The background schedule is unchanged. New purchases reach the phone through the existing `announceRecentPurchases` / `refreshLater` path. The handoff decided to skip the "nothing new" spinner signal and the announce/refresh ordering.

### Mobile

**`useReviewToday()`**:
- Key `[...reviewKey, userId, "today", today]`, so every existing `reviewKey` invalidation hits it: demo inject, purchase-context save, settings, connections, moosa inbox (both effects), transactions, `gym.ts`, `knows-data.ts`, `patterns-data.ts`, and the `KEYS` map in `moosa.tsx`.
- `queryFn` fetches `/api/review/today?date=<localDate>`, then writes the response to the file and returns it.
- `initialData` is read synchronously from the file, with `initialDataUpdatedAt: 0`, so the query is stale at once and fetches on mount. It is used only when the file's `userId` and `date` match the current ones.
- The file only ever holds a successful server answer.

**File cache**: one module with `read(userId, date)`, `write(userId, data)` and `clear()`, on `expo-file-system`, one JSON file. It swallows errors, like `week-store`. A corrupt file is treated as missing.

**Sign-out**: the file must be deleted. There are four `authClient.signOut()` sites: `settings.tsx:137`, `onboarding/goal.tsx:118`, `components/settings/DeletionPending.tsx:62` and `components/settings/DeleteDataGroup.tsx:28`. The builder picks one place that covers all of them, for example one effect in the authenticated layout that clears the file when the session becomes null. Checking `userId` on read is a second guard.

**Today** (`(tabs)/index.tsx`):
- Replace both `useReview` calls and `useReviewRange` with `useReviewToday()`.
- `review = data?.days.find(d => d.date === dateOf(day, today))`.
- `WeekColumns days={data?.range}`.
- Hero `loading` only while there is no data at all.
- Pull-to-refresh and refetch-on-focus refetch the one query.
- Keep `remapSelection` (past-midnight) from main. The key includes `today`, so a new day gets a new query.

**Contributor screen** (`contributor/[key].tsx:43`): it reads `useReview(day).data`. Switch it to the same `useReviewToday()` data, picking the day out the same way, so opening a contributor needs no extra request. If `useReview` is then unused, delete it.

**Optimistic answer (#102)** (`lib/purchase-context.ts` `useSaveContext`, `lib/day-card.ts` `isDayReview` / `applyAnswer`): saving "what was going on?" writes the new score over every cached day via `setQueriesData`, but only for objects that pass `isDayReview` (top-level `date` + `timeline`). The `/today` shape fails that check, so without a change the hero would stop moving at once. Márk asked to keep it optimistic. Teach the updater the new shape: for a `/today` object, apply `applyAnswer` to the matching `days[i]` and copy its new `score`/`tier` into `range[i]`, so both the hero and the column move. The existing invalidation that follows stays.

**`useTransaction` placeholder** (`lib/transactions.ts`): it reads `review?.timeline?.find` over every query under `reviewKey`. Teach it the new shape: also search `review?.days?.flatMap(d => d.timeline)`. The optimistic fill then keeps working.

## Design validation

**Read** (on `main` 5066ff8 after fast-forward):
- `service.ts`: `reviewFor`, `getDailyReview`, `getReviewDays`, `getReviewRange`, `store`, `fingerprint`.
- `routes/review.ts`, `load.ts` (`loadReviewWindow`: calendar refresh, raw load, `aiDecisions`), `weekly-service.ts`.
- `bank/refresh.ts`, `bank/store.ts` `refreshStaleBanks`, `app.ts:44`.
- `lib/moosa/refresh.ts` `refreshLater`, mobile `moosa.ts` `useMoosaInbox`.
- `(tabs)/index.tsx`, `WeekColumns.tsx`, `lib/review.ts`, `lib/week-data.ts`, `lib/transactions.ts`, `lib/settings-data.ts`, `lib/connections-data.ts`, `lib/purchase-context.ts`, `lib/demo.ts`.

**Traced:**
- `getReviewDays` callers: `getReviewRange` (route, `ask.ts:337`, `pause/room.ts:79` with a 400 ms timeout) and `getWeekSummary`. None rely on per-day store ordering.
- The `/range` HTTP route is called only by mobile `useReviewRange` (no extension use found). After this change Today stops using it; the route stays.
- `reviewKey` invalidations: the six sites listed above.

**Observed:**
- The cache-hit-upgrade branch in `reviewFor` is what makes a tapped older day wait for the model.
- Main already fixed `timeline?.find`.

**Not run:** no tests or timings yet. Everything about the proposed code is a prediction.

**Uncertain:**
- Drizzle `onConflictDoUpdate` `setWhere` support in the installed version. The builder checks; the fallback is a raw `sql` `where`.
- Whether `ScoreHero` rolls when data changes on a refetch (e934dbb claims "rolls on change").

## Interaction and verification handoff

| Surface / symbol | Current | Intended | Consumer updates | Check → expected |
| --- | --- | --- | --- | --- |
| `refreshBankOnOpen` (`bank/refresh.ts`) | awaits ≤ 5 s | `budgetMs: 0` | none | unit: `refreshStaleBanks` with `budgetMs: 0` resolves before a slow fake sync finishes |
| `getReviewDays` / `store` (`service.ts`) | 28 sequential awaits, 1 write per miss | no per-day await, 1 batched upsert | `/range`, `/week`, `ask.ts`, `room.ts` unchanged | existing review tests pass; new: 28 misses → one insert call |
| #135 upsert guard | rules row overwrites llm row | rules row skips an llm row with the same fingerprint | — | test: store llm for D, range miss for D with the same fp → row stays llm; changed fp → overwritten |
| `GET /api/review/today` (new) | — | `{date, range[28], days[7]}`; 400 on a bad date; 401 signed out | shared `reviewTodayResponseSchema` | route test: shape, lengths, `days[i]` equals `getDailyReview` body for that day (except insight wording) |
| Fast window (`loadStoredWindow`, `load.ts`) | `loadReviewWindow` awaits calendar refresh + `aiDecisions` | `/today` uses stored decisions only; `after-answer.ts` shares the helper | `after-answer.ts` | test with a fake `ask` that never resolves: `/today` still answers; existing after-answer tests pass |
| Background decide | — | full `loadReviewWindow` after the response; changed days re-stored; one `refreshLater` | — | test: an undecided purchase → response first, then the decision is stored, the changed day re-stored, refresh sent once; a second call with nothing undecided → no ask, no refresh |
| Background AI | single-day read awaits the model | Y + T upgraded after the response, then `refreshLater` | mobile `useMoosaInbox` refetches | test with a fake LLM: response returns before the LLM resolves; llm row stored; refresh sent once; second call does no AI |
| `getDailyReview` | used by Today | unchanged, used by nobody on Today | — | existing `ai-store.test.ts`, `settings-routes.test.ts` pass |
| `useReviewToday` + file cache | 3 queries, no persistence | 1 query, file `initialData` (stale), written only on success | `index.tsx`, `contributor/[key].tsx` | mobile test for read/write/date-mismatch/corrupt → missing; in app: second cold start draws the week before the network answers |
| `reviewKey` invalidations (10 sites) | refresh day + range | refresh the today query | none (same prefix) | in app: save a purchase answer → Today updates; demo inject → updates |
| Sign-out (4 sites) | — | file deleted | one shared hook or effect | in app: sign out, sign in as another user → no flash of the old user's week |
| `useSaveContext` optimistic update (`purchase-context.ts:30`, `day-card.ts:66`) | patches cached day reviews | also patches `/today`'s `days[i]` + `range[i]` | `isDayReview`/`applyAnswer` or a sibling | test: apply an answer to a `/today` object → that day's score/tier changes in `days` and `range`; in app: answer → hero rolls before the refetch |
| `useTransaction` placeholder | finds the purchase in day queries | also in `days[].timeline` | — | open a purchase from Today → fills at once |
| Today tap | new request per older day, may await the model | no request | — | in app: tap every column → instant |
| Timings | none | before/after, cold/warm, open → columns and tap → day | written to #173 | local: `main` vs branch with the seeded persona (`pnpm db:seed <email>`), cold = delete the user's `review_cache` rows; deployed before = only with a persona cookie |

Verification per CLAUDE.md: `pnpm` type-check, lint, API and mobile tests, plus a live run (live runs use port 3001, one worktree at a time).
