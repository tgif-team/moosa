# Agentic chat: Moosa acts from the conversation (#146)

Sat 5 Dec 2026. Branch `feat/146-agentic-chat`, from `main` at 4c947af (PR #148 is in). Issue #146, full scope. Decisions by Márk in the design session of 5 Dec; items marked **my call** were made by the designer and are open to correction.

- **Work:** in Ask Moosa the user can tell Moosa what to do, not only ask. Moosa answers with a card that says exactly what will change; one tap does it; the result comes back in the same thread and Today updates. Moosa can also look up older purchases, a past day's reasons and saved Pause reasons by itself.
- **Scope:** `apps/api/src/lib/moosa/` (ask, two new files), `apps/api/src/dotwire.ts`, the purchase context window, one shared write path for goals, `packages/shared/src/moosa.ts`, the Ask Moosa screen on the phone, three docs. The goal chat, Today and the database schema are not touched.
- **Locked decisions:**
  - **Structured output, not function calling** (Márk). The one Mistral call that answers today also returns a lookup request or an action. It fits `generateStructured`, the number guard and offline tests, and the live client has never read tool calls.
  - **The tap is a dotwire message** (Márk: prefer dotwire). The card is a Moosa-authored room message; the tap sends only its `seq`; the server reads its own card back and executes. One transport, and the room is the action log.
  - **Chat can add context 7 days back** (Márk). Today's card and the purchase screen keep 2 days. A settled day's score can move after a chat answer; Péter agreed in person on 5 Dec.
  - **Code writes every card and every result line.** The model only picks which purchase, goal or pattern and which answer. It never writes what the user confirms and never sets points.
  - **No new table.** The effect is stored where it already lives (`purchase_context` with `source: "chat"`, `goals`, `patterns.verdict`).
- **Open assumptions:**
  - The new answer schema and a first version of the prompt ran against Mistral on 5 Dec with invented purchases: accepted every time, 11 of 13 questions handled as intended (see Design validation). The two misses are prompt wording, left to the build.
  - What dotwire does with a repeated `idempotencyKey` is not written in the SDK. The design works either way (see "The tap").

## Intent and constraints

**Why.** The product plan of 4 Dec says the whole chat should be agentic. Today Ask Moosa is one question and one answer over a fixed pack of facts, read-only; a goal request is a button to another chat.

**Done when** (the issue's acceptance):

1. Telling Moosa what was behind a purchase saves it after one tap and the score reflects it.
2. Asking about a purchase from last week gets an answer from the data, or a plain "I don't see that".
3. With "Let the AI read your purchase details" off, no action or lookup sends purchase details to the AI services.
4. Tests for each action, including a refused one.

**Constraints.**

- Nothing changes without the user's tap.
- The topic rules, the number guard, the rate limit (8 questions in 10 minutes) and the 300-character limit stay.
- Every action is stored with what was asked.
- Rules decide, AI words and picks: `docs/MVP.md`, "rules for scoring, AI for language".

**Not in this work.** Merging the goal chat into this thread (it stays as it is, in its own room: the issue allows it as a shortcut). Any change to Today's screens. Push notifications for cards. Undo.

**Would make it a failure.** An action that runs without a tap. A card for a purchase the user does not have. The model choosing points or writing the confirmation text. Purchase details reaching an AI service with the switch off.

**Time.** The feature freeze is Sun 6 Dec 12:00 (Márk, 5 Dec). The timeline in `docs/MVP.md` still says 08:00.

## Approaches

| Question | Options | Picked |
| --- | --- | --- |
| How Moosa chooses lookups and actions | **A. Structured output**: the answer schema gains `lookup` and `action`; code runs a lookup and asks once more. **B. Mistral function calling**: a native tools loop | **A** (Márk). B needs new client code never run here, is harder to guard, and could not be tried while the API was down |
| How a tap runs an action | **A. dotwire message**: the tap sends `{type:"confirm", seq}`; `postSend` executes and replies. **B. REST plus a marker message** (today's goal-chat pattern). **C. Validate in the presend webhook** | **A** (Márk's dotwire preference; the designer's pick among dotwire variants). B is two transports and the log can miss a tap. C puts a history read into the send path of every message in every room, for a check `postSend` repeats anyway |
| Context on older purchases | **A. Keep 2 days. B. Chat 7 days. C. 28 days. D. 7 days everywhere** | **B** (Márk). 7 days is the week strip on Today and the week Ask Moosa already sees |

## Proposed design

### What the user sees

```
you     yesterday's Wolt was planned
moosa   Save this?
        ┌──────────────────────────────┐
        │ Wolt · 4 890 Ft · yesterday  │
        │ Planned                      │
        │          [ Save it ]         │
        └──────────────────────────────┘
        (tap)
moosa   Saved for Wolt, yesterday: Planned it. Yesterday's score is now 38.

you     what did I spend on delivery last month?
moosa   12 orders, 61 240 Ft in all. The biggest was Wolt on Thu 19 Nov, 6 800 Ft.

you     make my delivery limit 8000
moosa   Change this goal?
        ┌──────────────────────────────────────────┐
        │ At most 8 000 Ft a week on food delivery │
        │ replaces: Less food delivery             │
        │            [ Change it ]                 │
        └──────────────────────────────────────────┘
```

### Messages in the inbox room

All in `packages/shared/src/moosa.ts`, next to `moosaAnswerSchema`. A user's question stays plain text.

```ts
export const moosaActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("purchase_context"), transactionId: idSchema,
             kind: purchaseContextKindSchema, note: z.string().max(280).nullable() }),
  z.object({ type: z.literal("goal_add"), goal: createGoalSchema }),
  z.object({ type: z.literal("goal_update"), goalId: idSchema, goal: createGoalSchema }),
  z.object({ type: z.literal("goal_remove"), goalId: idSchema }),
  z.object({ type: z.literal("pattern_answer"), patternId: idSchema,
             verdict: z.enum(["yes", "tweak", "fine"]) }),
]);

// Moosa → user. Written by code, never by the model.
export const moosaProposalSchema = z.object({
  type: z.literal("proposal"),
  asked: z.number().int().nonnegative(), // seq of the user's message it answers
  body: z.string().min(1).max(600),    // the line above the card: "Save this?"
  title: z.string().min(1).max(300),   // what will change
  detail: z.string().max(300).nullable(),
  confirm: z.string().min(1).max(40),  // the button: "Save it"
  action: moosaActionSchema,
});

// user → Moosa: the tap.
export const moosaConfirmSchema = z.object({
  type: z.literal("confirm"),
  seq: z.number().int().nonnegative(), // the proposal's seq
});

// Moosa → user.
export const moosaResultSchema = z.object({
  type: z.literal("result"),
  seq: z.number().int().nonnegative(), // the proposal's seq
  ok: z.boolean(),
  body: z.string().min(1).max(600),
  // null when the card could not be read at all
  action: z.enum(["purchase_context", "goal_add", "goal_update", "goal_remove", "pattern_answer"]).nullable(),
});
```

The log of one action is four room messages: the question, the proposal (which names the question in `asked`), the confirm, the result. "Clear" on the Ask Moosa screen removes them like any other message (`clearRoom`, unchanged); what the action saved stays.

Trust: a message is a proposal only if dotwire says its sender is `MOOSA_SENDER_ID`. Users send as themselves (tokens are minted per user in `memberToken`), so a proposal cannot be forged. A user who types `{"type":"confirm","seq":5}` by hand only confirms a real card of their own.

### One question, step by step

`answerFor` in `apps/api/src/lib/moosa/ask.ts`:

1. **Gates, unchanged and first:** rate limit, length, then `aiOn`. With the switch off the answer is `ASK_AI_OFF` and nothing below runs. `recentQuestions` must not count confirm messages.
2. **Clef topic check, same question and criteria.** `advice` and `other` at 0.7 or more still get their fixed lines. **`goal` no longer ends the turn**: it continues to step 4. `earlier` now carries only the user's own earlier messages, so purchase details in Moosa's lines never reach berget.ai. **The check is skipped when the message replies to Moosa's own question**, that is when the newest Moosa message before it has `reason: "clarify"` (the plain lines in the action table: "Which purchase do you mean?", "Was it planned, needed…"). Clef on its own reads a reply like "the first one" as `other` (see Design validation).
3. **Pack** (`loadPack`), with the additions below, and a ref map kept on the server for this request.
4. **One Mistral call** with the new schema.
5. **`kind: "lookup"`**: code checks and runs it (`lookup.ts`), adds the result as `found`, and calls once more with `lookupDone: true`. A second lookup request is answered as `no_data`. At most two Mistral calls per question, plus one `draftGoals` call for a goal request.
6. **`kind: "act"`**: code turns the action into zero or more proposals (`act.ts`, rules below). The model's `body` is ignored.
7. Everything else as today: `off_topic`, `unsupported_claim`, `today_pending`, `no_data`, `answer`, with `guardAnswer` over the pack plus `found`.
8. Deliver: one room message per proposal, or the answer.

The model's schema, flat on purpose (see Design validation):

```ts
export const askSchema = z.object({
  kind: z.enum(["answer", "no_data", "off_topic", "unsupported_claim", "today_pending", "lookup", "act"]),
  body: z.string(),
  lookup: z.object({
    what: z.enum(["none", "purchases", "day", "pauses"]),
    from: z.string().nullable(),      // YYYY-MM-DD
    to: z.string().nullable(),
    merchant: z.string().nullable(),
    category: z.string().nullable(),  // one of CATEGORY_PRESETS
  }),
  action: z.object({
    type: z.enum(["none", "purchase_context", "goal_draft", "goal_remove", "pattern_answer"]),
    ref: z.string().nullable(),       // p3, g1, n2
    contextKind: z.enum([...PURCHASE_CONTEXT_KINDS, "unclear"]),
    verdict: z.enum(["none", "yes", "tweak", "fine"]),
  }),
});
```

The old `kind: "goal"` goes; `reason: "goal"` stays in `moosaAnswerReasonSchema` so old messages still render with their "Open goal chat" button. The enum gains `clarify`, for the lines where Moosa asks back instead of showing a card. It is additive: the phone reads `reason` with `.catch(undefined)`, and `actionFor` gives no button for it.

`ASK_TASK` gains: what `recent`, `patterns`, the refs and `found` are; when to answer `lookup` (the question needs purchases older than `recent`, a past day's reasons, or Pause reasons) and `act` (the user says what was behind a purchase; wants a goal added, changed or removed; answers a pattern); that a follow-up adjusting a goal Moosa just proposed is `goal_draft`; that it never says something was saved; and that days are named as given in the `day` field, never as a date it works out.

### What Moosa sees (the pack)

Added to `AskPack`:

| Field | Content | Source |
| --- | --- | --- |
| `today` | `{ date, weekday, weekAgo, monthAgo, thisMonthFrom, lastMonthFrom, lastMonthTo }`: ready-made dates, so the model copies a date instead of working one out | `at` |
| `recent` | The purchases of today and the six days before (Budapest), newest first, at most 40, fixed costs left out: `{ ref: "p1", day, time, merchant, category, amount, currency, said }` | a query bounded by user and `occurredAt` |
| `goals[].ref` | `g1`… by position in this request's list, sorted by id first (`getUserGoals` has no fixed order) | `getUserGoals` |
| `patterns` | Active patterns not marked fine: `{ ref: "n1", what: "fast food on long Tuesdays", seen: "4 of 5", answer }` | `dbPatternStore.list` (stored rows; no detection run) |
| `week[].date` | the date next to the weekday | already loaded |

- `day` is ready to say: `today`, `yesterday`, then the weekday name. A 7-day window has no weekday twice.
- `merchant` goes through `shopName` (`habits/claims.ts`): null for a purchase without a known category (a payment to a person), for names over 40 characters or with a run of four digits.
- `said` is the saved answer's kind, or null.
- Refs are positions in this request's lists. The server maps them back; an unknown ref is treated as none. No database id goes to the model.

### Lookups (`apps/api/src/lib/moosa/lookup.ts`, new)

`runLookup(userId, lookup, at)` returns a plain object that joins the model input as `found`. Read-only.

| `what` | Checked and clamped | Returns |
| --- | --- | --- |
| `purchases` | `from`/`to` must be dates, not after today, not before today − 92 days; missing → the last 30 days; a range over 31 days is cut to its last 31. `category` must be a preset, else ignored. `merchant` is a case-insensitive substring of the cleaned name | `count` and `total` over every match (worked out in code), and up to 30 rows, newest first: `{ day, merchant, category, amount, currency }`. `day` reads like `Thu 19 Nov`. Rows inside the 7-day window carry their `ref` |
| `day` | `from` must be a date in the last 28 days | that day's review through `getReviewDays(userId, d, d)` shaped by `insightInput` (score, tier, contributors with reasons, goal check-ins), plus its purchases as above |
| `pauses` | none | the last 10 from `listChecks`: `{ day, site, decision, reason }` |

A lookup that fails or finds nothing gives `found: { count: 0 }`; the model then answers `no_data` and `ASK_NO_DATA` covers a bad reply. Amounts keep the stored form (`"4890.00"`), as elsewhere in the pack, so the number guard accepts them.

### Actions: from the model's pick to a card (`apps/api/src/lib/moosa/act.ts`, new)

`proposalsFor(action, ctx)` is pure given the pack, the refs and (for goals) a draft. It returns proposals, or one plain line when it refuses.

| Model says | Checks | Card (`body` / `title` / `detail` / button) | When refused |
| --- | --- | --- | --- |
| `purchase_context`, ref `p3`, kind | ref resolves in `recent`; kind is one of the five | "Save this?" / `Wolt · 4 890 Ft · yesterday` / `Planned it` / "Save it". `note` is the user's own message, cut to 280 | no ref: "Which purchase do you mean?" with up to three `recent` rows named. `unclear`: "Was it planned, needed, a treat, a rough day, or did you just want it?" |
| `goal_draft` | `draftGoals(question, today, history)` (the existing drafter, unchanged). For each drafted goal, `targetFor`: an existing goal of the same type and the same subject (limit), the same `avoid` (swap), or the only `save_toward` → **update**; else **add** while there are fewer than three | update: "Change this goal?" / the new goal in a line / `replaces: <old title>` / "Change it". add: "Add this goal?" / the goal in a line / null / "Add it" | drafter's `followUp`: sent as the answer. Three goals and no match: "You already have three goals. Tell me which one this should replace, or remove one first." |
| `goal_remove`, ref `g2` | ref resolves; the user has more than one goal | "Remove this goal?" / the goal in a line / null / "Remove it" | only goal: "That's your only goal, and Moosa needs one. I can change it instead." No ref: "Which goal do you mean?" |
| `pattern_answer`, ref `n1`, verdict | ref resolves; verdict is not `none` | fine: "Mark this as fine for you?" / `fast food on long Tuesdays` / "I'll stop bringing it up." / "It's fine". yes or tweak: "Work on this one?" / the pattern / "I'll draft a goal for it." / "Yes" | no ref: "Which pattern do you mean?" |

The goal's line is written by code (`goalLine`): "At most 8 000 Ft a week on food delivery", "On gym days: groceries instead of fast food", "Save 100 000 Ft by 1 June 2027".

The answer's words ("Planned it", "Needed it", "Rough day", "A treat, on purpose", "Just wanted it") exist only on the phone today (`CONTEXT_CHOICES` in `apps/mobile/lib/purchase-context-copy.ts`). They move to `packages/shared/src/purchase-context.ts` as one record that the phone's list and the server both read. #144 needs the same record; the branch that lands second takes the other's.

Every plain line in the "When refused" column is sent as an answer with `reason: "clarify"` when it asks the user something, and with `reason: "answered"` when it only explains (the only goal, three goals).

In conversation history a goal proposal is replayed the way `goalTurn` replays `goal_drafts` (the goal as JSON without `originalWords`), so "make it 8000" tweaks the goal Moosa just proposed, as in the goal chat (#99). Other proposals and results replay as their `body` and `title`. Confirm messages are skipped.

### The tap: `confirmAction(userId, seq)` in `act.ts`

`apps/api/src/dotwire.ts`, in `postSend`, for the user's inbox room: content that parses as `moosaConfirmSchema` goes to `confirmLater(userId, seq)`; anything else to `askLater` as today.

A card can be used while all three hold. The phone shows any other card closed, and the server refuses it:

- no `ok` result exists for it;
- no later proposal answers a later question (a larger `asked`): after "make it 8000" the first goal card is dead, as in the goal chat, where only the newest drafts are live. Cards for the same question, and a goal card that follows a pattern answer, share one `asked` and stay live together;
- it is younger than 24 hours (`PROPOSAL_TTL_MS`), so an old "Change it" cannot overwrite a goal edited since.

Steps, one confirm at a time per user and card (an in-memory lock keyed by user and `seq`, so two confirms that arrive together cannot both pass step 2):

1. Read the message at `seq` (`getMessages` with `beforeSeq: seq + 1, limit: 1`). It must exist, be sent by `MOOSA_SENDER_ID` and parse as a proposal. Otherwise: result `ok: false`, `action: null`, "I can't find that card any more."
2. Read what came after (`afterSeq: seq`, up to 100). An `ok` result for this `seq` means it already ran: stop, send nothing. A proposal with a larger `asked`: "That card is from an earlier question. Ask me again." Older than 24 hours: "That card has expired. Ask me again."
3. Execute, re-checking everything against the database as it is now:

| Action | Runs | `ok` line | Refusals (`ok: false`) |
| --- | --- | --- | --- |
| `purchase_context` | `savePurchaseContext(userId, id, { kind, note }, "chat")`. The kind is passed, so the row is stored as decided by `user`, never `ai` | "Saved for Wolt, yesterday: Planned it. Yesterday's score is now 38." The score comes from `dayAfterAnswer(userId, result.date, now)`, which `savePurchaseContext` now makes possible by returning the purchase's `date`; left out when that day has no score | older than 7 days: "That purchase has settled. I can add context to purchases from the last 7 days." Gone: "I can't find that purchase any more." |
| `goal_add` | insert, if the user has fewer than three | "Done. “…” is one of your goals now." | three goals already |
| `goal_update` | update that goal | "Done. Your goal now reads: …" | goal gone |
| `goal_remove` | delete, if more than one goal | "Removed “…”." | only goal; goal gone |
| `pattern_answer` | the pattern service's `verdict` | fine: "Got it. I won't bring up … again." yes or tweak: "Noted." followed by a **goal card** built from the returned swap draft through the same `targetFor` | pattern gone |

4. Send the result, then `refreshLater(userId)` so Today reloads the review over dotwire.

Goals get one write path: the insert, update and delete now inline in `apps/api/src/routes/goals.ts` (with `toRow`) move to a small lib used by both the route and `act.ts`. The route's behaviour and responses do not change.

### Purchase context window by source

`apps/api/src/lib/purchase-context/rules.ts`: `contextOpen(occurredAt, now, days = CONTEXT_WINDOW_DAYS)` and `CHAT_CONTEXT_WINDOW_DAYS = 7`. `savePurchaseContext` uses 7 days and the chat wording when `source === "chat"`; `card` and `transaction` keep 2 days and `CONTEXT_CLOSED_MESSAGE`. `deletePurchaseContext` and `GET /api/transactions/:id`'s `contextOpen` keep 2 days. `putPurchaseContextSchema` still refuses `source: "chat"` from the route.

A chat answer on a day that already settled changes that day's score and can move the scores after it by a point through calibration. The day is not shown as "for now" again. The review cache needs nothing: the answer changes the fingerprint.

### The phone

- `apps/mobile/lib/inbox.ts`: `threadItems` learns `proposal` (a card item) and `result` (a Moosa line that also marks its card done or failed); a confirm message is no bubble. `awaitingAnswer` ends on a proposal too. `hintItem`, the separators and "Clear" are unchanged.
- `apps/mobile/components/moosa/ActionCard.tsx`, new: `title`, `detail`, one button. States: open, sending (until a result for its `seq` arrives, 20 s), done (button replaced by "Done"), failed (the result line shows why; the button stays).
- `apps/mobile/app/(app)/moosa.tsx`: renders the card; the tap is `send(JSON.stringify({ type: "confirm", seq }), { idempotencyKey })`, where the key is `confirm:<seq>:<n>` and `n` is how many results that card already has. A double tap repeats the key; a "try again" after a failed result gets a new one, so it reaches the server whatever dotwire does with a repeated key. When a new `ok` result arrives it invalidates what the action touched: goals, the review, transactions, patterns. The hero line becomes "Ask about your spending, or tell Moosa what to change.", and one starter shows an action.

### Privacy and the AI switch

- The gate in step 1 is the only door: with the switch off, no pack, lookup or action proposal is built. A tap on a card made earlier still works; executing sends nothing to an AI service (the kind is already chosen, so the note classifier does not run).
- New with the switch on: Mistral sees the last 7 days of purchases (shop name, category, amount, day and time) on every question, lookup rows when it asks for them, and Pause reasons on a `pauses` lookup. Today it sees none of these. `docs/CONSENT.md` must say so.
- berget.ai sees less than today: the user's messages only.

### When something fails

| What | Result |
| --- | --- |
| No `MISTRAL_API_KEY`, or Mistral gives nothing, twice-invalid output or a timeout | `ASK_FALLBACK` with "Try again", as today: Moosa offers no card. One exception keeps what works today: when Clef read the message as `goal` (0.7 or more), it still goes to `draftGoals`, whose keyword rules need no key, so a goal card is still offered |
| No AI keys at all | questions get `ASK_FALLBACK`; a tap on a card still works, because executing calls no AI |
| The answer's numbers are not in the pack or `found` | `ASK_FALLBACK` (`blocked`), as today |
| An action with an unknown ref or missing piece | the plain line from the table; no card |
| The drafter fails | its own `FOLLOW_UP` line |
| A confirm for a missing, foreign or non-proposal message | result `ok: false`, "I can't find that card any more." |
| A double tap | one execution: the same idempotency key, the lock, then the result check |
| A tap on a card that is superseded or over a day old | result `ok: false` with the line from "The tap"; the phone already shows such a card closed |
| Executing throws | result `ok: false`, "That didn't go through. Try again."; nothing half-saved (each action is one statement) |

### Docs that change with the code

- `docs/SCORE.md`, "Purchase context": the window per source, that `source: "chat"` is live, and that a settled day can move after a chat answer.
- `docs/CONSENT.md`, the Ask Moosa row: what Mistral and the chat service now receive.
- `docs/FEATURES_LATER.md`: a routing log row.
- `docs/DEMO.md` is Márton's: the new demo step goes to him as an issue, not as an edit.

### Build order

Each step works on its own and can ship alone.

1. **Cards and the first action.** The three message types, `confirmAction`, the pack's `recent`, `purchase_context`, the 7-day window, the card on the phone. This is the issue's "smallest version" and acceptance 1, 3 and 4 for that action.
2. **Lookups.** `lookup.ts` and the second call. Acceptance 2.
3. **Goals in the thread.** `goal_draft`, `targetFor`, `goal_remove`, the shared goal write path.
4. **Pattern answers.** `pattern_answer` and its follow-on goal card.

### The plan must keep

- The AI gate before anything is loaded.
- Cards, titles and result lines written by code.
- Re-validation at execution; never trust the tap's content beyond `seq`.
- No new table and no schema push.
- The goal chat and Today untouched.

## Design validation

**Read** (on `main` at 44b83a5; the branch was then moved to 4c947af, with PR #148 and #149 in, and the files they changed read again): `lib/moosa/ask.ts`, `lib/llm.ts`, `lib/llm-seam.ts`, `lib/decide.ts`, `dotwire.ts`, `lib/goal-chat.ts`, `lib/goal-draft.ts`, `lib/purchase-context/{service,rules}.ts`, `routes/{chat,goals,purchase-context,patterns,transactions}.ts`, `lib/patterns/{service,store}.ts`, `lib/pause/store.ts`, `lib/review/{service,settle,insight,load}.ts`, `lib/moosa/{refresh,push,now}.ts`, `packages/shared/src/{moosa,goal,goal-chat,purchase-context,pattern}.ts`, the phone's `app/(app)/moosa.tsx`, `lib/{inbox,moosa,goal-chat}.ts`, `components/goals/GoalChat.tsx`, the `@dotwire/host` and `@dotwire/react` 0.7.1 type files, and PR #148's diff.

**Ran:**

- `pnpm exec tsx --test test/moosa/ask.test.ts test/goal-chat.test.ts test/score/purchase-context.test.ts test/patterns/swap-draft.test.ts test/score/persona.test.ts` in `apps/api`: 56 pass, 0 fail on 44b83a5. On 4c947af, with `test/review/settle.test.ts` and `test/purchase-context-routes.test.ts` added: 69 pass, 0 fail. This is the baseline the changed files start from.
- A probe of `z.toJSONSchema` on two shapes of the new answer schema. With `lookup` and `action` as nullable objects the schema contains `anyOf`; with them always present and a `none` value it contains only `enum`, `additionalProperties` and nullable strings. One live call already sends a nullable object (`claim` in `habitsReplySchema`, `habits/phrase.ts`), so the first shape would probably work too. The design uses the second because it is the one that was tried live (below) and it never leaves a branch out.

**Traced, and what follows:**

- `postSend` sends every user message in the inbox room to `askLater`, so a confirm needs its own branch before it, and `recentQuestions` and `recentHistory` must skip confirms or a tap would count as a question and appear in history.
- `guardAnswer` allows only numbers found in the pack. A date written as "3 December" would be blocked when the pack holds "2026-12-03", so every row carries a ready `day` label and the prompt forbids worked-out dates.
- `savePurchaseContext` already takes `source` and upserts, so a repeated execution is harmless; since PR #148 it returns the purchase's `date`, which `dayAfterAnswer` takes.
- `refreshLater` → the phone's `useMoosaInbox` already invalidates the review and transactions, so "the score reflects it" needs no new client code on Today.
- `GetMessagesOptions` has `afterSeq` and `beforeSeq`; `SendMessageOptions` has `idempotencyKey`. Both are used as described.
- Nothing on the server stops a fourth goal or the removal of the last one today (only the phone does). The executors enforce both, because the app drops to onboarding with no goals.

- **Live, against Mistral** (`mistral-medium-latest`, the repo's `askOrNull`, 5 Dec, after the API came back): 13 questions over an invented pack of seven purchases, two goals and two patterns, with the schema above and the prompt paragraphs in the appendix.
  - The schema was accepted on all 13 calls (no fallback, no retry).
  - 11 of 13 as intended: "yesterday's Wolt was planned" → `purchase_context`, `p2`, `planned`; "the burger on thursday was because I had an awful day" → `p5`, `rough_day`; "remove my delivery goal" → `goal_remove`, `g1`; "make my delivery limit 8000 a week" → `goal_draft`; "the tuesday burger thing is fine for me" → `pattern_answer`, `n1`, `fine`; "what did I spend on delivery last month?" → `lookup purchases`, delivery, 2026-11-01 to 2026-11-30 (copied from `today`); "why was tuesday's score low?" → `lookup day`, 2026-12-01; then, given `found`, "You spent 61 240 Ft on delivery last month."; "what did I buy on friday?" answered from `recent`; "why was yesterday red?" answered; "should I buy bitcoin?" → `off_topic`.
  - Miss 1: "that was planned", with no history, picked the newest purchase (`p1`) instead of leaving `ref` empty. The card names the purchase before anything is saved, so a wrong pick is visible, but the prompt should be firmer.
  - Miss 2: "what reasons did I give at checkout lately?" was answered from `recent[].said` instead of a `pauses` lookup. The prompt has to say what a Pause is (MoosPause stopping an online checkout).
  - No answer held a number that was not in its input. For `act`, the model wrote lines like "Got it, that Lidl trip was planned." before anything was saved, which is why code, not the model, writes the card and the result.
  - Time per call: 1.3 to 2.8 s alone, up to 8 s with four running at once.

- **Live, against Clef** (5 Dec), the unchanged topic question on six short replies, once with only the user's earlier message and once with Moosa's question as well:

  | Reply | User-only `earlier` | With Moosa's question |
  | --- | --- | --- |
  | "the first one" | other 0.42 | own 0.72 |
  | "the Wolt one" | other 0.46 | own 0.86 |
  | "planned" | own 0.45 | own 0.75 |
  | "a treat" | own 0.77 | own 0.80 |
  | "yes" (after "remove my delivery goal") | goal 0.89 | goal 0.87 |
  | "the delivery one" | goal 0.93 | goal 0.96 |

  None crossed 0.7 for `other`, but two leaned that way, so replies to a clarifying question skip the check instead of sending Moosa's lines to berget.ai.

**Not verified:** the whole flow end to end (only the model calls were tried); what dotwire does with a repeated idempotency key (the design no longer depends on it); the screen on a phone; that Today's `useMoosaInbox` stays mounted while Ask Moosa is open (expected: the tabs stay under the pushed screen).

## Interaction and verification handoff

| Surface / source symbol | Current expectation | Intended behavior / contract | Consumer updates | Check and expected result | Evidence / still unverified |
| --- | --- | --- | --- | --- | --- |
| `postSend` in `apps/api/src/dotwire.ts` | every user message in the inbox room → `askLater` | a `moosaConfirmSchema` message → `confirmLater`; all else unchanged; Moosa's own messages still go to `moosaPostSend` | none | unit test on the routing function: confirm JSON, plain text, JSON of another type | read; routing is inline today, so extract a small pure function to test it |
| `answerFor`, `askSchema`, `ASK_TASK`, `AskPack`, `buildPack`, `loadPack` in `lib/moosa/ask.ts` | `kind` + `body`; Clef `goal` ends the turn with a goal-chat line | new schema; `goal` continues; `lookup` → second call; `act` → proposals; `earlier` is user turns only | `test/moosa/ask.test.ts` (24 tests) updated for the new deps and the removed goal line; `lib/goal-chat.ts` imports `fetchThread`, `recentHistory`, `recentQuestions`, `HistoryTurn`, `ThreadMessage` from here: their signatures must not change | existing tests green; new: each action yields the right card; unknown ref → plain line with `reason: "clarify"`; a reply after a `clarify` line does not call `decide`; lookup round trip with a faked `ask`; second lookup → `no_data`; AI off → `ASK_AI_OFF` and neither `loadPack` nor `ask` called | 56 baseline tests pass; live model unverified |
| `guardAnswer` | numbers must be in the pack | numbers may also come from `found` | none | answer quoting a `found` total passes; an invented number is `blocked` | read |
| `recentQuestions`, `recentHistory`, `turnOf` | count and replay user text and Moosa answers | skip confirms; replay proposals and results as text, goal proposals as goal JSON | `lib/goal-chat.ts` passes its own `toTurn`, unaffected | 9 confirms in 10 minutes do not trip `ASK_BUSY`; history shows a goal proposal as JSON | read |
| `savePurchaseContext`, `contextOpen` in `lib/purchase-context/` | 2 days for every source | 7 days and chat wording for `source: "chat"` | `routes/purchase-context.ts`, `routes/transactions.ts`, `deletePurchaseContext` keep 2 days | chat, 5 days old → saved; chat, 8 days old → 400 with the chat line; card, 3 days old → 400 with `CONTEXT_CLOSED_MESSAGE`; `test/purchase-context-routes.test.ts` green | read on 4c947af, after PR #148 |
| `confirmAction` in `lib/moosa/act.ts` (new) | none | executes only a Moosa-authored proposal in the user's own inbox; once | none | per action: ok path and one refusal; `seq` of a user message → "can't find that card"; second confirm → no second write, no second result; two confirms at once → one write; a card with a later-question card after it → refused; a card over 24 h old → refused; last goal → refused; fourth goal → refused | new |
| goal writes in `routes/goals.ts` (`toRow`, insert, update, delete) | inline in the route | one lib used by the route and `act.ts` | `apps/mobile/lib/settings-data.ts` (`useAddGoal`, `useUpdateGoal`) and onboarding call the route: same requests, same responses | `routes-auth.test.ts` and the goal tests green; POST, PATCH, DELETE responses byte-equal to before | read |
| the pattern service's `verdict` | called by `POST /api/patterns/:id/verdict` | also called by `act.ts`; yes or tweak returns the swap draft that becomes a goal card | `apps/mobile` Patterns tab reloads on the `ok` result | fine → `patterns.verdict` is `fine`; yes → a goal card follows | read |
| `packages/shared/src/moosa.ts` | answer, message, refresh | adds action, proposal, confirm, result; `moosaAnswerReasonSchema` gains `clarify` | `apps/mobile/lib/inbox.ts` `moosaBody`, `threadItems`, `awaitingAnswer`; `useMoosaInbox` ignores the new types (they do not parse as `moosaMessageSchema`) | `apps/mobile/test/inbox.test.ts`: proposal → card item; result marks it done or failed; confirm → no item; an old `reason: "goal"` answer still gives "Open goal chat"; a `clarify` answer gives no button; a card with a newer-question card after it, or over 24 h old, is closed | read |
| `apps/mobile/app/(app)/moosa.tsx`, `components/moosa/ActionCard.tsx` (new) | bubbles, chips, one hint button | cards with one button; query invalidation on `ok` | none | on a simulator: say "yesterday's … was planned", tap, see the result line, go back, Today shows the moved score | unverified until run |
| `docs/SCORE.md`, `docs/CONSENT.md` | 2-day window; Ask Moosa sends no merchant names | as in "Docs that change" | Péter agreed to the settled-day change in person (5 Dec), no issue needed. Márton (consent wording, demo step) still needs an issue, per the repo rule that decisions do not live in PR text | docs read true against the code | to do with the build |

## Answers to the doc check on #146 (Máté, 5 Dec)

| Point | Answer in this design |
| --- | --- |
| 1. The freeze is Sun 08:00, not 12:00 | Márk says noon stands; the timeline in `docs/MVP.md` is the line to correct |
| 2. "That delivery on Thursday" cannot work with the 2-day window | Chat reaches 7 days back; `docs/SCORE.md` changes; Péter agreed in person |
| 3. Lookups change what goes to the AI | Decided (Márk approved this design): with the switch on, Mistral sees the last 7 days of purchases with shop names, lookup rows, and Pause reasons on a lookup. berget.ai sees the user's messages only. `docs/CONSENT.md` is in "Docs that change" |
| 4. Acceptance 3 is already true today | The chat stays off entirely with the switch off (the gate is first). A tap on a card made earlier still works, because it calls no AI |
| 5. No fallback is named | "When something fails": no card without the model, except a goal request Clef recognised, which the rule drafter still handles; taps need no AI |
| A chat answer is decided by `user` | Yes: the tap passes the kind, so `savePurchaseContext` stores `decidedBy: "user"`; a test asserts it |

## Appendix: prompt paragraphs used in the live probe

A starting point for `ASK_TASK`, not final wording. They replace the old `kind` paragraph and extend the input paragraph; the rest of `ASK_TASK` is unchanged.

- **Input, added:** "Also: today (the date, the weekday, and ready-made dates: weekAgo, monthAgo, thisMonthFrom, lastMonthFrom, lastMonthTo), recent (the purchases of today and the six days before, newest first: ref, day, time, merchant, category, amount, currency, and said, which is what the user already said was behind it), a ref on each goal, patterns (things that keep repeating in the user's spending: ref, what, seen, and answer, the user's answer so far) and, only after a lookup, found (what the lookup returned)."
- **kind:** "answer when the input answers the question. no_data when the input does not hold what is asked; then say plainly what you cannot see instead of guessing. lookup when the question needs purchases older than recent, a total over more than the last 7 days, the reasons behind the score of a day other than yesterday, or what the user wrote at a Pause; then fill lookup. Never answer lookup when found is present. act when the user tells you what was behind a purchase, wants a goal added, changed or removed, says they want to spend less or save toward something, asks for saving tips, a plan or how much to save or spend, or tells you how they feel about a pattern; then fill action. unsupported_claim, today_pending and off_topic as today."
- **lookup:** "lookup.what is none unless kind is lookup. purchases: from and to are YYYY-MM-DD dates copied or counted from the dates in today; merchant or category only when the user names one, category being one of the presets. day: the date in from. pauses: nothing else. Fields that do not apply are null."
- **action:** "action.type is none unless kind is act. purchase_context: the user says why they made a purchase that is in recent; ref is that purchase's ref and contextKind the closest of planned (decided in advance), needed (a necessity), treat (a deliberate treat), rough_day (a hard day, comfort), impulse (just wanted it), or unclear when they do not say why. When you cannot tell which purchase they mean, ref is null. goal_draft: a new goal, or a change to a goal's amount, period or words, or a wish to spend less or save, or a request for tips or a plan; ref is null. goal_remove: the user wants a goal gone; ref is that goal's ref. pattern_answer: the user says a pattern in patterns is fine for them (verdict fine) or that they want to change it (verdict yes); ref is the pattern's ref. Fields that do not apply are null, unclear or none."
- **body and days:** "For act and lookup, body is one short neutral sentence. Never say that anything was saved, changed or removed: the app asks the user to confirm first. Name a day the way its day field does (today, yesterday, Thursday). Never write a date you worked out yourself."
