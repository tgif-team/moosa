# The Moosa score

How the daily money score works. This is the design for issues #9 (engine) and #10 (daily review). It replaces PRD §7.5 where they differ.

**In one line:** every morning you get a 0–100 score for yesterday, measured against your own normal, with the reasons shown, and it keeps adapting as Moosa learns you.

## Principles (and where they come from)

| Principle | Seen at |
|---|---|
| Compare you with your own baseline, never with other people | WHOOP, Oura, Garmin, Fitbit, Apple |
| A short window against a longer one (7 days vs 28, growing to 90) | Garmin HRV status, Fitbit and Apple load |
| No score until there is enough data; say so honestly | WHOOP (4 days greyed), Fitbit and Apple (7 nights), Oura (2 weeks), Garmin (3 weeks) |
| A few named contributors you can tap, so the number explains itself | Oura contributors, Garmin Training Readiness |
| One lead signal; the others matter most when they disagree with it | WHOOP (HRV leads Recovery) |
| A typical day lands in yellow; green is earned | WHOOP (member average about 58%) |
| Low scores are information with causes and one next step | WHOOP, Garmin wording |
| Judge spending against your own usual, not against income | Copilot, Pocket Clear |
| Spending less than usual is neutral, not a reward (no gaming by not spending) | Known failure mode of finance scores |
| Planned exceptions (a trip, a birthday) are not punished | Oura Rest Mode |
| Only mention events and purchases that are really in the data | Garmin's invented-event complaints |

Research notes with sources are in the session reports; none of these companies publish exact formulas, so the numbers below are our own choices.

## The score

Four contributors, each 0–100, each shown as a bar with a one-line reason.

| Contributor | Weight | What it measures | Compared with |
|---|---|---|---|
| **Goals** (lead) | 40% | Pace toward each active goal for the week or month; swaps followed; purchases inside a goal's "avoid" | The goal you set |
| **Spending rhythm** | 25% | Yesterday's flexible spending (rent and fixed bills excluded) | Your own usual for that weekday |
| **Conscious choices** | 20% | Pause reflections (leaving it, or continuing with a reason), what you said was behind a purchase (purchase context, below), late-night impulse buys | Your own recent habits |
| **Day fit** | 15% | How spending held up given the day you had (long day, deadline, training) | Your own pattern on similar days |

Rules that keep it fair:

- **Spending rhythm has a dead zone.** Within ±20% of your usual is neutral. Above it lowers the bar gradually. Below it never scores higher than "a little better than usual".
- **A contributor with no data that day is left out** and its weight is shared among the others. A day with nothing relevant scores as a typical day, not a perfect one.
- **Planned exceptions.** A calendar event that explains spending (trip, birthday, night out you planned) raises that day's expected spend. A trip you add in Moosa (#269) does the same for each of its days, without a calendar: each day expects its share of the trip's forecast on top of the usual, and the baseline leaves those days out. A calendar exception on the same day wins.
- **A conscious choice softens an off-goal purchase.** Continuing after a Pause with a written reason costs half as much as the same purchase made on impulse. Leaving it is a clear plus.
- **Personal calibration.** The weighted result is shifted so that your own typical day over the last 28 days lands at 60. As your habits improve, your baseline moves with you, so the same day scores lower later: the score keeps asking a little more, the way strain does as you get fitter.

## Tiers

| Score | Colour | Label | Wording |
|---|---|---|---|
| 67–100 | Green | In rhythm | What went well, so it can be repeated |
| 40–66 | Yellow | Steady | A normal day; one thing that would lift it |
| 0–39 | Red | Off rhythm | The likely causes, and one small step. Information, never a verdict |

## Learning period

| Stage | When | What you see |
|---|---|---|
| Learning | Until 7 days with data and at least 10 purchases | No score. "Learning you, day 3 of 7", what Moosa has noticed so far, a 20-second daily check-in |
| Early | Day 8 to day 27 | A score marked "early", because the baseline is still forming |
| Full | From day 28 | The full score; the baseline window keeps rolling and grows to 90 days |

Missing days do not count toward the learning days. The demo persona has six weeks of history, so it is in the Full stage.

**Head start.** A user who imports their spending history (bank CSV) during onboarding does not wait: imported days count as learning days, and four weeks or more of history starts them in the Full stage. Connecting a calendar and listing regular activities gives the day context from the start.

## Daily review (issue #10)

One response for the Today screen:

1. **Score, tier and stage.**
2. **Contributors** with their reasons, each linked to the purchases behind it.
3. **Insight**: one or two sentences on what shaped the day, plus one small "try tomorrow".
4. **Goal check-in**: for each weekly or monthly goal, where you are against an even pace, and how yesterday moved it ("yesterday used 22% of this week's delivery room").
5. **Today's room**: what is left of the goal for the period divided by the days left. The morning number to act on.

## Where AI does the work

| Job | How |
|---|---|
| The numbers | Plain, tested maths. Every point can be explained, and the demo cannot hallucinate a score |
| Whether a demanding day explains a purchase (#145) | The decision model answers one yes/no question per qualifying purchase. Rules still compute the score: the AI decides only whether that purchase gets the same treatment as a "Rough day" answer, and your own answer always wins (see "Hard-day purchases") |
| Deciding what counts toward a goal ("junk food", "things I don't need") | Rules for the clear cases; AI reads unclear purchases and the goal's own words (see below) |
| Spotting planned exceptions from calendar titles | A keyword list, then AI for the titles it misses (see below) |
| The insight and the "try tomorrow" | AI, written only from the computed breakdown |
| Linking habits to the score ("on gym days you score 9 points higher") | Statistics over your history, shown only after at least 5 days with and 5 days without the habit, worded as "tends to", never as cause. Later feature |

## AI goal matching and AI exception days (#65)

Both run while the review loads (`apps/api/src/lib/review/ai-decide.ts`) and are awaited: functionality first, a speed pass later. Each is at most **one** Mistral call per review load, with the client's own 10-second budget, and the two run side by side. With no `MISTRAL_API_KEY`, or when a call fails, the rules decide.

**Goal matching** follows "Let the AI read your purchase details". Off: the phrase rules (`score/match.ts`) decide everything and stored AI decisions are ignored.

- The rules always decide a **clear** pair: the purchase's category is the goal's, or a known brand names it (Burger King against "junk food").
- A purchase–goal pair is **unclear**, and goes to the AI, when it is not clear and one of these holds (`goal-ai.ts`, `isCandidate`):
  1. the rules matched only on one of the goal's own words in the merchant name;
  2. the purchase has no known category (none, "other", or not one of the app's categories such as the presets or "canteen", and no known brand);
  3. the goal's words name no known category ("sugary snacks", "impulse buys");
  4. the purchase's category is a close neighbour of the goal's: fast food, delivery and restaurants; restaurants with bars or coffee; bars, entertainment and shopping; a canteen with restaurants or fast food. A canteen is never a neighbour of delivery, and the AI is told that a canteen or a meal eaten at the place is not delivery (#185).
- Never sent: fixed costs (rent, bills), savings goals, pairs already decided for the goal's current words. At most 60 purchases per call, newest first; the rest are asked on a later load.
- The AI gets the goal's type and words and, per purchase, the merchant name (or the statement text with every word holding a digit removed), the category and the goals to decide. No amounts, dates or ids. It returns, per purchase and goal, whether it counts and, for a swap, the side (avoid or prefer).
- Its answer is checked strictly: a purchase is taken only when every goal asked for it has exactly one valid answer. Otherwise that purchase stays with the rules, is not stored, and is asked again next time.
- The engine gets the result through `ScoreInput.goalMatches`. A purchase listed there keeps the rules' answer for the goals the AI did not decide.
- A stored decision is used only while its pair is still unclear. When the rules have since become sure of a pair (#185: canteen purchases against a delivery goal), the rules' answer wins, so a wrong first answer does not stay for good.

**Exception days** follow "Let the AI read your calendar" (on by default, chosen when connecting a calendar, changeable in Settings). Off: the keyword list only (`exceptions.ts`). On: the keyword list still runs first; the distinct titles it misses, except Moodle deadlines, go to the AI (titles only, no times or dates, at most 80 per call), which names a kind (birthday, party, trip, concert, wedding, celebration) or none. "Anna's 21st" becomes a birthday. The score's label stays the kind, never the title.

**Stored decisions, so a score never flickers:**

| Table | Key | Kept |
| --- | --- | --- |
| `goal_match_decisions` | purchase, goal, hash of the goal's words | counts, side. Editing the goal's words decides again |
| `calendar_event_kinds` | calendar event, hash of its title | the kind (or `none`). A sync of the phone's calendar or a link keeps the ids of events that did not change (#276); a moved event gets a new id and reuses the decision by its title's hash. Rows for events that no longer exist are deleted on the next review load |

A stored decision is reused even without a key, so the score does not move when the key goes away. Only undecided items are sent. `REVIEW_CACHE_VERSION` was `review-v6` here (readable category words and app-style amounts in the reasons; before that `review-v5`, after merging purchase context).

Not yet seen: the real Mistral model answering these two prompts.

## What check-ins do

Your daily check-in (mood, how the day was) does not move the score directly; it is context for the insight and for the habit links. The exception is purchase context (below), which counts under Conscious choices.

**The morning check-in (#66)** asks how yesterday felt: a five-step scale (rough, low, okay, good, great), up to three tags (tired, stressed, rushed, busy, social, calm, focused, special) and an optional sentence. It is stored per Budapest calendar day. The card always asks about the calendar "Yesterday", whatever the hour: a check-in at 00:30 belongs to the day that just ended. The score never reads it (a test in `apps/api/test/checkin-routes.test.ts` proves the score is identical with and without one). The feel and tags are part of the review's cache key, so saving one rewrites that day's insight: the AI is asked to reflect the day in the user's words and never to link the feel to spending, and without the AI the engine's insight opens with "You called it a rough day: tired and stressed." The sentence never goes to the AI.

## Purchase context (#65)

Before a day's score settles, Moosa asks about the purchases that pulled it down. The user answers with one tap and, if they like, a few words.

**Which purchases: at most three per day in all** (decided in #102). A day's ask set is its purchases that Conscious choices penalised (off-goal, late-night impulse), leaving out purchases made after a Pause, ranked by their cost *before any answer* (off-goal and late-night together 28 points, off-goal 16, late-night 12; then the larger amount, then the earlier, then the id), and cut at three. Answers never change the set: an answered purchase stays in it and counts toward the three, so answering one never brings in a fourth. Purchases outside the set are never asked about and keep their cost (they can still be answered from the transaction screen). The review returns the set's unanswered purchases, in rank order, as `askAbout`, with `askTotal` (the set's size, 0–3) and `askLeft` (unanswered in it, always `askAbout.length`) so the card can draw a true progress bar. Each item's `reason` is the primary one (`off_goal` when both hold); `reasons` lists every reason that holds (`["off_goal", "late_night"]`).

**The answers and their points.** Code decides the points from the kind; the AI never sets points. (A hard-day decision, #145 below, can only give an unanswered purchase the same treatment as `rough_day`; code still sets the points, and a kind you pick replaces it.)

| Answer | Kind | What it does to that purchase |
|---|---|---|
| Planned it | `planned` | The off-goal (−16) and late-night (−12) costs go, +6, counts as a conscious choice (a goal's cost is halved by its share) |
| Needed it | `needed` | Same as planned |
| A treat, on purpose | `treat` | Same as planned |
| Rough day | `rough_day` | The off-goal and late-night costs are halved (−8, −6); no +6; not a conscious choice |
| Just wanted it | `impulse` | No change. Being honest is never punished, and never rewarded with points |

Context can only soften: Conscious choices never ends up lower than the day with no answers, and never higher than the day where every answered purchase counted as planned. A note alone moves no points.

**A note alone.** With "Let the AI read your purchase details" on, Mistral reads the note with the purchase (merchant, amount, category), the kinds of that day's calendar events (never titles) and the user's goals in their own words, and picks the closest kind (or "unclear"). Code checks the answer against the five kinds. With the setting off, no key, a timeout (5 s) or no clear answer, only the note is kept. A kind the user picked is never replaced by the AI.

**The 2-day window.** Purchases from today and yesterday (Europe/Budapest) take context from Today's card and the purchase screen, and Ask Moosa reaches today and the six days before; anything older has settled (400, "This purchase has settled. You can add context to purchases from today and yesterday."). A chat answer can be removed on the purchase screen for as long as chat could give it (#197). A chat answer on a day that has settled changes that day's score, and can move the scores of the following days slightly (usually by a point) through calibration; the day is not shown as "for now" again.

**"For now".** A day counts as settled once every purchase in its ask set is answered (a note alone counts), so after at most three answers, or once the day after it has fully passed. Until then the review says `provisional: true` and Today shows "for now" next to the number and the "Before your score settles" card. Once a day can no longer be asked about (learning, or the day after has passed) `askAbout` is empty and `askLeft` and `askTotal` are 0. This is worked out on every request, never cached.

**Insight.** With the AI setting on, the day's kinds (never the note) go to the model that words the insight: a rough day makes it gentle, an impulse answer is thanked for its honesty, never shamed.

**Storage and API.** Table `purchase_context` (one row per purchase, editable): kind (or none), note (at most 280 characters), source (`card`, `transaction` or `chat`), decided by (`user` or `ai`), created and updated. `PUT /api/transactions/:id/context {kind?, note?, source?}`, `DELETE` the same path, and `GET /api/transactions/:id` returns `purchaseContext` and `contextOpen`. An answer with a kind changes the review's fingerprint, so the cached review is recomputed. Each timeline row of the review carries `contextKind`: the saved kind, null when only a note was saved, absent when unanswered.

**The day comes back with the answer (#102).** PUT and DELETE answer `{ context, date, score, tier, provisional, askAbout, askLeft, askTotal }`: the purchase's day, worked out at once from stored data with the same maths as the review (`dayAfterAnswer`, `apps/api/src/lib/review/after-answer.ts`). It waits for no calendar refresh, no new AI goal matching or calendar classification (stored decisions only) and no insight, and writes no cache; the insight is rewritten on the next review load, as before. The next `GET /api/review` gives the same score unless that load first decides something new: an AI goal match or calendar title still undecided (a purchase that arrived since the last review load, or a model call that failed then), a calendar link refreshed with changed events, or a new purchase. A note-only answer with the AI setting on still waits for the note classifier (up to 5 s), because the kind it picks is what moves the score.

**Later.** Chat is live (#146): `source: "chat"` is written by "Ask Moosa" when the conversation learns what was behind a purchase. It writes into the same table through the same logic (`savePurchaseContext` in `apps/api/src/lib/purchase-context/service.ts`), with the same points, and may reach purchases from today and the six days before, while Today's card and the purchase screen keep the 2-day window. The check-in's mood (#66) is a future input to `rough_day`, for example to suggest that answer on a day the user said was hard.

## Shared purchases and own purposes (#234)

- **A shared purchase counts at your part.** Once you confirm that others paid part of a purchase (linked to the money they sent back, or as an amount when they paid in cash), it counts at your part everywhere the score reads amounts: the day's spending against your usual, goal check-ins and today's room, the week, the fast answer after a context tap, and so the baseline too. The budget, habits, patterns, the period view and Ask Moosa read the same part. The stored amount never changes (`yourPart` in `apps/api/src/lib/money/splits.ts` lowers it as it is read), because the bank sync, the statement import and the Pause match find duplicates by it.
- **Money paid back is not income.** The money in linked to a split is filed as "Paid back to you", which is never a regular income, so the budget leaves it out. Like all money in, it never moves the score.
- **A payment's own category wins.** A category set for one payment ("For this payment", or by telling Moosa) wins over your answer for that shop or person and over the rules and the AI, and is written onto the purchase, so the score reads it like any other category: with it the purchase counts toward a goal on that category, and a stored AI goal decision for the purchase is deleted when its category changes. "Saved / invested" and "Not spending" leave it out of the score like the bills.
- **An own category that is not a bill takes a wrongly flagged purchase back into the score.** It clears the purchase's bill flag; taking the own category back restores the earlier category and flag.

## What Moosa learned (#144)

**Fine for me.** When you mark a pattern "Fine for me", you have answered "A treat, on purpose" in advance for that pattern's purchases: the same category in the same situation. The off-goal and late-night costs go, the purchase earns the planned +6, a goal's cost is softened by its share, and Moosa does not ask about it. Your own answer on a purchase always wins. A purchase made after a Pause is scored as a Pause. The rule reaches as far as the goal a "Yes" would create: a long-weekday pattern covers that weekday, a deadline pattern the two days before a deadline, a time-of-day pattern that time on any day, and a long-gap pattern every day. **With a limit goal on the category (#182):** "Fine for me" counts its purchases as a treat only up to the goal's limit. Every purchase on the goal adds to the period's total (the week, day or month the goal names), oldest first; a covered purchase stays a treat only when the total including it is still within the limit. The purchase that takes the period over the limit, and every one after it, counts against the goal as before, and Moosa may ask about it. Whole purchases only: one that crosses the limit is not a treat at all. It applies to your history too, so earlier days and your baseline are scored the same way. Only the pattern you answered leaves the Patterns tab and Ask Moosa; other patterns of the same category (say, the same category late at night) stay, because the score covers only the one you answered (#197). Moosa's nudges still stay quiet about the whole category. Taking the answer back in "What Moosa knows about you" undoes it. The weights do not move. A confirmed habit changes no points: your usual for a weekday already rises with a habit, because it is the median of your own days.

When more than one answer exists for a purchase, the order is: your own answer, then a pattern marked "Fine for me", then any guess Moosa makes by itself (#183). So a purchase a "Fine for me" pattern covers never shows Moosa's "Rough day", and Moosa's hard-day guess does not change which purchases a pattern covers.

## Payments to people and guessed categories (#264)

A payment to a person is category "transfer" until the user says what it was. "transfer" is left out of the score, the totals and Moosa. A category the AI is not sure about (low confidence) counts as filled, so it takes part in the score, but the app shows it as Moosa's guess until the user confirms or changes it.

## Day load (#145)

How demanding a day was for **this** user, measured against their own recent days, never against a fixed line ("7 booked hours", "after 18:00"): someone who always works until 19:00 has a normal day when they work until 19:00. `dayLoad` in `apps/api/src/lib/score/day-load.ts` is pure and tested. It is Moosa's one idea of a hard day: the hard-day purchases and the care patterns below both read it (`hardEnough` and `hardDayKinds` in `score/hard-day.ts`), and nothing else does.

- **The day:** booked hours (timed calendar events starting that day, as `hoursBooked`), first start and last end (local time; an event past midnight belongs to the day it starts), number of events, a deadline due that day or the next, all-day events and a workout. All-day events book no hours. A workout is reported but adds no load, so "on gym days" stays a gym day, not an excuse.
- **Your usual:** the 28 days before, from the first day the calendar has anything. The same weekday when there are 3 or more; otherwise every busy day in the window. Fewer than 3 comparable days: facts only, no heaviness.
- **Heaviness 0–1:** each signal as a deviation from your median in units of your spread (IQR ÷ 1.349, at least 1 hour or 60 minutes), minus a half-unit dead zone, only heavier counting, capped at 4. `load = 0.45 · hours + 0.35 · later end + 0.20 · earlier start + 0.5 · deadline × (1 − how often your comparable days had one)`, `heaviness = 1 − e^(−load)`. A usual day is 0; finishing at 19:00 instead of a regular 16:30 is 0.5; far past your usual on every count approaches 1.
- **Confidence:** comparable days ÷ 4 (same weekday) or ÷ 10 (all busy days), at most 1.
- **Facts** for the reason line and the AI, never with event titles: "Booked until 19:00, 2½ hours later than you usually finish", "11½ hours booked, more than on 4 of your last 4 Tuesdays (usually 3 hours)".

## Hard-day purchases (#145)

A demanding day can explain a purchase that got you through it. Moosa judges that once per purchase, stores the answer, and the user's own answer always wins.

**Which purchases can be excused** (`apps/api/src/lib/score/hard-day.ts`, `getThrough`). Only purchases that cost points under Conscious choices (off-goal or late-night, not after a Pause), and of those only the ones that get you through a day: quick food (`fast_food`, `canteen`), coffee and snacks (`coffee`), delivery (`delivery`) and a taxi or ride (`transport`). Things you keep (shopping, entertainment, …), eating out, bars and groceries never qualify. Big spends never qualify either: more than 2× your own usual amount for that category (the median of your last 90 days, with 3 or more purchases in it). With fewer than 3 purchases in the category the cap is the larger of 6 000 Ft (25 in another currency) and half your usual day.

**When Moosa looks at all.** The day needs a day load with a heaviness of 0.2 or more and a confidence of 0.5 or more (3 same weekdays already give 0.75; without them, at least 5 busy days to compare with). A usual day, a day with no calendar, or too few days to compare: no excuse, nothing asked, nothing stored. There are no fixed hours anywhere: "late" and "long" always mean late and long for you.

**The question.** One yes/no question to the decision model (Clef, berget.ai, `decide()` in `apps/api/src/lib/decide.ts`): *"Was this purchase most likely about getting through a demanding day, rather than a free choice?"* It answers with a probability. The model gets:

- the day: heaviness, confidence and the day-load facts ("Booked until 19:00, 2½ hours later than you usually finish"); never event titles;
- the purchase: what kind of get-through purchase it is, its category, time of day (morning, afternoon, evening, night) and local time, and its amount against your usual for the category ("1.1× your usual"); the merchant name only with "Let the AI read your purchase details" on;
- your own past answers on purchases in similar situations (same category, a day whose heaviness was within 0.25 of this one), at most 8, newest first, as examples: category, time of day, heaviness and your answer ("Rough day", "Needed", "Just wanted it", "A treat", "Planned"). No merchants, no notes. This is how it learns you.

With "Let the AI read your calendar" off, nothing goes to the model (the facts come from your calendar) and the rule estimate below decides.

**The rule estimate (fallback).** With no `DECISION_API_KEY`, a failure, a timeout or the calendar setting off: `p = (2 · heaviness + your "Rough day" and "Needed" answers in similar situations) / (2 + all your answers in similar situations)`. So with no history it is the heaviness itself, and your own answers pull it toward what you usually say. It is stored too, marked `fallback`, so the score does not change between loads.

**What the probability does** (`HARD_DAY_EXCUSE_AT`, `HARD_DAY_ASK_AT` in `constants.ts`):

| p | What happens |
|---|---|
| 0.75 or more | Counted as if you had answered "Rough day": the off-goal and late-night costs are halved (the same `ROUGH_DAY_PENALTY_FACTOR`). The timeline row says so (`autoContext`), and the reason line names the day: "Unplanned fast food (2 400 Ft) against a goal, softened for a demanding day: Booked until 19:00, 2½ hours later than you usually finish". The purchase leaves the day's ask set: there is nothing to ask. |
| 0.4 to 0.75 | Unsure: it stays in the day's ask set (still three in all, ranked by cost before any answer, #102), and its `askAbout` item carries `suggest: "rough_day"` so the card can offer that answer first. |
| below 0.4 | Normal: the usual costs, and asked like any other penalised purchase. |

**Your answer wins.** A kind you pick (on the card or the transaction screen) replaces the AI's in the score, either way. A note alone keeps the AI's excuse. The ask set does not change when you answer, so answering never brings in a fourth purchase.

**A habit is not an excuse.** When fast food or delivery keeps coming on the same kind of hard day, it is a pattern, not a one-off (care patterns, below). A purchase that belongs to one of your hard-day patterns gets no automatic excuse and no "Rough day" suggestion: it costs and is asked about like any other penalised purchase, and the Patterns tab says so once, kindly, with a plan for those days. You can still answer "Rough day" yourself.

**Stored.** Table `hard_day_decisions`: one row per purchase with the probability, the heaviness and confidence it was decided on, and the source (`model` or `fallback`). First decision wins; only the decision is kept, never what the model was shown. `GET /api/review` decides the undecided penalised purchases of the reviewed days while it loads (one model call per purchase, side by side, each within `decide()`'s 5-second budget); the fast answer after a context tap (`dayAfterAnswer`) reads stored decisions only, so both give the same score. `REVIEW_CACHE_VERSION` is `review-v9` (#183 and #185; `review-v8` came after merging #154, which took `review-v7` for its own copy change, with #145).

## Care patterns: when a hard day keeps happening (#145)

The Patterns tab (`apps/api/src/lib/patterns/care.ts`) looks for convenience food (fast food, delivery) that the day explains, and words it with credit first and a better option for next time (a listed place near campus when one honestly fits, else a general idea).

**What counts as a hard day here: the same as for the score.** `defaultHardDays` reads each day's load and calls it hard only when `hardEnough` does (heaviness 0.2 or more, confidence 0.5 or more). Then `hardDayKinds` names it:

- **long**: the schedule alone (booked hours, a later end, an earlier start, without the deadline part) reaches a heaviness of 0.2 against your own usual days;
- **deadline**: the day load has a deadline due that day or the next.

No fixed hours anywhere. A long day that comes every week is your usual for that weekday, so it is not "long" here: only the first weeks of a calendar, before there are 3 same weekdays to compare with, can call it long.

**The groups.** Long days on one weekday ("long Thursdays"), deadline days, and long days in general, each with fast food and with delivery. A group is a pattern with at least 3 days and 60% of its days, at least 1.5× as common as on your other days, and a chance of 3% or less of being luck. At most 2 hard-day patterns and 1 training-day pattern. Pattern keys stay as before (`long_weekday:thu:delivery`, `deadline:delivery`, `long_day:fast_food`), so your answers on them carry over; `PATTERNS_VERSION` is `patterns-v6` (v6 adds each pattern's occasions, #204).

**A deadline is one case, not two (D1).** A deadline makes its own day and the day before "deadline" days, but the deadline group counts deadlines: the day and its eve are one case, and a purchase on either day (or both) makes it a hit (`deadlineCases`). A day that is itself due belongs to its own deadline, so back-to-back deadlines never share a day. The evidence lists one row per deadline, dated by its first purchase, and the words count deadlines: "Your last 4 deadlines all ended in food delivery." The score side is unchanged: each purchase is still judged on its own day, so a delivery on the eve can still be softened by the hard-day decision (unless it belongs to a deadline habit).

**How a habit stops the excuse** (`isRecurringHardDayHabit`, with `hardDayHabits` from the stored patterns). A purchase on a hard day belongs to a habit when you have a hard-day care pattern that is still detected, for the purchase's category and the day's kind: a "long Thursdays" pattern matches a long Thursday, "deadline days" a deadline day, "long days" any long day. Then the hard-day decision is ignored for that purchase (see "A habit is not an excuse" above).

- **"Fine for me" wins.** A category you marked "Fine for me" is never a habit, so a hard day may still explain it.
- **Both paths read the same habits.** `GET /api/review` and the fast answer after a context tap (`storedDecisions`) read the stored patterns the same way, so they give the same score. Habits are read only when a hard-day decision exists for the window.
- A pattern that is no longer detected stops counting at once.

**Not changed here.** The situational patterns ("long Tuesdays" as a plain pattern) and the nudges' similar days still use the older "5 or more class hours is a long day".

## Needs from other lanes

- **Shared contract (`packages/shared/src/score.ts`), additive:** stage (`learning | early | full`), learning progress, tier, the four contributors with value and reason, goal check-ins, today's room. Needs Márk's OK before it changes.
- **Today screen (#13):** learning state, four contributor bars, goal check-in, today's room.
- **Seed (#3):** fixed costs marked as such; at least 28 days so the persona is past the learning period.

## Later

Monday weekly report against your 3-week averages, a slower 14-day trend label that one bad day cannot move, habit links, and a monthly review.

## Saved money and saving goals

- **"Saved / invested" is left out of the score** like a person payment marked "Not spending" (both are fixed-cost categories, so they are not flexible spending): money moved to a vault or broker is neither a purchase nor a reward.
- **Saving goals show progress** ("On track" / "Behind") and never move the score. A goal whose saving is in another currency stays untracked.
- **"Don't remember" counts like "Other" in the score, habits and patterns:** a late-night "Don't remember" costs the same as a late-night "Other", and habit and pattern rules count neither. It names no goal's category, so a goal check never matches it by category.
