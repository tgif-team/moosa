# Today load timings (#173)

Baseline taken on Sat 5 Dec 2026 at 20:55 CET, on code equal to `origin/main` 01f0446, before any of the one-request work. The "after" column was taken on the same day at about 21:20 CET, on branch `feat/173-week-load-speed` at 900e34d, with the same method.

## Cases

- **Open, before**: the three GETs Today fired together, timed until all three had returned:
  - `/api/review` (yesterday)
  - `/api/review?date=<today>`
  - `/api/review/range?from=<today-27>&to=<today>`
- **Open, after**: one `GET /api/review/today?date=<today>`. It returns the 28-day range and the last 7 days in full, with their timelines.
- **Tap, before**: one `/api/review?date=<today-3>`, a tap on an older day.
- **Tap, after**: no request. The 7 days come in the open response, so a tap reads from what the phone already has.
- **Cold**: that user's `review_cache` rows deleted before each run. **Warm**: the rows from earlier runs kept, every response is a cache hit.

## Results (median of 3 runs, ms)

| Case | Cache | Where | Before | After |
|------|-------|-------|-------:|------:|
| Open | cold | local | 2027 | 162 |
| Open | warm | local | 112 | 90 |
| Tap | cold | local | 1204 | no request |
| Tap | warm | local | 38 | no request |
| Open | cold | deployed | | after merge |
| Open | warm | deployed | | after merge |
| Tap | cold | deployed | | after merge |
| Tap | warm | deployed | | after merge |

Raw local runs before (ms): open cold 4903, 1266, 2027; tap cold 1013, 1300, 1204; open warm 142, 112, 111; tap warm 38, 39, 35.

Raw local runs after (ms): open cold 142, 166, 162; open warm 93, 90, 61.

What the comparison means:

- Every local "after" figure is below its "before" figure. Open cold drops from about 2 s to about 0.16 s because no model call happens before the response any more. Open warm drops a little, from 112 to 90 ms: one request instead of three, on a warm cache. Taps send no request at all.
- Before, cold times swung widely (1266 to 4903 ms) with Mistral and Clef latency. After, they stay between 142 and 166 ms because the response never waits on a model. Warm after varied from 61 to 93 ms.
- The numbers are in-process, with no HTTP, TLS or network time. On a phone the network round trip comes on top, once per open after the change and three times (plus one per tap) before. So the real-world gain should be larger than these numbers show.

## After: the response does not wait on the model

The model calls now run in a background step after the response. To check that a slow model doesn't slow the open, the same cold open was run with the outbound model calls stubbed to answer late:

| Model | Open cold raw (ms) | Median | Model calls during the response |
|-------|--------------------|-------:|----------------------------------|
| Real Mistral and Clef (`.env` keys) | 142, 166, 162 | 162 | 0 |
| Stub, every call answers after 2 s | 137, 182, 159 | 159 | 0 |
| Stub, every call answers after 8 s | 148, 147, 181 | 148 | 0 |

The response time stays the same as the model slows down. The background step took about 2 to 6 s with the real model, 6 to 10 s with the 2 s stub, and 19 to 35 s with the 8 s stub. These durations come from the script waiting for quiet, minus its 3 s quiet window.

With the 8 s stub, the AI insight was not stored, and yesterday and today kept the rules text. The background still uses `composeInsight`'s 3 s insight timeout (`INSIGHT_TIMEOUT_MS`), so a model slower than 3 s never produces an AI insight, even though nothing waits on it any more. With the 2 s stub, the AI insight was stored for both days.

Cache header (`X-Review-Cache`): every cold run returned `hits=0; misses=28` and every warm run `hits=28; misses=0`. Every response had 28 range days and 7 full days and was about 24 KB.

Outbound calls with the real keys, all made in the background, none during the response:

- Cold run 1: 4 to `api.mistral.ai` and 4 to `api.berget.ai` (Clef).
- Cold runs 2 and 3: 2 to Mistral each, the insights for yesterday and today.
- Warm: none.

## Local method

- **In process, no HTTP:** port 3001 was held by another running API (for the "after" run, pid 48887; it answers 401 to an unauthenticated `/api/review/today`, but also to `/api/review/nope`, so the probe can't tell which code it serves), so a scratchpad `tsx` script (run from `apps/api` with `--env-file=../../.env`) imports the Hono `app` from `apps/api/src/app.ts` and calls `app.request(...)`. The numbers include auth, the bank refresh middleware, the review code, local Postgres (5433) and any outbound AI calls. They do not include HTTP, TLS or network time. Task 8 used the same method, in `today-timing-after.mts` in the session scratchpad.
- **Throwaway account:** signed up through `app.request("/api/auth/sign-up/email")`, as `apps/api/test/demo-reset-routes.test.ts` does, and the session cookie sent on every GET. Seeded with `pnpm db:seed <email>` (121 transactions, 58 calendar events, 5 workouts). The account was deleted afterwards. No `review_cache`, `user` or `session` rows were left.
- **The database pool was warmed** with one untimed `/api/auth/get-session` before timing.
- **AI keys:** `.env` has `MISTRAL_API_KEY` and `DECISION_API_KEY` set, so cold runs called the real models. This is why cold was run only 3 times per case.
  - Open cold, run 1: 8 Mistral calls and 5 Clef (`api.berget.ai`) calls.
  - Open cold, runs 2 and 3: 2 Mistral calls each, the insights for the two daily reviews. The range never asks the AI.
  - Tap cold: 1 Mistral call per run.
  - Warm: no outbound calls.
- **Why open cold run 1 is the outlier:** only `review_cache` is cleared between cold runs. The AI answers stored elsewhere (goal matching, decisions) survive, so only run 1 pays for them, together with the process's first-time warm-up. The median shows the usual case where the cache is cold but those answers are already stored.
- **Cache headers:** they confirmed every run. Cold runs were `miss`, `miss`, `hits=0; misses=28`, and warm runs were `hit`, `hit`, `hits=28; misses=0`.
- **After run, waiting for the background step:** the open's AI work now runs after the response, behind a per-user, per-date guard in the module. The headline numbers are timed through `app.request` of the route, as before. After each run, the script waited until no outbound model call had been in flight for 3 s before starting the next run. This way a cold run never started while the previous background step was still running, and the model calls stayed bounded: 3 cold runs with the real keys, as in the baseline. Each "after" process used its own fresh throwaway account, so run 1 is comparable with the baseline's run 1. All three were deleted, with 0 `review_cache`, `user` and `session` rows left, and no `timing-%@example.test` user left in the database.
- **Dotwire refresh:** calls to the local dotwire on 8080 were recorded and blocked in the script, so the refresh never reached dotwire or the other API on 3001.

## Live checklist (Task 8)

No simulator was booted and port 3001 belongs to another process, so the app was not run. Each item is either not run or checked at the API level only, without the app.

| # | Check | Status |
|---|-------|--------|
| 1 | Week columns and hero on open | Not run (needs a simulator on 3001). API level only: the open returns 28 range days and 7 full days in one response. |
| 2 | All 7 columns instant, no placeholder cards | Not run (needs a simulator on 3001). API level only: all 7 full days, with timelines, are in the open response, so a tap needs no request. |
| 3 | Pull to refresh | Not run (needs a simulator on 3001). |
| 4 | Answering "what was going on?" rolls the hero before the refetch | Not run (needs a simulator on 3001). |
| 5 | A purchase opened from the timeline fills in at once | Not run (needs a simulator on 3001). |
| 6 | Kill and reopen: the week shows before the network answers | Not run (needs a simulator on 3001). |
| 7 | Sign out and in as another account: no flash of the old week | Not run (needs a simulator on 3001). |
| 8 | AI insight swaps in after open (dotwire refresh) | API level: pass for the server's part. In each cold run with the real key, `insight_source` for yesterday and today was `rules` at response time. After the background step it was `llm` for both in runs 1 and 2. In run 3 it was `llm` for yesterday only: today stayed `rules`. The model's answer was not accepted, and the reason was not captured. It may have been the 3 s insight timeout or the insight guard. Each cold run sent one refresh (`POST /admin/rooms/<inbox room>/messages`). Warm runs made no model calls and sent no refresh. The swap on the phone was not checked. |

### Manual steps for Márk

1. Stop whatever holds port 3001 if it is yours, then start the API on this branch: `pnpm --filter @moosa/api dev` (port 3001), with `pnpm db:up` running (Postgres on 5433, dotwire on 8080). Check `.env` has `MISTRAL_API_KEY` set.
2. Start the app against it: `EXPO_PUBLIC_API_URL=http://localhost:3001 EXPO_PUBLIC_DOTWIRE_URL=http://localhost:8080 pnpm --filter @moosa/mobile ios`, on a booted simulator. Sign in with a seeded account (`pnpm db:seed <email>`) that has the AI setting on.
3. Open Today. The week columns and the hero appear. In the API log there is one `GET /api/review/today` and no `/api/review`, `/api/review/range` or `/api/review?date=` calls.
4. Watch the insight. About 2 to 6 s after open, it should change from the rules text to the AI text without any action, through the dotwire refresh.
5. Tap each of the 7 columns. Each must switch at once, with no placeholder cards and no new `/api/review` request in the API log. For each of the 7 days, also open the score contributor screen and check it opens with that day's data.
6. Pull to refresh. The view reloads through one `GET /api/review/today`.
7. Answer a purchase's "what was going on?". The hero score rolls to the new value before the refetch lands.
8. Open a purchase from the timeline. Its details fill in at once, with no spinner.
9. Cold start with the cached week. Kill the app, cut the API (stop the dev server), and reopen. The week is drawn from `today-review.json` in the app's document folder before the network answers. On a first install, check that the first successful open creates that file (`File.write`), and that the next cold start draws from it.
10. First-load error. On a fresh install, or after sign-out, with the API stopped: Today shows the ErrorState and no week columns.
11. Sign out from each of the four sign-out places: Settings (`app/(app)/settings.tsx`), goal onboarding (`app/(app)/onboarding/goal.tsx`), the deletion-pending screen (`components/settings/DeletionPending.tsx`) and the delete-data group (`components/settings/DeleteDataGroup.tsx`). After each one, sign in as another account: no flash of the old week, and the cached week file is gone.
12. Write down pass or fail per step in this file, under the checklist above.

## Deployed (not measured yet, "after" only after merge)

Deployed numbers need a session cookie for the persona account on `https://aibuilders.pasztormark.dev`. With one, the "before" warm figures are the same three GETs (open) and one GET (tap) sent with `cookie: <session cookie>`. After merge, the "after" open is one `GET /api/review/today?date=<today>` with the same cookie, and the tap has no request.

Cold numbers need Márk to clear the persona's cached reviews on the server first. The SQL (not run):

```sql
delete from review_cache
where user_id = (select id from "user" where email = '<persona email>');
```
