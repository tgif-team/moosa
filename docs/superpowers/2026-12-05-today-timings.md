# Today load timings (#173)

Baseline taken on Sat 5 Dec 2026 at 20:55 CET, on code equal to `origin/main` 01f0446, before any of the one-request work. Task 8 of the plan fills the "after" column with the same method.

## Cases

- **Open**: the three GETs Today fires together, timed until all three have returned:
  - `/api/review` (yesterday)
  - `/api/review?date=<today>`
  - `/api/review/range?from=<today-27>&to=<today>`
- **Tap**: one `/api/review?date=<today-3>`, a tap on an older day.
- **Cold**: that user's `review_cache` rows deleted before each run. **Warm**: the rows from earlier runs kept, every response is a cache hit.

## Results (median of 3 runs, ms)

| Case | Cache | Where | Before | After |
|------|-------|-------|-------:|------:|
| Open | cold | local | 2027 | |
| Open | warm | local | 112 | |
| Tap | cold | local | 1204 | |
| Tap | warm | local | 38 | |
| Open | cold | deployed | | |
| Open | warm | deployed | | |
| Tap | cold | deployed | | |
| Tap | warm | deployed | | |

Raw local runs (ms): open cold 4903, 1266, 2027; tap cold 1013, 1300, 1204; open warm 142, 112, 111; tap warm 38, 39, 35.

## Local method

- **In process, no HTTP:** port 3001 was held by another running API, so a scratchpad `tsx` script (run from `apps/api` with `--env-file=../../.env`) imports the Hono `app` from `apps/api/src/app.ts` and calls `app.request(...)`. The numbers include auth, the bank refresh middleware, the review code, local Postgres (5433) and any outbound AI calls. They do not include HTTP, TLS or network time. Task 8 uses the same method.
- **Throwaway account:** signed up through `app.request("/api/auth/sign-up/email")`, as `apps/api/test/demo-reset-routes.test.ts` does, and the session cookie sent on every GET. Seeded with `pnpm db:seed <email>` (121 transactions, 58 calendar events, 5 workouts). The account was deleted afterwards. No `review_cache`, `user` or `session` rows were left.
- **The database pool was warmed** with one untimed `/api/auth/get-session` before timing.
- **AI keys:** `.env` has `MISTRAL_API_KEY` and `DECISION_API_KEY` set, so cold runs called the real models. This is why cold was run only 3 times per case.
  - Open cold, run 1: 8 Mistral calls and 5 Clef (`api.berget.ai`) calls.
  - Open cold, runs 2 and 3: 2 Mistral calls each, the insights for the two daily reviews. The range never asks the AI.
  - Tap cold: 1 Mistral call per run.
  - Warm: no outbound calls.
- **Why open cold run 1 is the outlier:** only `review_cache` is cleared between cold runs. The AI answers stored elsewhere (goal matching, decisions) survive, so only run 1 pays for them, together with the process's first-time warm-up. The median shows the usual case where the cache is cold but those answers are already stored.
- **Cache headers:** they confirmed every run. Cold runs were `miss`, `miss`, `hits=0; misses=28`, and warm runs were `hit`, `hit`, `hits=28; misses=0`.

## Deployed (not measured yet)

Deployed numbers need a session cookie for the persona account on `https://aibuilders.pasztormark.dev`. With one, the warm figures are the same three GETs (open) and one GET (tap) sent with `cookie: <session cookie>`.

Cold numbers need Márk to clear the persona's cached reviews on the server first. The SQL (not run):

```sql
delete from review_cache
where user_id = (select id from "user" where email = '<persona email>');
```
