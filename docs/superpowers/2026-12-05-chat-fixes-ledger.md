# Chat fixes ledger

Shared record for the chat fixes, issues #122 to #132. Every session reads this first and updates its own row and notes before it stops.

Status values: `todo`, `brainstorm`, `plan`, `build`, `review`, `committed` (built, verified and committed locally), `pushed`.

## Rules

- Each session commits its own step when it is built and verified: small commits, one-line message, no co-author or other trailers.
- No pushing and no pull requests unless Márk says so.
- Write the commit hashes in the step's notes.

## Steps

| Step | Issue | What | Brainstorm | Status | Spec | Plan | Verified |
|---|---|---|---|---|---|---|---|
| 1 | #127 | Weekly breakdown of monthly or yearly figures | no | committed | none | none | API tests (539), type-check, lint and a real-model replay pass |
| 2 | #122 | Goal chat reply: goal card, plain reply or question | yes (2 questions, built directly) | committed | none | none | API tests (543), mobile tests (215), type-check, lint and a real-model replay pass |
| 3 | #123 | Tweaks like "make that 12000" applied in code | no | committed | none | none | API tests (546), type-check, lint and a real-model replay pass |
| 4 | #124 | Gist line on the card, no canned sentence | yes (design in Decisions, built directly) | committed | none | none | API tests (543), mobile tests (214), type-check, lint and a real-model replay pass |
| 5 | #128 | Goal chat gets its own rate limit | no | committed | none | none | API tests (543), type-check and lint |
| 6 | #125 | Ask Moosa gets structured goals | no | committed | none | none | API tests (544), type-check, lint and a real-model replay pass |
| 7 | #126 | Ask Moosa hands off to the goal chat | yes (3 questions, built directly) | committed | none | none | API tests (545), mobile tests (214), type-check, lint and a real-model replay pass |
| 8 | #129 | Loading states in both chats | no | committed | none | none | Mobile tests (214), type-check and lint; feel not yet checked on the phone |
| 9 | #130 | "Use instead of one of mine" as a drawer | no | committed | none | none | Mobile tests (214), type-check and lint; not yet opened on the phone |
| 10 | #131 | Message entrance animation and typing indicator | no (decided in Decisions) | committed | none | none | Mobile tests (214), type-check and lint; not yet seen on the phone |
| 11 | #132 | Tab switch transitions | no | committed | none | none | Mobile tests (214), type-check and lint; not yet seen on the phone |
| 12 | #138 | Review follow-ups: tweak amounts, period words, goal chat window, no-advice line, type-check, memo | no | committed | none | none | API tests (555), shared tests (60), mobile tests (214), type-check, lint and a real-model replay pass; phone checks still open |

Not in this run: #133 (saving goals have no purpose or weekly rhythm), labelled `later`.

## Decisions

| Date | Decision | Step |
|---|---|---|
| 5 Dec | A monthly or yearly figure is broken down to a week in code: month × 12 ÷ 52, year ÷ 52, rounded to 100 Ft. "monthly instead" with no amount keeps the month. | 1 |
| 5 Dec | The goal card drops "You said". The model writes a short gist line; it reuses the `originalWords` field, so no database change. No canned sentence above the card. | 4 |
| 5 Dec | No real token streaming: a simple entrance animation is enough. | 10 |
| 5 Dec | Page transitions means tab switches only. | 11 |
| 5 Dec | Saving goals stay "amount by a date" for the demo; the gist line carries the purpose. | 4, #133 |
| 5 Dec | A message with a change and a question gets the card plus a short model-written line above it (`goal_drafts` gains an optional `body`; it replaces the stock sentence when present). | 2, 4 |
| 5 Dec | Only an amount is applied in code. A tweak with a period word and no amount ("monthly instead") is left to the model, which keeps the month figure the user first gave (40 000 a month, not 9 200 × 52 ÷ 12). | 3 |
| 5 Dec | The goal chat allows 30 messages per 10 minutes (`GOAL_LIMIT`); Ask Moosa keeps 8. | 5 |
| 5 Dec | Until step 7 adds the hand-off, Ask Moosa answers a request for a recommended amount, a plan or tips as `no_data` ("I can't see your savings or income…") instead of recommending. | 6, 7 |
| 5 Dec | A goal code can't use asks for the missing piece ("By when would you like to have 15 000 Ft saved?") instead of filling a default. With no date given, the model asks by when instead of inventing one. | 2 |
| 5 Dec | Ask Moosa hands off to the goal chat for: setting up a goal, saving tips, a recommended amount or plan, and changing or dropping a goal (incl. "I want to spend less on food"). Status questions stay answers. Replaces step 6's `no_data` for recommendations. | 7 |
| 5 Dec | The typing indicator is the `ai.gif` loader (`components/ui/Typing.tsx`) in both chats; the goal chat keeps "Shaping your goals" beside it. | 10 |
| 5 Dec | Tabs use the bottom-tabs `shift` animation (150 ms slide and fade), `none` when Reduce Motion is on. | 11 |
| 5 Dec | The hand-off reply is one of 10 fixed lines (`ASK_GOAL_LINES`), picked at random; the "Open goal chat" button opens the goal chat with the user's message prefilled in the composer, not sent. | 7 |
| 5 Dec | A tweak's amount is applied in code only when the message holds exactly one number of 500 or more. For a saving goal, 2000 to 2100 is a year. | 12 |
| 5 Dec | A period is read only from words tied to the amount (a/per/each/every or a slash before the unit, weekly-style words, napi, heti, havi, évi and their -nta/-nte forms). 'éves' and 'hónap' are no longer read. | 12 |
| 5 Dec | The goal chat reads 100 messages (`GOAL_THREAD`) and keeps history across 15 quiet minutes (`GOAL_HISTORY_GAP_MS`). Ask Moosa keeps 50 and 5. | 12 |
| 5 Dec | `pnpm typecheck` and the pre-commit hook regenerate the route types first. | 12 |
| 5 Dec | #134 (nap queue, same branch, after step 12): when the model answers a gym-day message in free words, the draft is completed in code from the keyword rules: the swap gets `gym day` and category words, and a `fast_food` limit is added when the reply has none. Commit ea6f4ed. | after 12 |

## Open questions

| Question | Step | Answer |
|---|---|---|
| Which other requests should Ask Moosa hand off to the goal chat, besides saving tips and "set this up"? | 7 | All four candidates: also a recommended amount or plan, and changing or dropping a goal. Márk: "i think all 4 but idrk", so watch it on the phone. |

## Uncommitted work in the tree

| Files | Step | Since |
|---|---|---|
| None on `feat/138-chat-fixes-and-queue`; everything from #138 is committed and nothing is pushed | none | 5 Dec |

## Notes per step

### Step 1 (#127)

- Built: `weekly()` in `apps/api/src/lib/goal-draft.ts`, a draft schema that also accepts `year`, one prompt line telling the model not to convert amounts, and one test.
- Flaw fixed: a monthly figure is converted only when the message itself has an amount and says month (`month|havi|honap`). A yearly figure is always converted, because a goal cannot be yearly.
- Real-model replay: "300k a month" gives 69 200 Ft a week; "yearly budget 600000" gives 11 500 a week; "actually lets make that 12000" with no history gives 12 000 a month (no longer divided); "monthly instead" keeps 40 000 a month; "make it 8000" after a weekly draft gives 8 000 a month.
- Left for step 3 (#123): in the last two cases the model takes the period from the first user message ("40000 a month"), not from the weekly goal it drafted. Step 3 applies tweaks in code and fixes this. Without history, a bare "make that 12000" still comes back as monthly from the model.
- Commit: `93185c8`.

### Step 2 (#122)

- Built in `apps/api/src/lib/goal-draft.ts`: `followUp` is now the model's own reply (a question, a plain answer or, next to goals, a one-line answer to the user's question, returned as `body`). A goal already on an earlier card is dropped in code (`STILL_THERE` when nothing else is left). An unusable goal gets `missingPiece()`, never the canned line; it never quotes an amount nobody said. A saving date already past is moved a year ahead (`ahead()`: "by summer" in December gives June 2027). The canned `FOLLOW_UP` now shows only when the model fails or returns nothing.
- `packages/shared/src/goal-chat.ts`: optional `body` on `goal_drafts`. `apps/api/src/lib/goal-chat.ts` delivers it; `apps/mobile/lib/goal-chat.ts` shows it in place of the stock sentence. Step 4 removes the stock sentence itself.
- Real-model replay: "thanks", "ok" → "You're welcome!"; "would that be better for my budget?" → plain answer, no card; "what if i made it 10000, would that be better…" → 10 000 card plus one line; "actually id like to save it on car maintenance" → "By when would you like to have 15 000 Ft saved?"; then "by summer" → saving card for 2027-06-21; "I want to save money" → a question; "hi" → a greeting. No-history goals (onboarding) unchanged, except a saving goal with no date ("Spórolni akarok 200 ezer forintot") now asks by when instead of getting a model-chosen date.
- Found, not fixed: #134 (junk food on gym days gives only a swap with free words; was already so on main).
- Money in model lines reads "10,000 HUF", not "10 000 Ft"; left for step 4's tone work.
- Commit: `2db2dd7`.

### Step 3 (#123)

- Built in `apps/api/src/lib/goal-draft.ts`: `tweaked()`. When the message has an amount and the model returns a limit with the same subject as one on the last goal card (or a saving goal after a saving card), the amount from the message replaces the model's, and the period is the one the message names, else the card's. It runs before `weekly()`, so "make it 40000 a month" still becomes 9 200 a week. `lastDraft()` reads the last Moosa turn that holds goals. Swaps, other subjects and the saving date stay as the model gives them.
- Not covered: if the model returns no goal at all for a tweak, nothing is drafted in code (a question with a number, like "would 10000 be better?", is still the model's call). Date tweaks on a saving goal stay with the model. Without history, a bare "make that 12000" still comes back monthly from the model (no card to tweak).
- Real-model replay: "actually lets make that 12000" after 15 000/week → 12 000 a week; "make it 8000" after 9 200/week (first asked as "40000 a month") → 8 000 a week; "monthly instead" → 40 000 a month; "what if i made it 10000, would that be better for my budget?" → 10 000/week card plus one line; "would that be better for my budget?" → plain answer, no card; "make it 150k" after a 100 000 saving card → 150 000 by 2027-06-21.
- Commit: `5ba81b9`.

### Step 4 (#124)

- Built in `apps/api/src/lib/goal-draft.ts`: the model writes a short English title (at most six words, no amounts) into `originalWords`. The `about` pointer is gone, because its only job was choosing whose words to show. With the model off, the rule drafts keep the user's words as before. The prompt now asks for money like "10 000 Ft" in model lines.
- Mobile: the card, the closed card and the Goals tab show the title with no "You said" prefix. The editor field is "Title" (error: "Give this goal a short title."). The stock sentence above the card is gone: the bubble shows only the model's `body`, and an empty bubble is not drawn.
- The missing "Add this goal" button Márk saw is by design: it hides at three goals (`canAdd`). The stock sentence still said "You could add it" next to it; that sentence is now gone.
- Other places that read `originalWords` now get the title: the pause question ("You wanted “Less food delivery”"), the score check-in label, pause theme tags, Ask Moosa and the review. Goals saved before this change keep their raw words.
- Real-model replay: "I spend too much on food delivery" → "Less food delivery"; junk food on gym days → "Better food on gym days"; "Spórolni akarok 200 ezer forintot nyárig egy új telefonra" → "New phone by summer"; Márk's oil pump chat → "New oil pump" at 150 000, then "actually lets make that 180 since an oil change is also due" → 180 000, "Oil pump and oil change"; "what if i made it 10000…" → "Yes, 10 000 Ft per week…". In the first run, a prompt example leaked into a title ("Oil pump and oil change" before the oil change was mentioned). The example was changed, and three reruns were clean. In the first run, one plain delivery message also got a question of the model's own as `body`. It did not come back in three reruns; watch for it.
- Commit: `c8ce977`.

### Step 5 (#128)

- Built in `apps/api/src/lib/goal-chat.ts`: `GOAL_LIMIT = 30` messages in the same 10-minute window, in place of Ask Moosa's `ASK_LIMIT` (8). Ask Moosa is unchanged. The test now checks the boundary at 30.
- Verified: API tests (543), type-check, lint. No model replay: the limit is a count in code and makes no model call.
- Not covered: 30 is a guess for a demo; each message is still one model call.
- Commit: `30a4f60`.

### Step 6 (#125)

- Built in `apps/api/src/lib/moosa/ask.ts`: the pack's `goals` are now each goal's parts (`goalFact`): title, type, and for a limit the subject in words, cap, currency and period; for a swap the situation, avoid and prefer; for save_toward the target, currency and date. `loadPack` reads them with `getUserGoals`; `buildPack` takes them as a fifth argument (default none). `NowContext` and the nudge are unchanged.
- Prompt: a goal is something the user set, a limit's cap is the most they want to spend, never an amount to save, and a goal's amount is never offered back as advice. A request for a recommended amount, a plan or tips is `no_data`.
- Real-model replay, each three times: with a car maintenance limit of 15 000/week (the issue's account), "give me a good amount to save each week" → "I can't see your savings or income, only your car maintenance limit of 15 000 Ft per week." (was "Try saving 15 000 Ft each week for car maintenance"); with an earlier advice-style answer in history → "I can't see your savings or a target to suggest an amount." With a phone saving goal added, before the no_data rule the model said "Try saving 200 000 Ft by 21 June 2027 for your phone" or invented 20 000 (blocked by the guard); after it, all six runs were no_data. "what are my goals?" → "Car maintenance: max 15 000 Ft per week. Save 200 000 Ft for a new phone by 21 Jun 2027."; "how much can I spend on car maintenance a week?" → "Your weekly cap for car maintenance is 15 000 Ft."
- Left for step 7 (#126): "do you have any saving tips?" is still caught by the Clef advice gate ("I don't give advice on investing, loans or health…"). A saving goal's date is answered as 2027-06-21, not in words. Goals saved before step 4 still have the raw words as their title.
- Commit: `477f011`.

### Step 7 (#126)

- Built: a new answer reason `goal` in `packages/shared/src/moosa.ts`. In `apps/api/src/lib/moosa/ask.ts`, Clef's topic question gains a `goal` choice (set up, change or remove a goal or limit, wanting to spend less or save toward something, saving tips, a saving plan or how much to save), and the model's `kind` gains `goal` for the same, so either layer hands off. The step 6 line now sends recommendations to `goal` instead of `no_data`. The reply is a random line from `ASK_GOAL_LINES`; no suggestion chips.
- Mobile: `actionFor("goal")` gives "Open goal chat" (`apps/mobile/lib/inbox.ts`); the button pushes `/goals-chat` with the question as `text`, and `goals-chat.tsx` puts it in the composer. Older clients ignore the new reason (`.catch(undefined)`).
- Real-model replay, twice each, with a car maintenance limit of 15 000/week: "do you have any saving tips?", "i want to save 200k by summer, can you set that up", "give me a good amount to save each week", "how much should I save each week?", "make my car maintenance limit 12000", "remove my car maintenance goal", "I want to spend less on food" → all `goal` from Clef. With Clef forced to "own", the model returned `goal` for all seven too. Controls unchanged: "how much can I spend on car maintenance a week?" and "what are my goals?" → answered; "how am I doing on car maintenance?" and "Why was yesterday red?" → no_data (no review in the pack); "Should I buy bitcoin?" → advice.
- Not checked: the button and prefill on a phone (type-check and tests only). With three goals the goal chat hides "Add this goal", so a set-up hand-off then lands on a card that cannot be added.
- Commit: `99fe0aa`.

### Step 8 (#129)

- Built: both chats read `status` from `useRoom` and show the shared `Loading` (after 400 ms, like the rest of the app) while it is `connecting`, which `@dotwire/react` keeps until the first history page arrives. Only then do they show the history or the empty state (Ask Moosa's suggestion cards, the goal chat's greeting and starter chips). Files: `apps/mobile/app/(app)/moosa.tsx`, `apps/mobile/components/goals/GoalChat.tsx` (`useGoalChat` returns `loading`; `GoalThread` shows the loader).
- Also: `useFreshAfter` now starts counting once history is known (0 for an empty chat). Before, in a brand-new chat the first reply was taken as old history and never revealed word by word.
- On `error` or `revoked` the chats fall through to the empty state, as before. The composer stays usable while loading.
- Verified: mobile tests (214), type-check, lint (the 2 warnings `main` already has). No component tests cover the screens; the feel is for Márk's phone.
- Commit: `0b649b9`.

### Step 9 (#130)

- Built: a new route `apps/mobile/app/(app)/goal-swap.tsx`, a `GlassSheet` panel titled "Use it instead of" that lists the saved goals as `GroupRow`s (title, kind under it), registered in `_layout.tsx` with `sheetOptions` like `pattern-goal`. `swapGoal` in `GoalChat.tsx` no longer opens `Alert.alert`: it stores what to do with the picked goal in `swapPick` (`lib/goal-chat.ts`) and pushes `/goal-swap`. Picking a row runs that and closes the panel; tapping the blur or pulling it down cancels.
- `GlassSheet` `children` may now be a function that receives `close`, so a pick slides the panel out the same way a tap on the blur does, instead of vanishing on a bare `router.back()`.
- Typed routes live in the ignored `.expo/types`: after pulling, `expo start` (or the type-check after it) picks up `/goal-swap`; a type-check run before that fails on the new path.
- Verified: mobile tests (214), type-check, lint (the 2 warnings `main` already has). Not opened on a device: the panel stacking over the full goal chat sheet is the part to check on the phone.
- Commit: `af12822`.

### Step 10 (#131)

- Already in `5046d75` (before this run): the `ai.gif` loader in both chats and the word-by-word reveal of new Moosa replies.
- Built: `MESSAGE_IN` in `components/ui/RevealText.tsx`, a 260 ms fade and 10 px rise. Every message newer than the history on open gets it: your messages and Moosa's in Ask Moosa (`app/(app)/moosa.tsx`, the card wrapped in an `Animated.View`), and in the goal chat every `ChatBubble` with `reveal`, now also your own, the thinking bubble, the timed-out and the notice bubbles. Goal cards are children of the bubble, so they enter with it. History and older pages do not animate.
- One typing indicator: `components/ui/Typing.tsx` (the gif, 36 px, fades in, labelled "Moosa is typing"), used by Ask Moosa and the goal chat's thinking bubble.
- Reduce Motion: the Reanimated keyframes default to `ReduceMotion.System`, so they jump to the end; `RevealText` already shows plain text. The gif itself still loops: it is the loading sign.
- Not covered: suggestion chips and the action button under a fresh Ask Moosa reply appear without an entrance.
- Verified: mobile tests (214), type-check, lint (the 2 warnings `main` already has). Not opened on a device.
- Commit: `5223c45`.

### Step 11 (#132)

- Built: `app/(app)/(tabs)/_layout.tsx` sets `animation: "shift"` on the tabs (the navigator's 150 ms slide and fade), `"none"` when `useReducedMotion()` is on. The navigator itself ignores Reduce Motion, so the layout checks it. The custom `TabBar` is untouched.
- Verified: mobile tests (214), type-check, lint. Not opened on a device: the issue asks for a check on a real phone.
- Commit: `53ae7cc`.

### Step 12 (#138)

- Built: the review follow-ups for #138, in six commits (Task 5 is two) on `feat/138-chat-fixes-and-queue` (worktree `moosa-queue`, cut from `main` at `5952af8`). Plan A (nap queue) ran first on the same branch, so the counts include its tests.
  - Task 1, `4e0fade`: a goal tweak is applied in code only when the message holds exactly one amount.
  - Task 2, `6277ee7`: a goal's period is read only from words tied to the amount.
  - Task 3, `cf03ca6`: the goal chat reads 100 messages and keeps a card for 15 quiet minutes.
  - Task 4, `b7babef`: the goal chat stops judging amounts or giving advice.
  - Task 5, `4c51110` and `c976ac3`: the route types regenerate before every type-check, and a revealed message is not re-rendered while the composer changes.
- Verified: API tests (555), shared tests (60), mobile tests (214), all pass. Type-check is clean. Lint has the 2 warnings `main` already has, in `apps/api/src/lib/pause/room.ts`.
- Real-model replay, 5 Dec, three runs per row, no rewording needed. All pass:
  - A bitcoin: declines, offers a saving goal, no recommendation, no "research". 3/3.
  - B "better for my budget?": says it can't see the budget. 3/3.
  - C "made it 10000, better?": one delivery limit of 10 000 a week. 3/3.
  - D "lower it from 15000 to 12000": one limit of 12 000 a week. 3/3.
  - E "hard month, make it 12000": one limit of 12 000 a week. 3/3.
  - F "make it 40000 a month": one limit of 9 200 a week. 3/3.
  - G "make it by 2028 instead": one saving goal of 100 000 by 2028-06-21. 3/3.
  - H "thanks": "You're welcome!", no goals. 3/3.
  - I "I spend too much on food delivery" as a first message: one delivery limit of 15 000 a week, short title. 3/3.
  - J Hungarian investing question: declines in English, no goals. 3/3.
- Live check after Task 3: on the local stack, dotwire answered a goal-room read with limit 100. One real goal chat message ("I spend too much on food delivery") drafted and delivered a delivery limit.
- Not covered: the plan was not reviewed line by line by Márk before it ran. Expected results were worked out from the code. The phone checks are still open: steps 8 to 11 (the last box of #138) have not been seen on a phone or simulator. Hungarian period phrases beyond the table ("egy hónapra", "éves") are not read, which is the safe side.
- Commits: `4e0fade`, `6277ee7`, `cf03ca6`, `b7babef`, `4c51110`, `c976ac3`. Nothing is pushed.

## How to verify

- API steps: API tests, type-check, lint, then replay the exact messages from the issue against the real model with a small `tsx --env-file=.env` script calling `draftGoals` or `answerFor`.
- Mobile steps: type-check and lint; the feel is checked on Márk's phone and recorded here.
