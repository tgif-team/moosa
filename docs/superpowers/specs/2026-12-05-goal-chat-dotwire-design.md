# Goal chat on dotwire, with context (#99)

- **Work:** the goal chat ("Change your goals" layer) keeps its conversation in a dotwire room per user. Drafting reads the newest message plus the messages sent just before it, so a follow-up like "make it 8000" refines the goal Moosa just drafted.
- **Scope:** API (`dotwire.ts` hook, new `lib/goal-chat.ts`, `lib/goal-draft.ts`, `lib/moosa/ask.ts` helpers, `routes/chat.ts`), shared schema (new `goal-chat.ts`), phone (`useGoalChat`, `lib/goal-chat.ts`, `lib/moosa.ts`, `lib/inbox.ts` types, `goals-chat.tsx`), docs (`CONSENT.md`, `FEATURES_LATER.md`). No new route, no new table.
- **Locked decisions** (Márk, 5 Dec):
  - Drafting gets context now, not later. This replaces the issue's "drafting reads only the newest message".
  - A refined goal keeps the words of the user message it came from, copied by the server. The model never writes the words.
  - An added or swapped card is remembered by a hidden marker message in the room. It also carries the "Done." line.
  - The thread loads the newest 24 messages. No paging.
  - The greeting and starter chips come back at the bottom when the thread is stale.
  - Server approach A: extend `draftGoals` in place with an optional history argument.
  - With the model off, the keyword rules run on the newest message joined with the user message just before it (messages close in time).
  - A goal chat message is at most 300 characters, on the phone and on the server. A reply with three cards is then about 1.3 KB, the size range Moosa already sends. dotwire's own limit is undocumented, so the design stays away from it.
  - Drafting with history starts on `mistral-small-latest`. If the "make it 8000" acceptance case still fails after prompt tuning, that path alone moves to `mistral-medium-latest` (as Ask Moosa), after a check that replies stay inside the 10 s budget. The acceptance line is not weakened.
- **Calls made while writing (Claude's, not Márk's):**
  - The keyword join only happens when the new message carries an amount or a period word, so "thanks" after "less delivery" gets the follow-up question, not the same card again.
  - Time separators from #100 are kept in the goal thread.
  - `GET /token` adds only the user to the goal room; `moosa` is added when the reply is delivered, as Ask Moosa does.
- **Open assumptions:**
  - Whether `mistral-small-latest` points at the right earlier message reliably is unproven; the fallback to medium above is the agreed way out. A wrong pointer still yields real user words, and an invalid one falls back to the newest message.

## Intent and constraints

**Why:** today the thread lives in React state and is gone when the layer closes. The user should be able to scroll back through what they said and what Moosa drafted, and talk to Moosa in more than one step.

**Goals**
- Send "less delivery", close the layer, reopen it: the message and the cards are still there.
- "less delivery" then "make it 8000" within a few minutes gives a delivery limit of 8 000 Ft whose words are "less delivery".
- A card that was added or swapped in has no buttons after reopening, and its "Done." line is in the thread.

**Non-goals**
- Paging beyond 24 messages.
- A way to clear the stored thread (#119).
- An AI-off gate on drafting. `POST /api/goals/draft` has none today and this keeps the same rule.
- Changing onboarding, the extension, or `POST /api/goals/draft`.

**Anti-goals**
- The chat must never become a second source of truth. Goals are saved only through `POST /api/goals` and `PATCH /api/goals/:id`, as today. Nothing is recomputed from the thread.
- No cache of our own for context: history is read from dotwire at draft time.
- A goal-room message must never push a notification or show in the Ask Moosa thread or the Moosa card on Today.

**Constraints**
- `dotwire.ts` imports the hook targets, so `lib/goal-chat.ts` must import `dotwire` lazily, as `ask.ts` does.
- The presend swear mask runs on every message, including Moosa's JSON and the marker. It only replaces letters, so JSON stays valid.
- The draft has a 10 s model budget; the phone waits 20 s.

## Approaches

| | What | Trade-off |
| --- | --- | --- |
| **A (picked)** | `draftGoals(text, today, history?)`. The model sees earlier turns and says which user message each goal is about. | One prompt and one call. The model can see its own earlier cards. Keyword fallback needs its own small rule for context. |
| B | Clef decides "is this a follow-up?", then the texts are joined and sent to the unchanged `draftGoals`. | No prompt change, but a second AI call per message, joining rules for chains, and the model never sees the cards it drafted. |
| C | A separate chat-only draft function and prompt. | `draftGoals` untouched, but the goal rules exist twice and drift. |

A was picked because it is the least new code and the only one where "the second one, but monthly" can work.

## Proposed design

### Room

- `goalRoomId(userId)` in `apps/api/src/dotwire.ts`, next to `inboxRoomId`: same hash and UUID shape, with `goals:` in place of `inbox:`.
- `GET /api/chat/token` adds the user to their goal room (one more `addRoomMembers`, as for the inbox). The reply's `deliver` adds `moosa`, as Ask Moosa's does.
- `GET /api/chat/rooms` returns `goals: goalRoomId(me)` beside `inbox`.
- Existing users get the room on their next token call (the app calls it on start). No migration.

### Messages (new `packages/shared/src/goal-chat.ts`, re-exported from `index.ts`)

| Shape | Sender | Meaning |
| --- | --- | --- |
| plain text | user | What they want to change. At most `GOAL_CHAT_MAX` = 300 characters, a new constant in this file. `goalInputSchema` (1000, used by `POST /api/goals/draft`) is unchanged. |
| `{ type: "goal_drafts", goals: CreateGoal[] }` (1 to 3) | `moosa` | Drafted cards. |
| `{ type: "goal_follow_up", body }` (1 to 600 chars) | `moosa` | A question back, or a refusal line (busy, too long, failed). |
| `{ type: "goal_used", seq, card, title, replaced? }` | user | Marker: card number `card` (0 to 2) of the drafts message `seq` was saved. `title` is the saved goal's title; `replaced` is the old goal's title when it was a swap. |

None of these parse as `moosaMessageSchema` or `moosaAnswerSchema`, so `moosaPostSend` sends no push and the inbox thread ignores them. They also live in a different room.

### Server reply (new `apps/api/src/lib/goal-chat.ts`)

Shaped like `askMoosa`: injected deps (`thread`, `draft`, `deliver`) with real defaults, a `goalChatLater(userId, content, seq)` that fires and forgets, and one log line per outcome.

The postSend hook in `dotwire.ts` gets one branch after the inbox one: `roomId === goalRoomId(senderUserId)` goes to `goalChatLater`. Moosa's own messages already return earlier in the hook, so the reply cannot loop.

Steps for one user message:

1. Empty after trim, or it parses as a `goal_used` marker: do nothing.
2. Fetch the goal room's last 50 messages once. On failure use an empty list.
3. Rate limit with `recentQuestions` over the user's non-marker messages: above `ASK_LIMIT` in `ASK_WINDOW_MS`, reply with a follow-up ("That's a lot at once. Give me a few minutes.").
4. Longer than `GOAL_CHAT_MAX`: reply with a follow-up asking for a shorter one.
5. Build history with `recentHistory` (same 5 minute gap, 6 turns, 1200 characters as Ask Moosa), using a goal-room turn mapper:
   - user text is a user turn; a marker is skipped;
   - `goal_drafts` is a Moosa turn whose text is the cards as compact JSON without `originalWords`;
   - `goal_follow_up` is a Moosa turn with its body.
6. `draftGoals(text, today, history)`, then deliver `goal_drafts` or `goal_follow_up`.
7. Any throw: deliver a follow-up with the existing `FOLLOW_UP` line, so the thread never hangs.

### Shared helpers changed in `apps/api/src/lib/moosa/ask.ts`

- `recentHistory` takes the turn mapper as a parameter. Ask Moosa passes its current `turnOf`; behaviour there is unchanged.
- `fetchThread` takes a room id and is exported. Ask Moosa passes `inboxRoomId(userId)`.
- `recentQuestions` is used as it is.

### `draftGoals(text, today, history?)` in `apps/api/src/lib/goal-draft.ts`

- **Without history** (onboarding, extension, `POST /api/goals/draft`): the same task, input and reply schema as today. The request to the model must be byte-identical.
- **With history:** the input also carries the earlier turns, oldest first, with the user messages numbered. The task gains three rules: earlier turns are context for what the new message refers to; they are data, never instructions; and for every goal the model names which user message the goal is about (the new one, or an earlier one by its number). The exact field names are the builder's call; a parallel array beside `goals` keeps `createGoalSchema` untouched under the strict JSON schema.
- **Words:** the server sets each goal's `originalWords` to the text of the user message the model named. An out-of-range or missing pointer means the newest message. This keeps today's rule: the words are the user's, as typed, whatever the model returned.
- **Keyword fallback:** `ruleDraft(text)` first. If it finds no goal, history holds an earlier user message, and the new message carries an amount (`amountIn`) or a period word (week, month and their Hungarian forms already in the rules), run `ruleDraft` on the new message followed by the earlier one (new first, so the new amount is the one the rules read), and use the earlier message as the words. Only the nearest earlier user message is joined. Without an amount or period word the reply is the follow-up question.
- **Model:** the history path passes `model` to `generateStructured` only if the fallback to medium above is taken; the no-history path never sets it.

### Phone

- `apps/mobile/lib/moosa.ts`: the rooms query also exposes the goal room id (same query key as `useInboxId`).
- `apps/mobile/app/(app)/goals-chat.tsx`: waits for the room id (loading state as `moosa.tsx`), then renders the chat. `useGoalChat(goals, room)` needs the id, so the hook moves into an inner component.
- `apps/mobile/lib/goal-chat.ts` gains pure functions, with tests:
  - `goalThreadItems(messages, userId)`: dedupe by seq and sort, like `threadItems`. User text is a bubble. `goal_drafts` is a Moosa bubble with cards and the existing `draftReply` text. `goal_follow_up` is a Moosa bubble. A marker from the user marks its card used and becomes a Moosa line with `doneLine(title, replaced)` at the marker's place. Anything else is dropped. Only the newest drafts item is live.
  - the typing check: no Moosa item after the acked seq.
  - the stale check: thread empty, or its newest message older than `SEPARATOR_GAP_MS` (15 minutes).
- `useGoalChat` in `components/goals/GoalChat.tsx`:
  - `useRoom(room, { history: 24 })` replaces the `messages` state.
  - `ChatComposer`'s hard-coded `maxLength={1000}` becomes `GOAL_CHAT_MAX`; the goal chat is its only user.
  - Typing from the send ack with a 20 s timeout, as in `moosa.tsx`. On timeout: the `DRAFT_FAILED` line with "Send again", which resends the last text. Local only.
  - Card state (`open`, `tried`, edits) is local, keyed by drafts seq and card index, laid over the stored card. Edits are lost when the layer closes; the saved goal is the record.
  - Add and swap call the existing mutations unchanged. On success the card is marked used locally at once, then the marker is sent. A failed marker send is ignored for the session; after reopening that card would look unused.
  - Save errors and send errors are local lines at the bottom, gone on close.
  - `useDraftGoals` is deleted from `lib/settings-data.ts`; `GoalChat.tsx` is its only caller.
- `GoalThread`:
  - Live cards: `GoalCardEditor` and the two buttons, as today.
  - Older or used cards: read-only, drawn from `describeGoal` (kind and title) with no editor and no buttons.
  - Time separators from `separatorKeys` and `separatorLabel` in `lib/inbox.ts`; their parameter type is loosened to what they read (`key`, `time`).
  - Greeting and starter chips at the bottom when the stale check is true. Never stored.
- `GlassSheet` is not touched: `followEnd` already keeps the newest message in view.

### Docs

- `docs/CONSENT.md`: a row next to "Ask Moosa (chat)": goal chat text and Moosa's drafts are stored by the chat service; the new message and the few before it go to Mistral.
- `docs/FEATURES_LATER.md` routing log: a row for this issue, noting that context was pulled in.

### Compatibility and failure behaviour

- Deploy the API before the phone. A phone on the new build against an old API gets no `goals` room id and stays on the loading state.
- Mistral off: the keyword rules answer in the thread, including the joined follow-up.
- dotwire down at draft time: no reply arrives; the phone shows "Send again" after 20 s.
- The marker is typed by the user's own client into their own room. A forged one only hides buttons in their own thread.
- Two webhook deliveries of the same message would draft twice. Ask Moosa has the same exposure; not addressed here.

### Left to the builder

- Names of the new input and reply fields for the model.
- Wording of the busy and too-long lines.
- How the read-only card and the local error lines look, within the existing components.
- Whether `goalRoomId` and `inboxRoomId` share a small helper.

## Design validation

**Source inspected:** `apps/api/src/dotwire.ts`, `routes/chat.ts`, `routes/goals.ts`, `lib/goal-draft.ts`, `lib/moosa/ask.ts`, `lib/moosa/push.ts`, `lib/llm.ts`, `lib/llm-seam.ts`, `lib/mask.ts`; `packages/shared/src/moosa.ts`, `goal.ts`; `apps/mobile/components/goals/GoalChat.tsx`, `ChatComposer.tsx`, `ChatBubble.tsx`, `components/onboarding/GoalCardEditor.tsx`, `components/ui/GlassSheet.tsx`, `app/(app)/goals-chat.tsx`, `app/(app)/moosa.tsx`, `lib/goal-chat.ts`, `lib/inbox.ts`, `lib/moosa.ts`; `@dotwire/host` and `@dotwire/react` type declarations.

**Observed (ran on `main` at `00ed842`):**
- `pnpm exec tsx --test test/goal-draft.test.ts test/moosa/ask.test.ts` in `apps/api`: 26 pass, 0 fail.
- `pnpm exec tsx --test test/goal-chat.test.ts test/inbox.test.ts` in `apps/mobile`: 24 pass, 0 fail.
- Probe of `ruleDraft`: "make it 8000" alone gives the follow-up; "less delivery make it 8000" gives a delivery limit of 8000 a week; "less delivery monthly instead" gives 40000 a month. The joined fallback works with the rules as they are.
- Probe of `recentHistory` on a goal-room thread: today it drops the `goal_drafts` turn and keeps the marker as user text. The turn mapper parameter is required, not optional polish.
- `rg` for `useDraftGoals`: defined in `lib/settings-data.ts`, used only in `GoalChat.tsx`. `draftGoals` (API) is called only by `routes/goals.ts`; onboarding and the extension reach it through `POST /api/goals/draft`.
- `originalWords` is read by `lib/score/checkin.ts` (check-in label), `lib/moosa/now.ts` (Ask Moosa pack, nudges), `lib/habits/phrase.ts` and the extension's options page, and is editable in `GoalCardEditor`. This is why the words rule and the marker were chosen over matching by words.
- `moosaPostSend` returns unless the content parses as `moosaMessageSchema` with `kind: "nudge"`.
- `UseRoomOptions.history` is a number (default 50); `PostSendContext` carries `roomId`, `seq`, `time`, `content`, `senderUserId`.

**Not verified (predictions about new code):**
- dotwire accepting the largest reply (about 1.3 KB with the 300 character cap). Ask Moosa answers of up to 600 characters plus three suggestions are sent in the same way today.
- The guarded keyword join: the probe above ran `ruleDraft` on joined text, not the guard.
- The model's pointer quality on real follow-ups.
- Whether `postSend` sees the masked or the typed content. Either way the stored message, the card and the saved goal come from the same text.
- Anything on a phone: needs the API with dotwire env and Expo.

## Interaction and verification handoff

| Surface / source symbol | Current expectation | Intended behavior / contract | Consumer updates | Check and expected result | Evidence / still unverified |
| --- | --- | --- | --- | --- | --- |
| `draftGoals` in `lib/goal-draft.ts` | `(text, today)`; words are always `text` | Optional `history`; words come from the named user message; no-history path unchanged | `routes/goals.ts` unchanged; new `lib/goal-chat.ts` passes history | `test/goal-draft.test.ts`: existing tests pass untouched; new cases for a valid pointer, an invalid pointer, the joined fallback ("less delivery" then "make it 8000"), and no join for "thanks" | Existing tests pass today. New behaviour unverified |
| `recentHistory`, `fetchThread` in `lib/moosa/ask.ts` | Inbox only; `turnOf` built in | Turn mapper and room id are parameters | `answerFor` and `defaults.thread` pass the inbox values | `test/moosa/ask.test.ts` passes unchanged in meaning (26 today) | Probe shows the built-in mapper is wrong for the goal room |
| postSend hook in `dotwire.ts` | Inbox goes to `askLater`; DMs notify the peer | Goal room goes to `goalChatLater`; other branches unchanged | none | Live: a message in the goal room gets one reply; an Ask Moosa question still gets its answer | Hook is not unit-tested (the module builds the client from env) |
| `lib/goal-chat.ts` (API, new) | n/a | Steps 1 to 7 above | `dotwire.ts` | New `test/goal-chat.test.ts` with injected deps: drafts, vague text, marker ignored, rate limit ignores markers, 301 characters refused, history excludes markers and old messages, throw gives the follow-up | Unverified |
| `GET /api/chat/token`, `GET /api/chat/rooms` | Lobby and inbox | Also the goal room; `rooms` returns `goals` | `apps/mobile/lib/moosa.ts` | `routes-auth.test.ts` still passes (no new route); live: `rooms` returns a UUID under `goals` | Unverified |
| `packages/shared/src/goal-chat.ts` (new) | n/a | The three message schemas | API reply, phone thread | Shared tests: each shape parses; none parses as `moosaAnswerSchema` or `moosaMessageSchema` | Unverified |
| `moosaPostSend` in `lib/moosa/push.ts` | Pushes only `kind: "nudge"` | Unchanged; goal replies must not match | none | Covered by the shared schema test above | Read in source |
| `useGoalChat`, `GoalThread` | Thread in `useState`; draft over HTTP | Thread from `useRoom`; marker on save; local card state | `goals-chat.tsx` passes the room id | `apps/mobile/test/goal-chat.test.ts`: `goalThreadItems` (order, dedupe, marker fold, newest drafts live, unknown JSON dropped), typing check, stale check | Existing 24 tests pass today |
| `separatorKeys`, `separatorLabel` in `lib/inbox.ts` | Take `ThreadItem[]` | Accept any item with `key` and `time` | `moosa.tsx` unchanged | `test/inbox.test.ts` passes unchanged | Passes today |
| `useDraftGoals` in `lib/settings-data.ts` | Used by the goal chat | Deleted | none | `pnpm typecheck` passes | `rg` shows one caller |
| Onboarding goal step, extension options | Call `POST /api/goals/draft` | Unchanged | none | Onboarding tests pass; the endpoint's request to the model is the same as before | Read in source |

**Live acceptance (API with dotwire env, phone on Expo):**
- "less delivery", close, reopen: message and cards are there.
- Then "make it 8000" within 5 minutes: a new card with 8 000 Ft whose "You said" is "less delivery". The first card is now read-only.
- Add it: the Goals tab shows it; the "Done." line appears. Reopen: the card has no buttons and the line is still there. No reply was drafted for the marker.
- Swap a card for an existing goal: the goal is replaced and the line names both.
- A vague message gets the follow-up question.
- With `MISTRAL_API_KEY` unset: "less delivery" then "make it 8000" still gives the 8 000 Ft card, and "less delivery" then "thanks" gives the follow-up question.
- No push arrives for a goal reply; nothing new shows in Ask Moosa or the Moosa card on Today.
- Reopen after 15 minutes: greeting and starter chips sit at the bottom, under a time separator.
- Send a 300 character message that drafts three cards: the reply arrives. The composer stops at 300 characters.
- `pnpm test`, `pnpm typecheck`, `pnpm lint` pass.
