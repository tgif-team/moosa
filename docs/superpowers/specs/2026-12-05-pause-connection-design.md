# Pause connection: sign in the MoosPause extension and record its events (#21)

- **Work:** the MoosPause Chrome extension becomes a signed-in client of the Moosa API, with no phone needed. You register or sign in once in the extension popup. From then on every Pause (check, reason, decision) is saved to your account on the deployed server, including "Leave it". The popup offers a "Finish setting up your profile" step, so goal-aware questions work without the app. Reflections made while the server can't be reached are kept and sent later. A "left" Pause followed by buying the same thing earns no "left" points, silently.
- **Scope:**
  - **API:** better-auth config, plus the Pause reflection contract.
  - **Extension:** API client, background worker, popup/options page, content script, manifest, README.
  - **Shared:** `reflectionSchema`.
  - **Score:** `consciousChoices`.
  - **Docs:** `docs/FEATURES_LATER.md` routing log.
  - **Out of scope:** no mobile screen work; the reflection list on the phone comes with #13.
- **Locked decisions:**
  - **Sign-in:** email and password in the extension, through better-auth's `bearer` plugin (approach A). It's the same session system as the phone, and about 3 server lines.
  - **Register in the extension:** you said users can create an account there.
  - **Goals after register:** a non-blocking "Finish setting up your profile" card in the popup, using the existing Goals API. A mirror in the popup, not a web view: the app has no web build.
  - **Unreachable server:** keep and retry (outbox in `chrome.storage.local`). Signed out: send and store nothing.
  - **"Left, then bought it anyway":** handled silently in the score. No blocking, no message that accuses anyone.
  - **Abandoned Pause** (tab closed): inferred from a check with no reflection. No new event.
  - **Live update on the phone:** refetch, no push in #21. The live card comes later from #57/#58 (`docs/superpowers/specs/2026-12-05-moosa-live-line-design.md`); refetch stays the fallback.
- **Open assumptions** (each gets a concrete check in the handoff):
  - Responses to extension pages and the service worker expose the `set-auth-token` header without CORS changes, thanks to `host_permissions`.
  - better-auth's origin check receives `Origin: chrome-extension://<id>` from extension fetches.
  - `chrome.storage.local.setAccessLevel` is available. If not, the token is still unreachable from page scripts; only our own content script could read it.

## Intent and constraints

**Why:** a user installs the extension once, signs in, and never needs the phone for it. Every checkout Pause builds their Moosa profile: what they were about to buy, where, whether it fit their goals, their reason, and whether they went ahead. Choosing not to buy is the win and must be recorded. The user stays in control and is never guilt-tripped, but the score can't be gamed by clicking "Leave it" and buying anyway.

**Success (acceptance in #21, plus this conversation):**
- A user registers or signs in from the extension and is on the same account as the phone.
- A Pause on a real shop creates a check, and a reflection for both Continue and Leave it, for that user on the deployed server.
- A Pause finished offline reaches the server later.
- A signed-out extension never sends or stores purchase data, and still shows a Pause with the built-in question.
- The token is never readable by page scripts.
- A newly registered user can set goals from the popup, and their next Pause is goal-aware.
- "Left" followed by a matching purchase that day earns no "left" points, with no accusing text anywhere.
- `apps/extension/README.md` explains sign-in and what is sent.

**Anti-goals:**
- Blocking a purchase.
- Shaming copy.
- Nagging inside the Pause overlay about the unfinished profile.
- Purchase data leaving the browser while signed out.
- Creating transactions from the extension. The real purchase arrives from the bank, and the score already links Pauses to it, so creating one would count it twice.

**Constraints:**
- Manifest V3.
- All network calls go through `apps/extension/src/api/client.ts`.
- Shop pages never see the token.
- better-auth `^1.7.29` already has the `bearer` plugin (checked: `typeof bearer === "function"`).
- The deployed API runs `tsx src/server.ts` in Docker with no `NODE_ENV` (`apps/api/Dockerfile`, `compose.prod.yaml`), so config must not be gated on `NODE_ENV`.
- Hackathon pace: touch few files.

**Approaches considered:**
- **A. `bearer` plugin** *(picked)*: token in `chrome.storage.local`, `Authorization: Bearer`.
- **B. Browser cookies** with `credentials: "include"`: fragile under SameSite and third-party cookie rules, and hard to tell signed in from signed out.
- **C. Our own API-key table:** duplicates better-auth and adds a second way to revoke access.

## Proposed design

### 1. Server auth (`apps/api/src/auth.ts`)

```ts
plugins: [expo(), bearer()],
trustedOrigins: ["moosa://", "exp://", `chrome-extension://${EXTENSION_ID}`],
```
- `bearer` comes from `better-auth/plugins`.
- `EXTENSION_ID` is a constant derived from the manifest `key` (section 3), written as a literal string in `auth.ts`. *(Builder's call where it lives; a literal is fine.)*
- `requireUser` in `routes/purchase-check.ts` and `userId()` in `routes/goals.ts` already call `auth.api.getSession({ headers })`, so they accept the bearer token with no route changes.
- Extend `apps/api/test/auth-origins.test.ts` with the extension origin.

### 2. Reflection contract: "Leave it" without a reason (`packages/shared/src/purchase-check.ts`)

**Today:** `reflectionSchema.reason` is `trim().min(1)`. The overlay allows "Leave it" with an empty reason, and `content.ts` then drops the reflection (`if (!reason) return;`), so the most important outcome is lost.

**Change:** the reason may be empty only when `decision === "left"`:
```ts
reason: z.string().trim().max(500),
// .superRefine: decision "continued" requires reason.length >= 1
```
- `storedReflectionSchema` reuses `reflectionSchema.shape.reason`, so it accepts `""`.
- The DB column `purchase_reflections.reason` is `text NOT NULL`; `""` is stored as is, with no migration.
- Update the existing test (`packages/shared/test/purchase-check.test.ts:71`, which expects `"   "` to fail): blank stays invalid for `continued` and becomes valid for `left`.
- Readers of `reason` to check for empty-string safety: `lib/pause/rules.ts` and `lib/pause/llm.ts` (past reflections in the next question), `lib/review` (insight LLM input), and `score/choices.ts` (it doesn't read `reason`). They must not render an empty quote. Skip empty reasons when building text.

### 3. Stable extension id (`apps/extension/static/manifest.json`)

- Add `"key": "<base64 public key>"` so the unpacked extension has the same id on every machine. Generate it once with `openssl`. The private key is not needed for unpacked loading and is **not** committed. The id is computed from the key (sha256, first 32 hex characters mapped to a–p).
- Add the `"alarms"` permission for the outbox flush.
- `host_permissions` stay as they are (deployed URL, localhost, 127.0.0.1).
- A Chrome Web Store release would get a different id, and that id has to be added to `trustedOrigins` then. That's out of scope; note it in the README.

### 4. Extension session (`settings.ts` or new `session.ts`, `api/client.ts`)

- **Storage:** `chrome.storage.local` key `session`: `{ token: string; email: string; name: string; apiBaseUrl: string }`, absent when signed out.
- **One session per server** *(my call)*. Saving a different server URL in the options page signs out, because the token belongs to the old server. Outbox items carry the `apiBaseUrl` they were made against. A flush only sends items for the signed-in session's URL, and a 401 clears only that URL's items. Items for another server wait until you sign in there again, or expire after 7 days. This prevents the team's localhost/deployed switching from wiping queued Pauses. At service-worker startup, call `chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })` if it exists. Page scripts can never read extension storage either way.
- **`getAuthHeaders()`:** `{ Authorization: "Bearer <token>" }` when signed in, `{}` otherwise.
- **New client functions** (same file, same `post` helper):
  - `signIn(email, password)` → `POST /api/auth/sign-in/email`
  - `signUp(name, email, password)` → `POST /api/auth/sign-up/email`
  - Both read `set-auth-token` from the response and save the session.
  - `signOut()` → `POST /api/auth/sign-out`, best effort, then delete the session locally anyway.
  - `getGoals()`, `draftGoals(text)`, `saveGoal(goal)` and `deleteGoal(id)` → `/api/goals` routes.
- **Any 401 from the API:** delete the session (signed out). The popup then shows sign-in. Expiry follows better-auth defaults (7 days, extended while in use).
- **`post()`:** add a `get` sibling for `GET /api/goals`, and allow callers to see the status code, needed by the outbox (409/404/400 are final, network errors and 5xx retry).

### 5. Signed-in vs signed-out vs demo mode

| State | Question | Network | Stored |
|---|---|---|---|
| Signed out, demo mode off | Built-in `FALLBACK_QUESTION` | none | nothing |
| Signed in, demo mode off | Server question (timeout → built-in) | `/api/purchase-check`, reflection | outbox on failure |
| Demo mode on (either) | Mock keyword rules | none | nothing |

- `DEFAULT_MOCK_MODE` becomes `false`, so new installs talk to the server once signed in. The toggle stays for offline team demos.
- **Signed-out check:** `createPurchaseCheck` throws immediately without a session, and the content script falls back. A reflection sent while signed out is dropped in the background worker, never queued.

### 6. Recording every outcome (`content.ts`, `background.ts`, `messages.ts`)

- **Content script:** always sends a `reflection` message after the overlay closes, also for "Leave it" with an empty reason, and also when the question was the fallback (no `checkId`):
```ts
{ type: "reflection", body: { checkId?: string; check?: PurchaseCheckRequest; reason: string; decision } }
```
  `check` (the original request body) is included when there's no `checkId`, so the server check can be created later.
- **Background worker:**
  - **Signed out:** drop.
  - **Has `checkId`:** POST the reflection. On network error, timeout or 5xx, add it to the outbox.
  - **No `checkId`:** add it to the outbox right away as `{ check, reflection }`. That avoids slowing the shop page.
- **Outbox:** `chrome.storage.local` key `outbox`, an array of `{ id, check?, checkId?, reason, decision, createdAt }`.
  - **Flush** on service-worker start, on `chrome.alarms` every 5 minutes, after a successful sign-in, and after any successful API call.
  - **For each item:** if there's no `checkId`, POST `/api/purchase-check` with `check` and store the returned id on the item (so a crash never creates two checks). Then POST the reflection.
  - **Status handling:** 201 or 409 removes the item; 400 or 404 drops it; 401 signs out and clears the whole outbox (signed-out rule); network error or 5xx keeps it.
  - **Limits:** items older than 7 days are dropped, and the queue is capped at 50 (oldest dropped). *(My call.)*
- **Replayed checks are re-evaluated by the server** *(my call)*. At flush time `POST /api/purchase-check` builds the question and `alignment` from the user's goals as they are then. The stored `question` is therefore not the built-in one the user saw. `alignment` is still a fair read of whether the purchase fits the goals, which is all the score uses. Storing the shown question would need an API contract change for a rare offline case, so it's left out and noted in the README.
- **Known limit:** the server stamps the reflection at receive time, so a Pause made at 23:50 offline and flushed after midnight counts on the next day. Accepted for the MVP and recorded in the README (no code comments in this repo).
- **Abandoned Pause** (tab closed mid-overlay): no message is sent. On the server that's a check without a reflection, already excluded from score and review (`getReflectionsForDay` inner-joins reflections).

### 7. Popup: account, register, finish setting up (`static/options.html`, `options.ts`, `options.css`)

**Signed out:** a sign-in form (email, password) and a "Create an account" toggle that adds a name field. Errors appear inline ("Wrong email or password", "Can't reach Moosa right now").

**Signed in:** shows "Signed in as …" and a sign-out link. Then:
- **No goals** (`GET /api/goals` returns `[]`): show the "Finish setting up your profile" card, with one textarea ("What are you working towards right now?") and a "Set goals" button.
  - `POST /api/goals/draft` returns either `{ goals }` or `{ followUp }`.
  - `followUp` is shown under the box, and the user edits and resubmits.
  - `goals`: save each with `POST /api/goals`, then list them, each with a remove (×) button (`DELETE /api/goals/:id`).
- **Has goals:** a "Your goals" list with remove buttons, and a line saying they can be edited in the app.
- The existing "Pause at checkout", demo mode, server URL and "What MoosPause reads" sections stay.
- The "What it saves" copy is updated: the reason and choice, including when you leave, are saved to your Moosa profile, and only while signed in.

The overlay never mentions the profile card.

### 8. Score: "left, then bought it anyway" (`apps/api/src/lib/score/choices.ts`)

**Rule:** in `consciousChoices`, a `left` reflection does **not** get `PAUSE_LEFT_POINTS` when, on the same local day and later than the reflection, either of these exists:
- a `continued` reflection with the same `category` and a total within `REFLECTION_AMOUNT_TOLERANCE`, or
- a purchase in `day.purchases` with the same `category` and an amount within `REFLECTION_AMOUNT_TOLERANCE` of the left total.

In that case it pushes a **0-point** event with the neutral reason `Came back for ${category} later`, and the purchase is scored like any other.

**Details:**
- A `left` with no total can't be matched and keeps its points.
- Matching uses the same category key and tolerance as the existing continued-reflection link in `days.ts:176-186`.
- **"Later" applies only to continued reflections.** For bank purchases, the rule is same local day, any time *(my call)*. CSV imports without a time are stored at 12:00 (`lib/import/normalise.ts:314`), and the real date-only flag (`transaction_flags.date_only`) never reaches `ScoreInput`. A time comparison would miss evening Leave-its and wrongly match morning ones. Same-day matching needs no new plumbing.
- **One-to-one matching:** each purchase or continued reflection cancels at most one `left`, the earliest unmatched one *(my call)*. Leaving the same item twice and buying it once keeps one +25.
- Add cases to the score tests in `apps/api/test/score/`:
  - left, then a matching purchase → no left points;
  - left, then a non-matching purchase → points kept;
  - left, then continued on the same category and amount → no left points;
  - left with null total → points kept.
- This is the score lane (Péter's area). Note it in the PR for his review.

### 9. Phone and other readers

- No push. Readers use `GET /api/reflections` (filters: `date`, `from`/`to`, `site`, `category`, `limit`), which already exists, and refetch when the screen is opened or focused.
- "The reflection appears in the mobile app" depends on the Today screen (#13). The PR says so.

### 10. Docs

- `apps/extension/README.md`, new "Signing in" section covering:
  - how to register or sign in;
  - where the token lives and that pages can't read it;
  - what is sent (site, page title, cart items and total, reason, decision) and only while signed in;
  - the offline outbox and its 7-day / 50-item limits;
  - the next-day timestamp limit;
  - the stable extension id and that a Web Store build needs its id trusted on the server.
- `docs/FEATURES_LATER.md` routing log: "Web view of the app (Expo web) to mirror more features in the extension" goes to a tier with no issue. Also add the line "Extension mirrors goals setup" → #21.

## Design validation

**Inspected:**
- **Server:** `apps/api/src/auth.ts`; `apps/api/src/app.ts`; `routes/purchase-check.ts` (`requireUser`, 401 before validation, 409 on a duplicate reflection, 404 on a foreign check); `routes/goals.ts` (getSession per route, draft returns `{goals}|{followUp}`); `lib/pause/store.ts` (`DayReflection`, inner join excludes abandoned checks); `lib/score/days.ts:165-187` (continued-reflection matching by category and amount); `lib/score/choices.ts` (left = +25 always); `lib/score/types.ts`; `lib/review/load.ts`.
- **DB and shared:** `packages/db/src/tables/purchase-check.ts`; `packages/shared/src/purchase-check.ts`, `goal.ts`.
- **Extension:** `api/client.ts`, `background.ts`, `content.ts`, `messages.ts`, `settings.ts`, `options.ts`, `options.html`, `manifest.json`, `overlay.ts`.
- **Deploy:** `apps/api/Dockerfile`, `compose.prod.yaml`, `.github/workflows/deploy.yml`.

**Ran:**
- `node -e "import('better-auth/plugins')…"` printed `bearer:function oneTimeToken:function deviceAuthorization:function`.
- `curl` to the deployed `/api/auth/sign-in/email`: with `expo-origin: exp://…` before #43 it returned 403 `INVALID_ORIGIN`, and with `moosa://` it returned 401. This shows the origin check applies even without cookies, so the extension origin must be trusted.
- `apps/api/test/auth-origins.test.ts` passes (2/2) on current `main` under both `NODE_ENV` values.
- zod 4 keeps `.shape` after `.superRefine` on an object. Probe: `.shape.reason` exists; `{reason:"",decision:"left"}` is valid and `{reason:"",decision:"continued"}` is invalid. So `storedReflectionSchema` can keep reusing `reflectionSchema.shape.reason`.
- A builder-check review by a separate reader raised three points, all settled above as my calls: date-only purchase matching, replayed checks, and session per server.

**Contradictions resolved:**
- The issue says "reflection (reason, decision)", but the contract dropped reason-less "Leave it". Resolved by section 2.
- The issue suggests the content script's `getAuthHeaders()` hook, but calls already run in the background worker. Kept.

**Not verified** (predictions about code that doesn't exist yet):
- The `set-auth-token` header is readable from extension fetches.
- better-auth accepts `chrome-extension://` patterns.
- `setAccessLevel` is available on `local`.
- The outbox survives service-worker restarts as designed.
- Score tests for the new rule.

## Interaction and verification handoff

| Surface / source symbol | Current expectation | Intended behavior / contract | Consumer updates | Check and expected result | Evidence / still unverified |
|---|---|---|---|---|---|
| `auth` in `apps/api/src/auth.ts` | `expo()`, origins `moosa://`, `exp://` | + `bearer()`, + `chrome-extension://<id>` | none (routes use `getSession`) | `auth-origins.test.ts`: extension origin trusted, `https://evil.example` not; `curl -H 'authorization: Bearer <t>' /api/goals` → 200 | bearer from plugin list checked; header behavior unverified |
| `reflectionSchema` in `packages/shared/src/purchase-check.ts` | reason ≥1 char | `""` allowed only for `left` | `storedReflectionSchema`, pause rules/LLM history text, review insight input | shared test: blank+`left` valid, blank+`continued` invalid; `POST …/reflection {reason:"",decision:"left"}` → 201 | consumers' empty-string handling to confirm |
| `getAuthHeaders()` in `apps/extension/src/api/client.ts` | `{}` | Bearer from `chrome.storage.local.session` | `post()` and new `get()` | Signed in: request carries header; signed out: `createPurchaseCheck` throws, no fetch | unverified |
| `signIn`/`signUp`/`signOut` (new, `client.ts`) | none | better-auth email endpoints, save/clear session from `set-auth-token` | popup (`options.ts`) | Register then sign in from popup against local API: session saved, `GET /api/goals` 200 | header exposure unverified |
| `handle()` `reflection` case in `background.ts` | POST or throw, nothing queued | signed-out drop; POST; outbox on network/5xx; no-checkId → outbox | `content.ts` sends `check` when no checkId | Offline (API stopped): Pause, then start API → check + reflection appear within one flush | unverified |
| outbox flush (new) | none | creates check if missing, saves id, posts reflection; 201/409 remove, 400/404 drop, 401 sign out + clear | alarms permission in manifest | Duplicate flush never makes two checks; 409 clears item | unverified |
| `pause()` in `content.ts` | skips reflection without checkId or reason | always sends reflection message; includes `check` when fallback | `messages.ts` `Message` type | Leave it with empty reason → reflection row with `decision=left`, `reason=""` | unverified |
| `DEFAULT_MOCK_MODE` in `settings.ts` | `true` | `false` | options page status text | Fresh install, signed out: built-in question, zero network requests (DevTools) | unverified |
| `manifest.json` | no `key`, perms `storage` | `key`, perms `storage, alarms` | server `trustedOrigins` id | `chrome://extensions` shows the same id on two machines/profiles | unverified |
| popup (`options.html`/`options.ts`) | settings only | sign-in/register, signed-in header, finish-setup card, goals list | Goals API | New account → set goals → next Pause on fixture shop shows a goal-aware question | unverified |
| `consciousChoices` in `score/choices.ts` | `left` always +25 | no +25 when a later same-day matching purchase or continued reflection exists; 0-point "Came back for … later" | daily review reasons | 4 new score test cases pass; existing score tests unchanged | unverified |
| Page scripts on shop sites | n/a | cannot read token | n/a | On a fixture page console: `chrome.storage` undefined in page world; no token in DOM | by platform design; to confirm |
| Deployed server | `moosa://`, `exp://` trusted | + extension origin, bearer | deploy on merge | Real shop Pause signed in → `GET /api/reflections?date=today` shows it | needs merge + deploy |
| `apps/extension/README.md`, `docs/FEATURES_LATER.md` | no sign-in section | sections in §10 | team | Read-through | n/a |

**Done means:** extension typecheck and lint pass, and the existing `pnpm --filter @moosa/extension test:e2e` still passes with demo mode on. Shared and API tests pass, including new cases. A manual run against the local API covers:
1. register, set goals, Pause with Continue;
2. Pause with Leave it and no reason;
3. Pause with the API stopped, then API started;
4. sign out, then Pause, with no network calls.

Then a run against the deployed server after merge.
