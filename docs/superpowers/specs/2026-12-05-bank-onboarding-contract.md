# Bank connection in onboarding: server–app contract (#46)

Written 5 Dec by the orchestrator so the server and app work can run in parallel. Both sides build to these shapes. A change goes through the orchestrator.

## Decisions (Péter, 5 Dec)

- The deployed server runs an Enable Banking **sandbox** application now: every user sees "Connect your bank" and can connect the test bank. Real banks (your own Revolut through Expo Go) come in a follow-up issue. Nothing here may block that. It is a second application with an allow-list, so the code must keep working with `EB_SANDBOX=false` plus `EB_ALLOWED_USER_IDS`.
- "Connect your bank" is the primary head start. The statement file is the secondary option, in plain words (most people don't know what a CSV is).
- "Before you go" is its own short screen between picking a bank and the bank login.
- After a bank connect, "Not my account" disconnects and removes what was fetched.
- The spending step stays a one-tap confirm when history exists.
- Hungarian banks, plus the sandbox test bank.
- **AI is useful in onboarding:** it reviews the imported history (bank or file) and proposes a few foundational habits ("It looks like…"). The user confirms each one or says it isn't right. Confirmed habits are known from day one; rejected ones are never used.

## Server

### `GET /api/bank/banks?country=HU`, changed

```ts
{ banks: { name: string; country: string; logo: string | null; sandbox: boolean }[] }
```

`logo` is the ASPSP logo URL from Enable Banking, if any. In sandbox the list also contains the mock bank (whatever country it sits under), sorted first. `sandbox` is true for that test bank, so the app can show a "this is a test bank" note.

### `BankConnection`, one field added

`syncing: boolean`: true while the first fetch is still running in the background.

### `POST /api/bank/complete`, changed response (201)

```ts
{
  connection: BankConnection | null;
  imported: number;       // new purchases saved
  linked: number;         // existing rows (e.g. statement import) matched, not copied
  syncing: boolean;       // first fetch passed its time budget and continues in the background
  warning: string | null; // connected, but the fetch failed for now; safe to show
  summary: HabitSummary | null; // buildSummary over ALL the user's purchases; null while syncing
}
```

- **Time budget:** about 20 s for the first fetch inside the request. After that it returns `syncing: true` and the fetch continues. The app then polls `GET /api/bank/connections` until `syncing` is false, and reads `GET /api/import/summary`.
- **Safe to retry:** the same signed-in user sending the same `state` again within 10 minutes gets the current result, not `login_expired`. Store the consumed state with its connection id instead of deleting it.

### `GET /api/bank/callback`

An unknown or expired `state` gives a small, calm HTML page ("This bank login has expired. Go back to Moosa and try again.") with a link to `moosa://bank?error=expired`, instead of plain text.

### Learning stage

`summary.learning.stage` must use exactly the score engine's rule (`lib/score/stage.ts`). Days a bank connection covered (its fetched period) count as data days even without purchases, the same way statement import periods do.

### Habits the AI noticed (new): `apps/api/src/routes/habits.ts`, table `packages/db/src/tables/habits.ts`

```ts
type NoticedHabit = {
  id: string;            // uuid
  kind: "weekday" | "category" | "merchant" | "recurring" | "payday" | "weekend" | "other";
  text: string;          // ≤ 120 chars, second person, e.g. "Sundays are your biggest food delivery day."
  evidence: string;      // ≤ 80 chars, from the data, e.g. "9 of the last 12 Sundays"
  answer: "yes" | "no" | null;
};
// POST /api/habits/noticed   → 200 { items: NoticedHabit[] }  (0–4 items)
//   Builds once from stored purchases and returns the stored list on later calls. `?refresh=true` rebuilds.
// PUT  /api/habits/noticed/:id { answer: "yes" | "no" } → 200 { item: NoticedHabit }
```

- The facts are computed by code first: weekday peaks, category share and frequency, frequent merchants, recurring charges, spending after payday, weekend against weekday. The AI (existing Mistral client, `generateStructured` through `llm-seam`) only picks the 3–4 most useful facts, relevant to the user's goals first, and phrases them. It may not add numbers that aren't in the facts.
- With no AI key, or on an AI error, it falls back to rule-phrased text.
- **Bank and statement rows have no time of day**, so never say morning, evening or late night.
- Needs at least 14 days of history and 10 purchases; otherwise `items: []`.
- Confirmed habits (`answer: "yes"`) go into the context the daily review insight and the Pause question already use. Rejected ones are left out. The score engine does not change.

### Errors

As today: `{ code, error }` for bank errors. 401, 404 and 500 have no `code`, so the app checks the status first.

## App

- `apps/mobile/lib/onboarding/bank-consent.ts` holds all the wording shown before and around the bank login. It is owned by the consent-wording agent; the app builder imports it and does not edit it.
- Return URL: `Linking.createURL("bank")`. That gives `moosa://bank` in a build and `exp://…/--/bank` in Expo Go. Open the login with `WebBrowser.openAuthSessionAsync(url, returnUrl)`. Add `app/bank.tsx` as a fallback for when the OS opens the link in the app directly: it finishes the login the same way, then returns to the step.
- The purchases step keeps its step key; the new screens are phases inside it, so no shared enum change is needed.

## Server build notes (5 Dec, server builder)

Where the server differs from or adds to the text above:

- `summary.learning.purchases` now counts **flexible** purchases (fixed costs left out), because that is what the score engine counts for its stage. `stage` calls the engine's own rule (`stageOf` in `lib/score/stage.ts`): day 7 is still learning.
- The score engine itself still counts only days with a purchase or a reflection; covered statement and bank periods count in the summary only. So right after a bank connect the summary can say a later stage than the Today screen. Not changed here.
- `POST /api/bank/connect`: the app may send `country: "HU"` for the test bank; the server looks it up by name and uses the country Enable Banking lists it under.
- `POST /api/bank/complete`: a repeat while the first request is still exchanging the code waits up to 35 s for it, then gives `bank_unreachable` (502). After `no_accounts` the login is used up (a repeat gives `login_expired`). A failed code exchange leaves the login usable for another try.
- `POST /api/bank/connections/:id/sync` also returns `linked`.
- `GET /api/bank/callback` for an unknown or expired state: status 400, HTML; the link goes to the login's own return URL (e.g. `exp://…/--/bank`) with `?error=expired` when the state is known, else `moosa://bank?error=expired`.
- Habits: answered habits are kept and returned on later calls (with their `answer`); a `?refresh=true` rebuild only replaces unanswered ones and never suggests an answered fact again.
