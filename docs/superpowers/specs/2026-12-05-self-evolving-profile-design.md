# Self-evolving profile: what Moosa knows about you (#144)

Sat 5 Dec 2026. Branch `feat/144-profile`, from `main` at 4c947af (PR #148 is in). Issue #144, full scope. Decisions by Márk in the design session of 5 Dec; items marked **my call** were made by the designer and are open to correction. Péter, who owns `docs/SCORE.md`, agreed to the scoring rule in person on 5 Dec.

- **Work:** one place that shows what Moosa has learned about the user, where each line came from and what Moosa does with it; a way to say "that's not me"; Moosa looking for new habits after onboarding and asking before it uses one; and one rule that lets an answer change the score, said in the reason line.
- **Scope:** a read endpoint and a screen; one new route to take back a pattern answer; a re-check of habits when the app opens; a loader step and three small edits in the score engine; `docs/SCORE.md` first. No new table, no schema push, no new AI prompt.
- **Locked decisions:**
  - **The profile is computed when read**, from the tables that already hold each fact. Nothing is copied, so nothing can drift.
  - **"That's not me" exists where the fact has an off state** (Márk): a confirmed habit goes to "no", a pattern answer goes back to unanswered. Other lines show their source and where they are edited.
  - **"Fine for me" scores like "A treat, on purpose"** (Márk; Péter agreed in person on 5 Dec): for the purchases of that pattern the user has answered in advance. The engine's existing points apply; only the reason line is new.
  - **Weights never move.** Goals 40, rhythm 25, choices 20, day fit 15 stay constants.
  - **A new habit is asked about over dotwire** (Márk: prefer dotwire): a Moosa line on Today's card that opens the profile.
- **Open assumptions:**
  - The habit build ran live on the seed persona on 5 Dec (see Design validation), but only as a function call: the open-the-app trigger, the stored rows and the line on Today have not run.
  - In-memory "once a day" resets when the server restarts. Accepted: one extra check.

## Intent and constraints

**Why.** The plan of 4 Dec: the whole AI should be self-evolving. Today the score's baseline adapts, but nothing the user tells Moosa is visible in one place, habits are looked for once in onboarding, and no answer changes how a day is scored.

**Done when** (the issue's acceptance):

1. The profile screen shows at least three things Moosa learned for the demo persona, each with its source.
2. Removing a line stops it being used in the review, Ask Moosa and the Pause question.
3. Any change to scoring is written in `docs/SCORE.md` and covered by a test.

**Constraints.**

- "Rules for scoring, AI for language" (`docs/MVP.md`). The AI never sets points.
- A score must not change between two loads of the same data.
- A new habit is never used before the user says yes, as in onboarding.
- "Let the AI read your purchase details" off: nothing about purchases goes to the AI.

**Not in this work.** A model trained per user. A profile the AI writes freely. Moving weights. Editing a line's text. Hiding the "usual" lines. Changes to Today beyond one tap target.

**Would make it a failure.** A line with no source. A removed line that still shapes an insight or a Pause question. A score that flickers. A habit used before it was confirmed.

**Time.** The feature freeze is Sun 6 Dec 12:00 (Márk, 5 Dec). The timeline in `docs/MVP.md` still says 08:00.

## Approaches

| Question | Options | Picked |
| --- | --- | --- |
| Where the profile lives | **A. Computed on read** from `noticed_habits`, `patterns`, `purchase_context`, `purchase_reflections` and the purchase summary. **B. A profile table** the server keeps in sync | **A** (my call). B needs a schema push before the demo and a sync job for five sources |
| What "that's not me" does | **A. Uses each fact's own off state. B. A table of hidden lines** read by every consumer | **A** (Márk) |
| How an answer reaches the score | **A. A default answer:** a "Fine for me" pattern answers "treat, on purpose" for its purchases. **B. The costs go, no bonus** (a new case in the engine). **C. Weights move per user.** **D. Mark the purchases listed in the pattern's stored evidence** | **A** (Márk). C breaks predictable scoring. D would make scores flicker: evidence only covers the detector's last 42 days and is as fresh as the last visit to Patterns |
| Finding habits after onboarding | **A. When the app opens**, if enough new purchases arrived, at most once a day. **B. A server timer. C. On every review load** | **A** (my call). The server has no scheduler, and C puts a model call in the busiest request |
| Asking about a new habit | **A. A Moosa line over dotwire** on Today's card, opening the profile. **B. A card in the Ask Moosa thread** with #146's protocol. **C. Only on the profile screen** | **A** (my call, on Márk's dotwire preference). B ties this branch to #146. C would not be seen |

## Proposed design

### What the user sees

Settings gets one row, "What Moosa knows about you", with a count ("6 things, 1 new"). It opens a full glass page like the other Settings pages:

```
What Moosa knows about you
Each line says where it came from.

NEW: IS THIS YOU?
  Fridays are your biggest bar night.
  5 of the last 6 Fridays
  [ Yes, that's me ]  [ Not quite ]

YOU CONFIRMED
  Sundays are your biggest food delivery day.
  9 of the last 12 Sundays
  Noticed in your purchases. You said yes.
  Used in your daily insight, Ask Moosa and the Pause question.
                                                   That's not me

YOUR ANSWERS
  Food delivery on days before a deadline is fine for you.
  4 of your last 5
  Your answer about this pattern.
  Counts as a treat on purpose in your score. Moosa doesn't nudge about it.
                                                   That's not me
  When Moosa asked what was behind a purchase, you most often said it was planned.
  5 of 8 answers
  Your answers on Today, on a purchase and in chat.

AT CHECKOUT
  You left it 2 of 5 times.
  Latest reason: "need it for class"
  MoosPause.                                       Your pauses ›

YOUR USUAL
  Your usual month is about 142 000 Ft, not counting rent and bills.
  Fridays are your biggest day, about 7 400 Ft.
  Most goes to food delivery (23%).
  From 42 days of purchases.
  Your score compares each day with this, not with other people.
```

And on Today, when Moosa finds something new:

```
● Moosa · just now
I noticed something: Fridays are your biggest bar night. Is that you?
5 of the last 6 Fridays                                  (tap opens the profile)
```

### The read: `GET /api/profile/knows`

Route in `apps/api/src/routes/profile.ts`; shapes in a new `packages/shared/src/knows.ts`, re-exported from `index.ts`.

```ts
export const knowsLineSchema = z.object({
  id: z.string().min(1),                       // "habit:<uuid>", "pattern:<uuid>", "answers", "pauses", "usual:month" …
  kind: z.enum(["habit", "pattern", "answers", "pauses", "usual"]),
  text: z.string().min(1).max(200),
  evidence: z.string().max(120).nullable(),
  source: z.string().min(1).max(120),          // where it came from
  effect: z.string().max(160).nullable(),      // what Moosa does with it
  remove: z.object({ type: z.enum(["habit", "pattern"]), id: idSchema }).nullable(),
  link: z.enum(["pauses", "patterns"]).nullable(),
});
export const knowsResponseSchema = z.object({
  lines: z.array(knowsLineSchema),
  asking: z.array(noticedHabitSchema),         // noticed, not answered yet
});
```

`buildKnows(input)` in a new `apps/api/src/lib/knows.ts` is pure; `knowsFor(userId)` loads its five inputs side by side. No AI call. It reads stored rows only and never starts a habit build.

| Lines | From | Shown when | `text` | `evidence` | `source` | `effect` | Take back |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `habit`, one each | `noticed_habits`, answer `yes` | always | the row's text | the row's evidence | "Noticed in your purchases. You said yes." | "Used in your daily insight, Ask Moosa and the Pause question." | `remove: habit` |
| `pattern`, one each | `patterns`, verdict `fine`, `yes` or `tweak` | always | fine: "`<Category>` on `<label>` is fine for you." yes or tweak: "You want to change `<category>` on `<label>`." | active: "`<matched>` of your last `<of>`"; else null | "Your answer about this pattern." | fine: "Counts as a treat on purpose in your score. Moosa doesn't nudge about it." else null | `remove: pattern`, `link: patterns` |
| `answers` | `purchase_context` rows with a kind, last 90 days | 3 or more | "When Moosa asked what was behind a purchase, you most often said `<kind in words>`." | "`<n>` of `<total>` answers" | "Your answers on Today, on a purchase and in chat." | null | none: each answer is changed on its purchase |
| `pauses` | `purchase_reflections` | 1 or more | "You left it `<left>` of `<total>` times." | "Latest reason: “…”", cut to 80 | "MoosPause." | "Shown at your next Pause in the same kind of shop." | `link: pauses` |
| `usual:month`, `usual:weekday`, `usual:category` | `userSummary` (`lib/import/history.ts`) | past the learning stage | the three sentences in the sketch, from `usualMonthlyFlexible`, the highest `usualPerWeekday`, `topCategories[0]` | null | "From `<daysCovered>` days of purchases." | on the first only: "Your score compares each day with this, not with other people." | none: these are measured |

Order: habits, patterns, answers, pauses, usual. Category words come from `categoryWords`, amounts from `formatMoney`. The answer's words ("Planned it", "A treat, on purpose"…) exist only on the phone today (`CONTEXT_CHOICES` in `apps/mobile/lib/purchase-context-copy.ts`); they move to `packages/shared/src/purchase-context.ts` as one record the phone's list and the server both read. #146 needs the same record; the branch that lands second takes the other's.

### Taking a line back

- **Habit:** the existing `PUT /api/habits/noticed/:id` with `{ answer: "no" }`. `confirmedHabits` and `confirmedHabitRows` only read `yes`, and they are the single source for the review insight (`review/service.ts`), Ask Moosa's pack (`moosa/ask.ts`) and the Pause question (`routes/purchase-check.ts`), so all three stop at once. The review's fingerprint holds the confirmed habit ids, so the insight is worded again.
- **Pattern:** a new `DELETE /api/patterns/:id/verdict` sets the verdict to `none` (`PatternStore.setVerdict` already accepts it): 204, or 404 for a pattern that is not the user's. The pattern shows as unanswered on the Patterns tab again, nudges may mention it again, and the score rule below stops applying. A goal made from a "yes" stays: it is a goal.
- After either, and after `POST /api/patterns/:id/verdict`, the server calls `refreshLater(userId)`, so Today reloads the review over dotwire.

The phone asks once before removing a habit ("Moosa will stop using this and won't suggest it again."), because a "no" is kept for good.

### Staying current (`apps/api/src/lib/habits/renotice.ts`, new)

`noticeOnOpen(userId)` is called in `GET /api/chat/token` next to `nudgeOnOpen`, in the background.

1. At most one check per user in 24 hours, kept in memory like `nudgeOnOpen`'s cooldown. A server restart allows one more check; that is harmless.
2. Due only when no unanswered habit is waiting, and either the user has no stored habits and enough history, or at least 10 purchases are dated after the newest stored habit was created. A refresh deletes and rebuilds the unanswered rows, so never running one while a question is open keeps the habit the line names, and its id, until it is answered.
3. It runs the existing build: `noticedHabitsFor(userId)` for the first, `{ refresh: true }` after. The AI switch is respected inside, as today.
4. A habit is new when it is unanswered and its `factKey` was not stored before the run. For the first new one it sends one Moosa line into the user's inbox room through dotwire: `{ v: 1, id: <habit id>, kind: "noticed", body: "I noticed something: <text> Is that you?", goalWords: null, evidence, createdAt }`. No row in `moosa_messages`, no push.

Two changes make this possible:

- `apps/api/src/lib/habits/store.ts`: today a refresh has room for `4 − answered` habits, so nothing new is found once four are answered. A refresh gets room for `NOTICED_HABIT_LIMITS.refreshItems = 2` whatever was answered; the first build keeps 4. A new `habitRows(userId)` returns every row with its `factKey`, for the profile and the re-check. `shown()` and the onboarding response keep their cap of 4.
- `packages/shared/src/moosa.ts`: `moosaKindSchema` gains `"noticed"`.

Unanswered habits are never used anywhere (unchanged), so "ask before using" holds by construction. They are answered on the profile screen with the onboarding card (`components/onboarding/HabitCard.tsx`) and the existing `PUT`.

The line's life on Today (**my call**):

- Today's card shows the newest Moosa message, whatever its kind. The habit question follows that rule: a later nudge or purchase line replaces it, and it can replace a nudge sent at the same app open. It is never lost: it waits under "New" on the profile, and the Settings row says "1 new".
- When the habit is answered, the server takes the line back: `PUT /api/habits/noticed/:id` reads the last 50 inbox messages, as `refreshLater` does, and redacts the `noticed` message whose `id` is that habit's. The card on Today then falls back to the message before it.

### The scoring rule

To go into `docs/SCORE.md` before the code, as a section "What Moosa learned (#144)":

> **Fine for me.** When you mark a pattern "Fine for me", you have answered "A treat, on purpose" in advance for that pattern's purchases: the same category in the same situation. The off-goal and late-night costs go, the purchase earns the planned +6, a goal's cost is softened by its share, and Moosa does not ask about it. Your own answer on a purchase always wins. A purchase made after a Pause is scored as a Pause. The rule reaches as far as the goal a "Yes" would create: a long-weekday pattern covers that weekday, a deadline pattern the two days before a deadline, a time-of-day pattern that time on any day, and a long-gap pattern every day. It applies to your history too, so earlier days and your baseline are scored the same way. Taking the answer back in "What Moosa knows about you" undoes it. The weights do not move. A confirmed habit changes no points: your usual for a weekday already rises with a habit, because it is the median of your own days.

**Next to #145.** Péter's decisions on #145 (5 Dec, about 18:00) add a second answer given in advance: when Clef is fairly sure a purchase was about getting through a hard day, it counts as "Rough day" without a tap, and "the user's own answer always wins". Both rules feed the same place. The order proposed here, to be agreed with Péter:

1. the user's answer on the purchase (a tap, a note, a chat card);
2. a pattern the user marked "Fine for me" (this rule): it is the user's own standing answer;
3. Moosa's hard-day guess (#145).

So #145 should not ask Clef about, or override, a purchase this rule covers; `fineKinds` below is exported for that. This rule is built last in the plan, and its task starts by checking what #145 has put on `main`. The two branches edit the same files (`review/load.ts`, `score/choices.ts`, `score/days.ts`, `score/types.ts`, `docs/SCORE.md`), so the edits here are kept to a few lines each.

How it is built:

1. `apps/api/src/lib/patterns/swap-draft.ts`, new: `swapDraft` moves here from `patterns/service.ts`, which re-exports it. (The review loader needs it, and `service.ts` imports the review loader.)
2. `apps/api/src/lib/review/load.ts`: `loadRawWindow` also reads the user's patterns with verdict `fine` (`RawWindow.finePatterns?`: key, category, situation); `buildWindow` carries them (`ReviewWindow.fine`); `scoreInputFor` calls the step below and merges the result into `purchaseContext`, the user's stored kinds winning, and sets `fineLabels`.
3. `apps/api/src/lib/review/fine.ts`, new and pure: `fineKinds(input, fine)`. For each fine pattern it makes the swap goal a "Yes" would draft (`swapDraft`), runs the engine's own `prepare` with only those goals, with `purchaseContext` empty and **without `goalMatches`**, and takes `swapHits(day, goal).avoid` for every day. `goalMatches` must go: for a purchase listed there `matchGoals` uses only the listed goals, so a purchase with a stored AI decision would never match the made-up goal, and coverage would depend on which decisions happen to be stored. Result: `{ kinds: { [transactionId]: "treat" }, labels: { [transactionId]: "<situation label>" } }`. Skipped when the user has no fine pattern.
4. `apps/api/src/lib/score/types.ts`: `ScoreInput.fineLabels?: Record<string, string>`. `score/days.ts`: `Purchase.fine: string | null`. `score/choices.ts`, `purchaseEvents`: a planned-like purchase with `fine` set reads "Fine for you (`<label>`): food delivery (5 680 Ft)" instead of "A treat on purpose: …". No points change in the engine.

Because the default travels in `ScoreInput.purchaseContext`:

- the review cache recomputes by itself (the fingerprint changes), so `REVIEW_CACHE_VERSION` stays;
- "Before your score settles" does not ask about those purchases. Since PR #148 the day's three are ranked before any answer (`askSetFor`), so a fine purchase can hold one of the three places and counts as answered from the start: on the persona, 1 of 1 left becomes 0 of 1, and 2 of 2 becomes 1 of 2. That is kept (**my call**): it matches "answered in advance", and `score/ask.ts` is not touched;
- `dayAfterAnswer` gets the same numbers, since it uses the same `loadRawWindow`, `buildWindow` and `scoreInputFor`;
- the insight is told "treat" for those purchases, as for a tapped answer.

### The phone

- `apps/mobile/app/(app)/knows.tsx`, new, registered in `app/(app)/_layout.tsx` with `sheetOptions` like `settings`. Components in `apps/mobile/components/knows/`. Data and copy helpers in `apps/mobile/lib/knows.ts`: one query (`["knows"]`), the two take-back calls, the habit answer; sections are made from `kind` there, so they can be tested without a screen.
- `apps/mobile/app/(app)/settings.tsx`: one `GroupRow` in the first group, detail from the count.
- `apps/mobile/components/today/MoosaCard.tsx`: a message of kind `noticed` opens `/knows` instead of `/moosa`. Nothing else on Today changes.
- After a take-back or an answer the phone refetches `["knows"]`, the patterns and the review.

### When something fails

| What | Result |
| --- | --- |
| One of the five profile reads throws | that group is left out; the others are shown |
| The habit build gives nothing, or the AI is down | no line is sent; the next check is a day later |
| dotwire is down when a new habit is found | the habit is still stored and waits under "New" on the profile |
| A take-back for a line that is already gone | 404, the phone refetches and the line is not there |
| A fine pattern whose category has no purchases | no kinds, no change |

### Docs that change with the code

- `docs/SCORE.md`: the section above, before the engine edits; "Where AI does the work" gets no new row (this rule uses no AI).
- `docs/CONSENT.md`: habits are looked for again after onboarding, with the same data and the same switch. The profile page itself sends nothing to an AI service: it is put together on the server from rows already stored there (`docs/PRD.md` §6 said the profile is kept on the device; it is not). What reaches the AI is what reached it before: confirmed habits, under "Let the AI read your purchase details".
- `docs/FEATURES_LATER.md`: a routing log row.

### Build order

Each step works on its own.

1. **The profile and the screen** (the issue's "smallest version"): the read, the page, the Settings row, both take-backs. Acceptance 1 and 2.
2. **The scoring rule:** `docs/SCORE.md`, then `swap-draft.ts`, `fine.ts`, the loader, the three engine edits. Acceptance 3.
3. **Staying current:** `renotice.ts`, the store change, the `noticed` kind, the tap on Today's card.

**The demo persona is set up by hand, not by the seed** (**my call**). Reset to seed deletes patterns with their answers and keeps `noticed_habits` (`packages/db/src/seed/index.ts`), and it seeds no answers. So after a reset the profile shows the three "usual" lines until someone opens the app once (habits are built and one is asked about), confirms a habit or two and answers the pattern. This belongs on the demo checklist with the goal that is already saved by hand, together with the note that answering the pattern moves the persona's 33.

With #146 on `main` as well, "that Tuesday burger is fine for me" in chat sets the same verdict, so the profile and the score follow from the conversation. Neither branch needs the other.

### The plan must keep

- No stored copy of the profile.
- The user's own answer over any default.
- The default is computed by the engine's own matching, never from stored evidence ids.
- No weights or constants changed.
- Unanswered habits unused.

## Answers to the doc check on #144 (Máté, 5 Dec)

| Point | Answer in this design |
| --- | --- |
| 1. The freeze is Sun 08:00, not 12:00 | Márk says noon stands; the timeline in `docs/MVP.md` is the line to correct |
| 2. "No schema change" and "that's not me" disagree | No new table. Taking a line back uses the fact's own off state: a confirmed habit is set to "no", a pattern answer goes back to unanswered. Lines without such a state cannot be taken back; they say where they are edited |
| 3. What reaches the AI is not stated | The profile sends nothing new. Confirmed habits already go to Mistral for the insight, Ask Moosa and the Pause question, under the purchase-details switch; the habit re-check is the onboarding call again, under the same switch. `docs/CONSENT.md` is in "Docs that change", including that the profile lives on the server |
| 4. Which cost goes for "Fine for me" | The off-goal and late-night costs under Conscious choices go, the purchase earns the planned +6, and a goal's cost is softened by its share: exactly what "A treat, on purpose" does today |
| 5. "A habit confirmed many times raises what is expected" | Dropped as a rule: the weekday usual already rises with a habit. A confirmed habit changes no points |
| Not in the routing log | The plan's last task adds the row |

## Design validation

**Read** (on `main` at 44b83a5; `main` then moved to 4c947af with PR #148 in, and `score/ask.ts`, `review/settle.ts` and `review/after-answer.ts` were read again there): `lib/habits/{store,phrase,facts,claims}.ts`, `routes/{habits,profile,patterns,chat,purchase-check}.ts`, `lib/patterns/{service,store,detect,types}.ts`, `lib/score/{types,days,choices,goals,rhythm,baseline,calibrate,composite,constants,ask}.ts`, `lib/review/{load,service,settle,insight}.ts`, `lib/import/{history,summary}.ts`, `lib/pause/store.ts`, `lib/moosa/{now,open,push,speak,refresh}.ts`, the tables in `packages/db/src/tables/`, the phone's `settings.tsx`, `components/today/MoosaCard.tsx`, `components/onboarding/HabitCard.tsx`, `lib/moosa.ts`, and PR #148's `score/ask.ts`, `review/settle.ts` and `review/after-answer.ts`.

**Ran:**

- `pnpm exec tsx --test test/patterns/swap-draft.test.ts test/score/purchase-context.test.ts test/score/persona.test.ts test/moosa/ask.test.ts test/goal-chat.test.ts` in `apps/api`: 56 pass on 44b83a5; 69 pass on 4c947af with `test/review/settle.test.ts` and `test/purchase-context-routes.test.ts` added. `swap-draft.test.ts` already proves the mechanism step 3 reuses: a drafted swap goal, put through `prepare` and `swapHits`, counts the purchases its words name.
- A probe of the rule on the score test persona (`test/score/persona.ts`), with "delivery on days before a deadline" marked fine and `fineKinds` written as described:

| Day | Score | Conscious choices | Left to ask, of the day's set | Note |
| --- | --- | --- | --- | --- |
| 25 Nov | 54 → 61 | 32 → 66 | 1 of 1 → 0 of 1 | the late delivery stops counting |
| 18 Nov | 43 → 50 | 16 → 50 | 2 of 2 → 1 of 2 | the other purchase is still asked about |
| 2 Dec | 57 → 56 | 52 → 52 | 0 → 0 | that delivery came after a Pause, so it is not covered; the one point is the baseline moving because earlier days improved |

  Scores are from 44b83a5; the ask counts were taken again on 4c947af with `askStateFor`. The probe's `fineKinds` already ran without `goalMatches`.

  The probe also showed the reason reads "A treat on purpose: food delivery (5 680 Ft)" without the wording edit, which is why step 4 exists.

- **Live, against Mistral** (5 Dec, after the API came back), `noticeHabits` on the seed persona's 120 invented purchases (`packages/db/src/seed/persona.ts`):
  - 14 rule facts; with the AI on, four habits came back in 1.3 s, for example "Thursdays are your biggest food delivery day." (3 of 4 food delivery purchases) and "Saturdays are your biggest bars day." (11 of 13).
  - Asked again with two of them passed as already answered (`exclude`), it returned different ones (Tuesdays and fast food, a regular coffee place) and none of the answered two. This is the call "Staying current" makes.
  - `buildSummary` on the same purchases gives a usual month, a biggest weekday (Saturday) and a top category (groceries, 32%), stage full. So the persona has the three "usual" lines and at least four habits to confirm: acceptance 1 is reachable before any pattern is answered.

**Traced, and what follows:**

- `confirmedHabits` / `confirmedHabitRows` have exactly three consumers (review, Ask Moosa, Pause), all filtered on `yes`: taking a habit back needs no consumer change.
- `fineCategoriesOf` (nudges, the Patterns list) reads `verdict === "fine"`: resetting to `none` restores both.
- `noticedHabitsFor`'s room is `maxItems − answered`, so it finds nothing after four answers: the reason for `refreshItems`.
- Nothing on the phone calls `?refresh=true` today, so changing what a refresh has room for breaks no caller.
- `patterns/service.ts` imports `review/load.ts`; the loader importing `swapDraft` from it would be a cycle: the reason for `swap-draft.ts`.
- The patterns `fingerprint` hashes every entry of `RawWindow`. With `finePatterns` added, a verdict change triggers one extra detection run. Harmless.
- `Today`'s card renders any `moosaMessageSchema` message and `moosaPostSend` pushes only `nudge`, so a `noticed` line shows on Today with no push and no other change.

- **From Márton's integration check on `main` 4c947af (5 Dec, keyless, comment on #18):** on a persona reset the same morning with the goal "limit, delivery, 10 000 Ft a week", Sun 6 Dec shows yesterday at 33 and asks about a late Wolt purchase; answering planned, needed or treat moves it to 47. The persona's patterns include "delivery on deadline days, 4 of 4". Expected, not yet run: marking that pattern fine gives the same 47 without a tap on the purchase.

**Not verified:** the re-check end to end (trigger, stored rows, the dotwire line, Today's card); the screen on a phone; the persona's score on the demo day with a pattern marked fine (the 33 on Sun 6 Dec can move if the persona's pattern is answered: tell Márton).

## Interaction and verification handoff

| Surface / source symbol | Current expectation | Intended behavior / contract | Consumer updates | Check and expected result | Evidence / still unverified |
| --- | --- | --- | --- | --- | --- |
| `GET /api/profile/knows`, `buildKnows` in `lib/knows.ts` (new) | none | lines and `asking` as in the table; pure builder | `apps/mobile/lib/knows.ts` | unit tests per line kind: shown and hidden thresholds (2 answers → no line, 3 → line), texts, `remove` and `link`; route: 401 signed out, 200 with the schema | new |
| `PUT /api/habits/noticed/:id` → `answerHabit` | sets the answer | unchanged, plus `refreshLater` | onboarding (`lib/onboarding/api.ts`) is unaffected by an extra refresh message | answer `no` on a confirmed habit: it leaves `confirmedHabits`; a faked insight call no longer gets it; the Pause route's `knownHabits` is without it; answering a habit that was announced redacts its `noticed` message (faked dotwire) | read; the three consumers traced |
| `DELETE /api/patterns/:id/verdict` (new), `PatternStore.setVerdict` | verdict set by `POST` only, to yes, tweak or fine | sets `none`; 204; 404 for another user's or unknown id | Patterns tab refetch; `fineCategories` (nudges); the score rule | after delete: `GET /api/patterns` lists it again; `fineCategories` no longer has its category; `test/patterns/routes.test.ts` green | read |
| `noticedHabitsFor`, `shown`, `habitRows` (new) in `lib/habits/store.ts` | refresh room is `4 − answered`; response capped at 4 | refresh room is 2 regardless; first build and the response cap unchanged | `routes/habits.ts`; onboarding | 4 answered + refresh with a faked asker → up to 2 new unanswered rows; first build still at most 4; `test/habits.test.ts` green | read |
| `noticeOnOpen` in `lib/habits/renotice.ts` (new), called in `routes/chat.ts` `/token` | none | once a day per user; due rule; one `noticed` line for the first new fact | `MoosaCard` on Today | unit tests with faked deps: not due → nothing; an unanswered habit waiting → no refresh; due, no new fact → nothing sent; new fact → one message with the habit's text and evidence; second call inside 24 h → nothing | new; live build unverified |
| `moosaKindSchema` in `packages/shared/src/moosa.ts` | pause, purchase, nudge | adds `noticed` | `apps/mobile/lib/inbox.ts` shows it as a Moosa line in the Ask Moosa thread (no change needed); `moosaPostSend` ignores it; `speak.ts` has its own `Kind` type and never sends it | `apps/mobile/test/inbox.test.ts`: a `noticed` message becomes a thread item; `test/moosa/push.test.ts` green | read |
| `swapDraft` → `lib/patterns/swap-draft.ts` | exported from `service.ts` | same function, re-exported from `service.ts` | `test/patterns/swap-draft.test.ts`, `test/patterns/service.test.ts`, the `verdict` method | both test files green unchanged | 56 baseline tests pass |
| `loadRawWindow`, `buildWindow`, `scoreInputFor` in `lib/review/load.ts`; `fineKinds` in `lib/review/fine.ts` (new) | `purchaseContext` holds the user's kinds | plus `treat` for a fine pattern's purchases without a user kind; `fineLabels` set | `getDailyReview`, `getReviewDays`, `getReviewRange`; the patterns service (`loadRaw`); PR #148's `dayAfterAnswer`; `test/review/load.test.ts` builds `RawWindow` by hand, so the new field is optional | tests: fine deadline-delivery → that purchase gets `treat`; the same with an AI goal decision stored for that purchase → still `treat`; the user's `impulse` on it wins; a paused purchase is untouched; no fine patterns → input identical to before (same fingerprint) | probe: 54 → 61 on the persona, asks 1 → 0 |
| `purchaseEvents` in `lib/score/choices.ts`, `Purchase` in `score/days.ts`, `ScoreInput` in `score/types.ts` | planned-like reason "A treat on purpose: …" | with `fineLabels[id]`: "Fine for you (`<label>`): …"; points unchanged | `askSetFor` / `askStateFor` (a fine purchase keeps its place in the set and counts as answered), `settleState`, `dayKinds`, the insight input | `test/score/purchase-context.test.ts`: same value as `treat`, new reason text; "every mix stays between floor and ceiling" still passes | probe showed the old wording; Péter's #145 edits the same files: keep the diff to these lines |
| `apps/mobile/app/(app)/knows.tsx` (new), `settings.tsx`, `components/today/MoosaCard.tsx` | no profile page; the card opens Ask Moosa | page, row, and `noticed` opens `/knows` | `app/(app)/_layout.tsx` registers the screen | `apps/mobile/test/knows.test.ts` for grouping and counts; on a simulator: open the page for the persona, see three or more lines with sources, take one back, see it gone and Today reload | unverified until run |
| `docs/SCORE.md` | no rule from answers | the "What Moosa learned" section, before the engine edits | Péter (owner) agreed in person on 5 Dec; no issue needed | the doc states the rule the test asserts | to do with the build |
