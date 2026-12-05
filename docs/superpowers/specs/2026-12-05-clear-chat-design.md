# Clear the stored chat: Ask Moosa and the goal chat (#119)

- **Work:** a "Clear" action with a confirm on the Ask Moosa screen removes every message of the user's inbox room from dotwire and blanks the text of the database copies. The same action comes to the goal chat once #99 is merged.
- **Scope:** API (new `lib/chat-clear.ts`, one route in `routes/chat.ts`, a test), phone (`app/(app)/moosa.tsx`, `lib/moosa.ts`), docs (`CONSENT.md`, `FEATURES_LATER.md` routing log). No new table, no schema change, no new dependency. Part 2 (after #99): one more route and one button.
- **Locked decisions** (Márk, 5 Dec):
  - Both chats get "Clear" with a confirm. The goal-chat one ships after #99 merges.
  - dotwire has no clear-room call. Clearing pages `getMessages` and calls `redactMessage` on each message. Moosa's own messages go too.
  - `eraseUser` is not used; it belongs to #120.
  - `moosa_messages` rows stay; `body` is blanked, so nudge dedupe and outcome keep working.
  - A refused redact (hold, minimum keep, write-once) does not stop the run. The result is "cleared N, M could not be removed". `emergencyDeleteMessage` is never the fallback.
  - Chat only. `clearRoom` is reusable for #120.
- **Calls made while writing (Claude's, not Márk's):**
  - Redacts run one after another, page by page, with a wait and retry on a rate limit. Not in parallel (the probe below hit the rate limit at about 110 parallel calls).
  - No change to the phone's chat list: `useRoom` already drops a redacted message.
  - Clearing the inbox removes everything in that room, which is more than the Ask Moosa thread: Moosa's nudges, Pause and purchase lines, the pointers to new direct messages and the hidden refresh markers. So **the Moosa card on Today goes empty** until Moosa next speaks. The confirm text says so.
  - Every `moosa_messages` row of the user created before the clear started gets `body = ''`, whether or not its dotwire message could be removed. `decision` and `evidence` are left as they are.
  - A message that arrives after the clear has started stays, including Moosa's answer to a question asked just before. No lock.
  - `nudgeOnOpen` is not touched.
  - Two literal routes (`DELETE /chat/inbox` now, `DELETE /chat/goals` in part 2), not one route with a room parameter.
- **Open assumptions:**
  - The compliance check ran against the local dotwire only (same image and version as production, and `compose.prod.yaml` sets no compliance option). Production was not asked. If production has a minimum keep or a hold, clear reports "M could not be removed" for those messages; nothing else breaks. Resolve by calling `getComplianceSettings()` once on the server before the demo.
  - That the phone's list empties live relies on dotwire sending the "retracted" event (`removedFromStream: true` in the probe) and on the reducer in `@dotwire/react`, which was read, not run. Checked on a phone during implementation; the fallback is the screen showing the old messages until it is reopened.
  - `evidence` (a counts sentence such as "3 of 4 Tuesdays") and `decision` stay in the row. If Márk counts them as chat text, blank `evidence` too; `decision` must stay, `openNudge` reads it.

## Intent and constraints

**Why:** `docs/CONSENT.md` says chat data "needs its own check" and nothing in the app can remove it. #119 is that check; #120 (delete my data) will call the same function.

**Goals**
- Tap Clear on Ask Moosa, confirm: the thread is empty, the starter questions are back, and dotwire no longer returns those messages.
- A refused message does not fail the action; the user sees how many stayed.
- After a clear Moosa does not repeat a nudge or a purchase line it already sent.

**Non-goals**
- Deleting the account, the dotwire user, memberships or direct messages (#120).
- Clearing single messages.
- A lock against sending while a clear runs.
- Removing the `moosa_messages` rows.

**Anti-goals**
- Never bypass a hold: no `emergencyDeleteMessage`.
- A clear must never make Moosa answer or push: no message is sent by it.

**Constraints**
- `dotwire.ts` imports `ask.ts`; a module imported by the hook must not import `dotwire` at the top. `chat-clear.ts` avoids the question by taking the client as an argument.
- dotwire returns at most 100 messages per page (asked for 500, got 100).
- dotwire rate-limits redacts: `429`, `kind: "RateLimited"`, `retryAfterMs: 1000`.
- `moosa_messages.body` is `not null`, so blank means the empty string.

## Approaches

| | What | Trade-off |
| --- | --- | --- |
| **A (picked)** | Page `getMessages` newest first, redact each message in sequence, retry on a rate limit, count refusals. | One loop. A long thread takes a few seconds inside the request. |
| B | Same paging, redacts in parallel batches. | Faster, but the probe got 17 of 129 refused by the rate limit, so it needs the retry anyway plus batching. |
| C | `eraseUser` in `delete` mode. | Ruled out by the locked decisions: it leaves Moosa's messages, revokes the user's role and memberships, and cannot erase the caller. |

A is the least code and the only one that needs no tuning. An inbox in the demo holds tens of messages.

## Proposed design

### `apps/api/src/lib/chat-clear.ts` (new)

```ts
type Client = Pick<DotwireHostClient, "getMessages" | "redactMessage">;
clearRoom(client: Client, roomId: string, asUserId: string): Promise<{ cleared: number; failed: number }>
```

- Loop: `getMessages(roomId, { asUserId, limit: 100, beforeSeq })`. `beforeSeq` is undefined on the first page, then the lowest seq of the page just handled. Stop when the page is empty or `hasMore` is false. `beforeSeq` only goes down, so the loop ends even when redacts are refused.
- For each message of the page, `redactMessage(roomId, seq)`:
  - success: `cleared += 1`. Redacting twice is not an error (probe), so a repeated tap is safe.
  - `DotwireApiError` with `kind === "RateLimited"`: wait `retryAfterMs ?? 1000`, try again, at most 3 tries, then count it as failed.
  - any other error (`Conflict` with `legal_hold`, `minimum_keep`, `changes_not_allowed`, or anything else): `failed += 1`, log the code only, carry on.
- A `getMessages` failure throws; nothing useful can be reported.
- No message content is logged.

### `DELETE /api/chat/inbox` in `apps/api/src/routes/chat.ts`

1. Session check as the other handlers; `401` without one.
2. `const startedAt = new Date()`.
3. `clearRoom(dotwire, inboxRoomId(me), me)`. If it throws: `502 { error: "Chat service unavailable" }`, and the database is not touched.
4. `update moosa_messages set body = '' where user_id = me and created_at <= startedAt`.
5. `200 { cleared, failed }`.

Part 2, after #99: `DELETE /api/chat/goals` is steps 1, 3 and 5 with `goalRoomId(me)`. The goal room has no database copy.

For #120: call `clearRoom` for each of the user's rooms before the account goes. Nothing else is exported for it.

### Phone

- `apps/mobile/lib/moosa.ts`: `useClearInbox()`, a mutation on `api.api.chat.inbox.$delete()`. No query to invalidate: the list comes from the room.
- `apps/mobile/app/(app)/moosa.tsx`: a "Clear" text button in the hero, across from the back button. It opens `Alert.alert`, as `BankSheet.confirmDisconnect` does:
  - title "Clear this conversation?"
  - message "Your questions and everything Moosa wrote here are removed for good. Moosa's card on Today is emptied too."
  - "Cancel", and "Clear" with `style: "destructive"`.
- While it runs the button is disabled. Afterwards:
  - `failed === 0`: nothing more; the empty thread with the starter questions is the feedback.
  - `failed > 0`: a caption "Cleared N. M could not be removed."
  - request failed: a caption "Couldn't clear. Try again."
- The list needs no code: `useRoom` filters out each redacted seq as its event arrives. The same hook feeds `useMoosaInbox`, so the Today card empties the same way.
- Part 2: the same button and the same texts (without the Today sentence) in the goal chat layer, on `api.api.chat.goals.$delete()`.

### Settled questions from the brief

- **Compliance:** local dotwire answers `minimumKeepDays: 0`, `activeHolds: 0`, `allowChanges: true`. Redaction is not blocked; the approach stands.
- **postSend:** it runs only after a send (`sendAsUser`, the client's own send, and the message webhook). `redactMessage` is a plain admin `DELETE`. A clear cannot trigger `askLater`.
- **`ask.ts` on a cleared thread:** `fetchThread` returns `[]`, `recentHistory` returns `[]`, `recentQuestions` is 0. The next question is answered without context. Side effect: a clear resets the 8 questions per 10 minutes limit. Accepted; it costs a confirm each time.
- **Sending during a clear:** each page is read once. A message with a higher seq than the first page's newest is never visited and stays. An answer still being drafted lands in the empty thread on its own. Accepted for the demo.
- **`nudgeOnOpen`:** it has its own 30 minute cooldown in memory, and `speak` dedupes on `moosa_messages` rows (`created_at`, `kind`, `trigger`), which the clear keeps. A clear changes nothing about whether a nudge is due. It can happen that a due nudge lands minutes after a clear; that is a new message, not a repeat.
- **Database readers:** nothing reads `body` back from `moosa_messages` (`speak.ts` reads `id`, `decision`, `goalId`; `now.ts` reads `createdAt`; `push.ts` reads `userId`; the purchase dedupe reads `trigger`). Blanking is safe. Today's card reads the room, not the table.

### Compatibility and failure behaviour

- Deploy the API before the phone. A new phone on an old API gets `404` and shows "Couldn't clear. Try again."
- dotwire down: `502`, nothing blanked, nothing lost.
- dotwire fails midway through the pages: `502`, some messages are gone, database untouched. Tapping again finishes the job.
- Phone loses the connection mid-request: the server finishes anyway; the list is right on reopen.

### Docs

- `docs/CONSENT.md`: the "Ask Moosa (chat)" row gains "Clear, on the Ask Moosa screen, removes the stored messages from the chat service, Moosa's lines included, and blanks the text of Moosa's lines in our database. A message under a legal hold stays and the app says how many." The "Retention" row gains the same pointer. The goal-chat row gets its sentence in part 2 (the row itself arrives with #99).
- `docs/FEATURES_LATER.md` routing log: a row for #119.

### Left to the builder

- Where exactly the caption sits and how the hero button is styled, within the existing components.
- Whether the retry wait uses a small injected `sleep` for the test.

## Design validation

**Read:** `apps/api/src/dotwire.ts`, `routes/chat.ts`, `lib/moosa/ask.ts`, `lib/moosa/open.ts`, `lib/moosa/speak.ts` (the `moosa_messages` queries), `packages/db/src/tables/moosa.ts`, `apps/mobile/app/(app)/moosa.tsx`, `lib/moosa.ts`, `lib/inbox.ts`, `components/connections/BankSheet.tsx`, `@dotwire/host@0.7.1` (`dist/index.d.ts`, `dist/index.js`, README), the reducer in `@dotwire/react@0.7.1`, `compose.yaml`, `compose.prod.yaml`, #99's spec in the `moosa-100` worktree, issues #119, #99, #120.

**Ran** against the local dotwire 0.7.1 (`tsx --env-file=../../.env`, a throwaway room and user `clear-probe`):

| Check | Result |
| --- | --- |
| `getComplianceSettings()` | `allowChanges: true, minimumKeepDays: 0, erasureMode: "anonymize", activeHolds: 0, retentionPaused: false` |
| 130 messages, `getMessages` with `limit: 500` | 100 returned, `hasMore: true` |
| next page with `beforeSeq` | 30 returned, `hasMore: false` |
| `redactMessage` once | `removedFromStream: true`, `removedFromHistory: false`; the message is gone from `getMessages` afterwards |
| `redactMessage` again on the same seq | success, `removedFromStream: false` |
| 129 redacts in parallel | 1.1 s, 17 rejected with `429 RateLimited`, `retryAfterMs: 1000`; exactly those 17 were still in `getMessages` |
| send after redacts | accepted, next seq |

The 17 probe messages are still in that throwaway local room.

**Not verified:** production's compliance settings; the live "retracted" event reaching the phone; how a refused redact looks on the wire (no hold was placed; the README names `Conflict` and its codes); sequential redact speed. Everything about `clearRoom` and the route is a prediction until built.

## Interaction and verification handoff

| Surface / source symbol | Current expectation | Intended behavior / contract | Consumer updates | Check and expected result | Evidence / still unverified |
| --- | --- | --- | --- | --- | --- |
| `clearRoom(client, roomId, asUserId)` in `lib/chat-clear.ts` (new) | none | pages 100 at a time with `beforeSeq`, redacts each seq once, returns `{ cleared, failed }` | route below; #120 later | test with a fake client: 230 messages over 3 pages gives `cleared: 230` and every seq redacted once | paging and page size observed |
| same, refusal | none | a `Conflict` on some seqs is counted and the rest still run | none | fake rejects 2 seqs with `kind: "Conflict"`: `{ cleared: n - 2, failed: 2 }` | error shape from the README, not observed |
| same, rate limit | none | waits `retryAfterMs`, retries up to 3 tries, then counts as failed | none | fake rejects a seq once with `RateLimited`: it ends in `cleared`; rejects it always: it ends in `failed` | `429` shape observed |
| same, read failure | none | `getMessages` throwing rejects the call | route returns `502` | fake `getMessages` throws: `clearRoom` rejects | predicted |
| `DELETE /api/chat/inbox` in `routes/chat.ts` | no such route | `401` without a session; `200 { cleared, failed }`; `502` if the read fails | `useClearInbox` | `routes-auth.test.ts` style check for `401`; real call against local dotwire after asking two questions: `200`, then `getMessages` on the inbox is empty | predicted |
| `moosa_messages.body` (`packages/db/src/tables/moosa.ts`) | written by `speak.ts`, read by nobody | `''` for the user's rows created before the clear; other columns and other users untouched | none | after the real call: the user's rows have `body = ''`, `dotwire_seq`, `decision`, `outcome` unchanged, row count unchanged; a second user's rows unchanged | readers checked by search and reading |
| postSend hook in `dotwire.ts` | runs after every send | not run by a clear | none | during the real call the API log has no `[moosa] ask` line and no push is sent | SDK source read |
| `answerFor` in `lib/moosa/ask.ts` | reads up to 50 inbox messages | works on an empty thread | none | ask a question right after a clear: an answer arrives; `ask.test.ts` already covers `thread: async () => []` | existing test at `ask.test.ts:220` |
| `speak` dedupe and `openNudge` in `lib/moosa/speak.ts`, `now.ts` | read `created_at`, `kind`, `trigger`, `decision`, `outcome` | unchanged | none | existing `speak.test.ts`, `now.test.ts`, `open.test.ts` pass untouched | source read |
| `Thread` in `app/(app)/moosa.tsx` via `useRoom` | shows the room's messages; starter questions when empty | empties as redactions arrive; starter questions return | none in the list | on a phone or simulator: Clear, confirm, the thread empties without leaving the screen | reducer read, not run |
| `useMoosaInbox` in `lib/moosa.ts` (Today card) | newest Moosa line of the inbox | `null` after a clear, until Moosa speaks again | none | Today shows no Moosa card after a clear and no crash | reducer read, not run |
| Clear button and `Alert.alert` in `moosa.tsx` | none | confirm first; disabled while running; caption on `failed > 0` or on error | none | Cancel does nothing; with the API stopped the error caption shows | predicted |
| Part 2: `DELETE /api/chat/goals`, goal chat button | blocked on #99 | as the inbox route without the database step | `goalThreadItems` must cope with an empty room (it does by #99's spec: greeting and chips when the thread is empty) | after #99: clear the goal room, the greeting and chips are back, goals in the `goals` table unchanged | #99 spec read; code not merged |

Whole-change checks: `pnpm --filter api test`, type-check and lint for `api` and `mobile`.
