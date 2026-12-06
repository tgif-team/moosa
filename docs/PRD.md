# PRD — Moosa (working title)

**A finance app that learns _why_ you spend, and steps in before the decision, not after.**

|              |                                                      |
| ------------ | ---------------------------------------------------- |
| Status       | Draft v1.1, for hackathon build                      |
| Date         | 2026-12-04                                           |
| Platform     | iOS via Expo React Native; Chrome extension (MoosPause) |
| Demo persona | University student (use case, not the target market) |

> **Build scope lives elsewhere.** What we build first is in [MVP.md](MVP.md); everything after it is in [FEATURES_LATER.md](FEATURES_LATER.md). Where this PRD and MVP.md disagree, MVP.md wins.

---

## 1. Problem

Most bad spending isn't a budgeting failure. It's an **emotional or situational decision** made in the moment: tired, hungry, stressed, bored, celebrating. The same situations repeat, so the same decisions repeat.

Banking and budgeting apps show **what** you spent and in which category. None of them know **why**: what your day looked like, where you were, what you'd done before. Without the why, you can't learn from your own decisions, and nothing tells you when the same situation is coming around again.

**Example (the core scenario):**
School all day, back-to-back classes, no food purchase since morning. On the way home: Burger King. This happens most long school days. On days you went to the gym, it's worse for your goals, not better. Your bank app files this as "Restaurants – 3,490 Ft". It never connects it to the day that caused it.

## 2. The product in one paragraph

Moosa reads your bank's transaction notifications, places each purchase using location, and joins it with **context**: your calendar, Moodle, workouts, time of day, and what else happened that day. Over time it builds a private **profile** of you and finds **patterns**: situations that reliably lead to specific spending. You set **goals** in your own words. Moosa scores each day against those goals, explains every pattern with its evidence ("4 of your last 5 long Tuesdays"), and when a known pattern is about to happen it sends a **nudge before the decision** with a concrete nearby alternative that fits your goals: healthier on gym days, cheaper when you're over budget. Standard analytics (categories, trends, income vs. spend) exist but are secondary.

## 3. Why this wins (hackathon framing)

Official criteria (each judge scores 1–5 per criterion; weighted and averaged):

| Criterion                        | How Moosa scores                                                                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Demonstrated value (20%)**     | Judges watch a purchase become a contextualized transaction, see the score explain the day, and see Pause stop an impulse purchase at checkout.                               |
| **User experience (20%)**        | WHOOP-style: one daily score, tap to see what drove it, few screens, strong visual hierarchy. Calm, not naggy. Clear from first screen to payoff, works live.                   |
| **AI-native execution (20%)**    | Goals are set in natural language; the daily review and the checkout question are written from the user's own goals and context; the profile evolves over time.                 |
| **Scope: real vs fake (15%)**    | The core loop (goals, scoring, Pause) is real. Seeded transactions and context are mocks and are disclosed as such.                                                           |
| **Judgement & trade-offs (15%)** | Deterministic rules where predictability matters, AI for language. Seeded demo data over fragile notification reading. See §9.1, §12, §13.                                      |
| **Originality (10%)**            | The context layer. No finance app correlates spending with calendar, LMS, workouts and location to explain the _why_, or asks for a conscious reason before the purchase.       |

## 4. Users

- **Target market:** anyone whose spending is driven by habit and emotion more than lack of information. Young professionals, students, people with irregular schedules.
- **Demo persona:** a university student. Rich, structured context (timetable, Moodle deadlines, gym routine), tight budget, a very relatable "long day → fast food" loop.

## 5. Goals, non-goals, anti-goals

**Goals**

1. Find the situations behind repeated spending decisions and explain them with evidence.
2. Step in _before_ a known pattern repeats, with a concrete, nearby, goal-aligned alternative.
3. Let users set goals in their own words, and score each day against them.
4. Give a "the app knows me" moment within the first demo minute.

**Non-goals**

- Moving, investing or transferring money. Moosa never executes financial actions. ("Save toward" goals are tracked only.)
- Financial or investment advice.
- Replacing a bank app or doing full bookkeeping.
- Android, web, or multi-device sync (for the hackathon).
- Real-time price comparison across all merchants.

**Anti-goals: it fails if…**

- **It shames.** No guilt language, no red "you failed" screens. Spending that brings joy is legitimate; the user decides what's a problem.
- **It nags.** More than 2 nudges/day, or nudges that fire when the pattern isn't actually about to happen.
- **It becomes diet culture.** Food suggestions are about energy and goals ("something filling after training"), never calories, restriction or body talk.
- **It feels creepy.** Every inference shows its evidence; every data source has a visible reason and an off switch.
- **It's just another category chart app.** If the analytics screen is the most impressive thing, we built the wrong product.

## 6. Core concepts

| Concept              | Definition                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Transaction**      | A purchase or income event parsed from a bank notification: amount, currency, merchant string, timestamp, bank.                                                                                                                                                                                                                                                                                    |
| **Place**            | The merchant resolved to a real location and type, using notification text + device location at that moment + map search.                                                                                                                                                                                                                                                                          |
| **Context snapshot** | What was true when the transaction happened: calendar load that day (hours booked, last event end), Moodle deadlines in the next 48h, workout today (Y/N, type), hours since last food purchase, time of day, weekday, location type (campus / home / gym / other).                                                                                                                                |
| **Pattern**          | A recurring link: _situation features → spending outcome_. Example: `long_day ∧ no_food_since_morning ∧ leaving_campus → fast_food, ~3.5k Ft`. Has support (n of m occurrences), typical time window, typical cost, and a verdict (see below).                                                                                                                                                     |
| **Pattern verdict**  | **Unreviewed** (default): shown on the Patterns screen, no nudges, no score effect. **Problem**: the user tapped _Yes, help me_ on its proposal, **or** its outcome falls inside an existing goal's scope (a Limit's category/merchant, or a Swap's "avoid"). Only problem patterns create nudges and score penalties. **Fine**: the user tapped _This is fine for me_. Never nudged or penalized. |
| **Goal**             | A user intent in structured form. Three types only: **Limit**, **Swap**, **Save toward** (see §8.2). Always keeps the user's original words.                                                                                                                                                                                                                                                       |
| **Nudge**            | A proactive, location- and time-aware suggestion fired when a "problem" pattern's preconditions are met.                                                                                                                                                                                                                                                                                           |
| **Alternative**      | A nearby place that better fits the active goal (healthier, cheaper, or both), with distance and rough price.                                                                                                                                                                                                                                                                                      |
| **Daily score**      | 0–100: how aligned today's spending decisions were with the user's goals. Always comes with a breakdown.                                                                                                                                                                                                                                                                                           |
| **Profile**          | Everything learned: patterns, verdicts, goal history, typical rhythms. Stored on-device.                                                                                                                                                                                                                                                                                                           |

## 7. User experience

### 7.1 Screens (hackathon scope)

1. **Onboarding:** permissions → goal in your own words → goal cards → "learning" state.
2. **Today (home):** daily score ring, top 3 contributors, today's timeline of transactions with context chips.
3. **Transaction detail:** amount, place on a map, context chips ("6h of classes", "no food since 08:10", "after gym"), and the pattern it belongs to, if any.
4. **Patterns:** discovered patterns as cards with evidence and verdict buttons.
5. **Nudge:** an iOS notification plus an in-app card with the alternative.
6. **Weekly check-in:** score trend, goal outcomes, keep/adjust/drop.
7. **Analytics (secondary):** categories, income vs. spend, month trend.

### 7.2 Onboarding & goal setting

**Step 1: Permissions, each with a one-line reason.**

- Notifications → "to see your bank's purchase alerts. Nothing else is read."
- Location → "to know where you bought something and what's nearby."
- Calendar + Moodle (iCal URL) → "to understand what kind of day you had."
- Health (workouts only) → "to know when you trained."

Each can be skipped; features that depend on it degrade gracefully (§9.4).

**Step 2: "What do you want to change about how you spend?"** Free text or voice.

> "I waste money on junk food and I want to eat better on gym days."

**Step 3: Goal cards.** The LLM turns the text into 1–3 structured goals the user can edit, remove or confirm:

```
🔁 SWAP   On gym days → healthier food nearby
📉 LIMIT  Fast food ≤ 15,000 Ft / week
```

**Step 4: Learning state.** "I'll learn your rhythm for about a week before suggesting anything." Today screen shows transactions with context from day one; patterns and nudges unlock once there's enough evidence.

### 7.3 Discovered goals (the "it knows me" moment)

When an **unreviewed** pattern reaches enough support (i.e. it isn't covered by an existing goal), Moosa proposes it:

> "On long school days you skip food and buy Burger King on the way home: 4 of the last 5 times, ~11k Ft/week. Make this a goal?"
> **[Yes, help me]  [Tweak]  [This is fine for me]**

- _Yes_ → creates a Swap goal tied to that situation.
- _Tweak_ → opens the goal card editor prefilled.
- _This is fine for me_ → pattern marked "fine": it never generates nudges or score penalties, and the profile learns this category of spending is intentional for this user.

### 7.4 Nudges

- Fired when a **problem** pattern's preconditions are met **and** the user is approaching the pattern's typical time window or location (e.g. last class ends 17:30, no food purchase today → nudge at ~17:15).
- Content: one line of situation, one alternative, the user's own goal words.
  > "Long day and nothing eaten since morning. Bistro X is 4 min from campus, ~2,800 Ft, proper meal after training. (You said: _eat better on gym days_)"
- Max 2 per day. No nudge if the user already made an aligned choice.
- Outcome is tracked: followed (an aligned purchase within the window), ignored, or pattern happened anyway. This feeds the score and the profile.

### 7.5 Daily score

- One ring, 0–100, on the Today screen. Tap → breakdown as signed line items:

  ```
  +12  Took the healthier option after the gym
   +5  Food spend on pace for weekly limit
   −8  Impulse delivery at 23:40 (matches "late-night ordering")
  ```
- Computed only against the user's goals and "problem" patterns. "Fine" spending never lowers it.
- A day with no relevant events is neutral, not perfect, so the score can't be gamed by not spending.

### 7.6 Weekly check-in (Sunday)

Score trend for the week, each goal's outcome (held / slipped / no data), newly discovered patterns, and for each goal: keep / adjust / drop.

### 7.7 Pause (conscious checkout pause)

Impulse purchases online give a quick rush that isn't the thing you actually wanted. Pause puts a short, conscious moment in front of them. The Chrome extension that delivers it is called MoosPause.

- **Where:** a browser extension (Chrome first). When you click through to basket or payment on a shop, an overlay appears before the page continues.
- **The pause:** "Take a breath." One deep breath (a few seconds, cannot be skipped instantly).
- **The question:** the AI sees what you are buying and your goals, and asks the relevant thing.
  - Aligned with a goal (a fitness goal, buying protein): "Nice, this fits your goal. Is it within budget, and will you stick to the habit?"
  - Not aligned (fast food delivery, a new couch): "Is this something you want? Are you sure about this decision?"
- **The reason:** you write one sentence on why you want or need this. Then you choose: continue, or leave it.
- **What is stored:** the item, the question, your reason and your decision. Every reflection is saved to the context layer permanently: you can look it up later, it feeds the daily review and score, and it keeps building your profile so future questions get more personal.
- **Tone:** same rules as everywhere (§5 anti-goals). It never blocks a purchase and never shames; the decision is always yours.

### 7.8 Daily review

Each morning you review **yesterday**: a money-smartness score, what you spent, what your day looked like, your own inputs, and what you could try differently. Conscious and guilt-free, the way WHOOP reviews your sleep.

### 7.9 Visual direction

WHOOP as reference _for feel only_: dark UI, one dominant metric, high-contrast rings, generous spacing, very little text per screen. Our own visual identity; no copying of WHOOP's assets or layouts.

## 8. Functional requirements

Priorities: **P0** = must work in the demo. **P1** = should, if time. **P2** = post-hackathon.

### 8.1 Data ingestion & context layer

| ID  | Requirement                                                                                                                                                                                                                                                                                                                                     | Pri |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| D1  | Read bank purchase notifications and parse amount, currency, merchant, time. Support **2 banks** for the hackathon (e.g. Revolut + OTP). Ignore all other notifications.                                                                                                                                                                        | P0  |
| D2  | Detect income notifications (salary, transfers in) for income tracking.                                                                                                                                                                                                                                                                         | P1  |
| D3  | Capture device location at transaction time; resolve the merchant to a place (name, category, coordinates) via map search near that location.                                                                                                                                                                                                   | P0  |
| D4  | Read calendar events (EventKit) and Moodle via its iCal export URL; derive day load, last-event end time, upcoming deadlines.                                                                                                                                                                                                                   | P0  |
| D5  | Read workouts from Health; fallback: geofence on a user-marked gym.                                                                                                                                                                                                                                                                             | P0  |
| D6  | Build a context snapshot for every transaction (fields in §6).                                                                                                                                                                                                                                                                                  | P0  |
| D7  | Manual transaction entry and recategorization.                                                                                                                                                                                                                                                                                                  | P1  |
| D8  | Optional CSV import of bank history to skip the learning week.                                                                                                                                                                                                                                                                                  | P2  |
| D9  | **Demo context layer:** seeded calendar, Moodle, workouts, location history and an overridable "now" + "current location" live _inside the app_ (not written to the system Calendar/Health stores). Every context reader goes through one interface with a real and a demo implementation. Real notification ingestion stays live in demo mode. | P0  |

### 8.2 Goals

| ID  | Requirement                                                                                                                                                                                          | Pri |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| G1  | Natural-language goal input (text; voice via iOS dictation).                                                                                                                                         | P0  |
| G2  | LLM converts input into 1–3 structured goals of type **Limit** (`category/merchant, amount, period`), **Swap** (`situation, avoid, prefer`), **Save toward** (`target amount, date`, tracking only). | P0  |
| G3  | Goal cards are editable; original words are stored and shown in nudges.                                                                                                                              | P0  |
| G4  | Pattern-based goal proposals with Yes / Tweak / Fine (§7.3).                                                                                                                                         | P0  |
| G5  | Weekly check-in flow (§7.6).                                                                                                                                                                         | P1  |

### 8.3 Patterns

| ID  | Requirement                                                                                                                                                                                                                                                              | Pri |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- |
| P1  | Rule-based pattern detection over context snapshots: group transactions by (category or merchant) × context features; a pattern exists when a feature combination precedes that outcome in ≥3 occurrences and ≥60% of the matching situations within the last 4–6 weeks. | P0  |
| P2  | Each pattern stores: features, support (n/m), typical time window, typical location, typical cost, weekly cost, verdict.                                                                                                                                                 | P0  |
| P3  | Plain-language pattern explanation generated by the LLM from the structured pattern (no LLM in the detection itself).                                                                                                                                                    | P0  |
| P4  | Patterns screen with evidence (list of the matching days) and verdict controls.                                                                                                                                                                                          | P0  |
| P5  | Patterns decay if not observed for 4 weeks.                                                                                                                                                                                                                              | P2  |

### 8.4 Nudges & alternatives

| ID  | Requirement                                                                                                                                                                       | Pri |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| N1  | Trigger engine: evaluate active "problem" patterns against live context (calendar, time, location, today's transactions) and fire a local notification before the typical window. | P0  |
| N2  | Alternative finder: search nearby places in the relevant category, rank by fit to the active goal (healthier for Swap-health, cheaper for Limit), distance and price level.       | P0  |
| N3  | "Cheaper version of the same thing": for a merchant/category the user overspends on, suggest a lower-price-level equivalent nearby.                                               | P1  |
| N4  | Rate limit: ≤2 nudges/day; suppress if an aligned purchase already happened.                                                                                                      | P0  |
| N5  | Track nudge outcomes (followed / ignored / pattern repeated).                                                                                                                     | P0  |

### 8.5 Score & analytics

| ID  | Requirement                                                    | Pri |
| --- | -------------------------------------------------------------- | --- |
| S1  | Daily score 0–100 with signed, itemized contributors (§7.5).   | P0  |
| S2  | Score history (7-day sparkline on Today).                      | P1  |
| S3  | Analytics: spend by category, income vs. spend, monthly trend. | P1  |

## 9. AI, data & privacy

### 9.1 Where AI is used, and where it isn't

| Task                                                | Method                                 | Why                                             |
| --------------------------------------------------- | -------------------------------------- | ----------------------------------------------- |
| Goal text → structured goals                        | LLM                                    | Natural language in, strict JSON out.           |
| Pattern detection                                   | Deterministic rules                    | Predictable, debuggable, safe in a live demo.   |
| Pattern & nudge wording                             | LLM                                    | Warm, specific, non-shaming tone.               |
| Alternative ranking                                 | Rules + LLM tiebreak / one-line reason | Rules for distance/price; LLM explains the fit. |
| Merchant cleanup ("BK 0423 BUDAPEST" → Burger King) | Rules + LLM fallback                   | Bank strings are messy.                         |

### 9.2 Privacy

- Raw notifications and locations stay **on-device**.
- **Calendar (changed 5 Dec, team decision):** when a user connects their phone's calendar or a calendar link, event titles and times are stored on our server, because the score and the daily review are computed there and need the day's context. They are used only for that, never logged, and removed when the source is disconnected. A calendar link is stored as it was pasted and works like a password for reading that calendar; it must be encrypted before real users. Consent and retention wording: lawyer to confirm.
- **Calendar titles to the LLM (changed 5 Dec, decided by Péter for the hackathon, #65):** with the user's "Let the AI read your calendar" switch on (on by default; chosen when connecting a calendar, changeable in Settings), the titles of calendar events that the keyword list does not recognise go to the LLM (Mistral) to spot exception days (birthday, party, trip, concert, wedding, celebration). Only the titles are sent, without times, dates or ids; only the decided kind is stored, with a hash of the title. With the switch off, a keyword list decides and no title goes to the LLM. This replaces the earlier rule that no calendar title reaches the LLM (also in #57 and `docs/CONSENT.md`), because the AI layer working well is the point of the app.
- **Purchases for goal matching (#65):** with "Let the AI read your purchase details" on, purchases the rules cannot place go to the LLM to decide whether they count toward a goal: the goal's own words, and per purchase the merchant name (or the statement text with every word holding a digit removed) and the category. No amounts, dates or ids. Only the decision is stored.
- **The day's insight (#237, decided by Péter 6 Dec):** so Moosa's line can name what really happened, the insight's writer also gets the reviewed day's three biggest everyday purchases: merchant name (words holding a digit removed), category and whether it was late at night. No amounts beyond those already in the breakdown, no times, dates, ids or notes. Same "Let the AI read your purchase details" switch; with it off, the engine's own wording is used and nothing is sent.
- Otherwise only minimal, structured summaries go to the LLM (e.g. `{category: fast_food, situation: [long_day, no_food], count: 4/5}`). No exact coordinates in prompts.
- One-tap "delete my profile".
- Each data source shows what it's used for and can be turned off.

### 9.3 Assumptions

- **iOS 27.1 allows a third-party app to read other apps' notifications** (confirmed by the team). The whole ingestion pipeline depends on this; the first build task should be a working spike reading a real bank notification.
- Bank notifications contain at least amount + merchant string.
- Hackathon format: 40 hours (Fri 4 Dec 20:00 to about Sun 6 Dec 12:00), 4 builders, working demo with seeded or own data. Cut order if time runs short: P1s first, then fake N2 (alternatives) entirely from the curated list.

### 9.4 Graceful degradation

| Missing source  | Effect                                                                             |
| --------------- | ---------------------------------------------------------------------------------- |
| Location        | Place resolved from merchant string only; no nudges by proximity, time-based only. |
| Calendar/Moodle | No day-load features; patterns use time, weekday, workouts.                        |
| Health          | Gym detected by geofence, or not at all.                                           |
| Notifications   | Manual entry only (P1). App is mostly a demo shell.                                |

## 10. Hackathon demo plan

**Demo setup:** a dedicated demo phone running the app in demo mode (D9), with the presenter's real bank card/app on it so the live payment produces a real notification. All context (calendar, Moodle, workouts, location, "now") comes from the seeded persona, not the phone's real data. The curated ~20-place list is for the **persona's campus**, because "current location" is overridden to there.

**Seeded persona:** ~6 weeks of realistic history for a student in Budapest: timetable, Moodle deadlines, gym 3×/week, ~120 transactions.

- **Onboarding goal (already set):** _"spend less on delivery"_ → Limit: delivery ≤ 10,000 Ft / week.
- **Planted patterns:**
  1. **Hero:** long school day + no food purchase since morning + leaving campus → fast food on the way home. **Unreviewed** (no goal covers fast food), so it's proposed in the demo.
  2. Moodle deadline within 24h → late-night delivery. **Problem** (covered by the delivery Limit), so it shows up as a score penalty.
  3. Weekend + late evening + nightlife area → bar spending. **Fine** (marked by the persona), showing joy spending isn't punished.

**Demo script (~3 min):**

1. **Today screen.** Score 64, tap → breakdown, including "−8 late-night delivery (deadline night)". (UX + concept in 15 s.)
2. **Patterns.** Hero pattern card with evidence: "4 of your last 5 long Tuesdays." Tap evidence → the actual days with context.
3. **Goal proposal.** "Make this a goal?" → tap _Yes, help me_ → Swap goal "On long school days → a proper meal nearby" is created; the hero pattern becomes **Problem**.
4. **Nudge.** Time travel to the next long school day, 17:15, location campus → nudge fires with a nearby proper-meal alternative and the goal's words.
5. **Live moment.** "Instead, they went to the alternative": real card payment on stage → bank notification → the transaction appears at the persona's "now", with context chips, matched as the **aligned choice** for the nudge.
6. **Close.** Score goes up, with the reason: "+12 took the proper meal on a long day."

**Demo controls (hidden debug menu):** time travel (set "now"), set current location, inject a fake bank notification (fallback if the live payment fails), reset to seed.

## 11. Success metrics

**Hackathon**

- The full loop (notification → context → pattern → nudge → score change) runs live without manual intervention.
- A judge can explain the product back in one sentence after the demo.

**Product (post-hackathon)**

- Repeat rate of "problem" patterns falls over 4 weeks.
- Nudge follow rate ≥ 25%.
- Share of discovered-goal proposals accepted or marked fine (not dismissed) ≥ 60%, a proxy for "the patterns feel true".
- Week-4 retention.

## 12. Approaches considered

| Approach                                                                                                                           | Trade-off                                                                                                  | Decision                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **1. One deep loop:** notification → context → pattern → pre-decision nudge, plus daily score and goal setting. Analytics minimal. | Narrower feature set, but the differentiator is fully real. Best fit for originality + demonstrated value. | **Chosen.** Daily score and goal-setting flow added as first-class parts. |
| 2. Broad dashboard: every feature shallow.                                                                                         | Looks complete, but the context layer gets thin and it reads like every other finance app.                 | Rejected.                                                                 |
| 3. Chat-first: ask an AI about your spending.                                                                                      | Fast and flashy, but reactive: misses "step in before the decision".                                       | Rejected. A chat could be a P2 addition on top of the profile.            |

**Tech approach (team decision, 4 Dec):** Expo React Native app, Hono API, Postgres (Drizzle), better-auth. LLM is Mistral via API for the language tasks in §9.1. MoosPause is a Chrome extension talking to the same API. Native Swift was considered for first-party access to notifications, EventKit and HealthKit; we chose Expo for team speed and use seeded context for the MVP.

## 13. Risks

| Risk                                                                      | Mitigation                                                                                                                                     |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Notification reading behaves differently than expected on iOS 27.1.       | Spike it first (hour 1). Fallback: fake-notification injector so the demo still runs.                                                          |
| Bank notification formats vary or change.                                 | Per-bank parsers for 2 banks; LLM fallback parser.                                                                                             |
| Merchant → place matching is wrong.                                       | Use location at payment time + name similarity; allow user correction.                                                                         |
| "No food since morning" is an inference: the user may have eaten at home. | Show it as "no food purchase since…", never "you haven't eaten". P2: one-tap "I ate" correction.                                               |
| Healthy/cheaper alternative data is thin.                                 | For the demo: curated list of ~20 real places around the demo campus with price level and a "healthy" tag. Post-hackathon: proper places data. |
| Nudges feel creepy or naggy.                                              | Rate limits, evidence on every inference, user verdicts, tone rules in prompts.                                                                |
| Live demo fails.                                                          | Seeded data + time travel + injector; rehearse with the fallback path.                                                                         |

## 14. Left to the builder

- Exact daily-score weights and formula (must satisfy §7.5: itemized, goal-relative, neutral baseline, "fine" never penalized).
- Exact pattern thresholds within the ranges in P1.
- Which two banks to support first.
- LLM provider/model and prompt design (must respect §9.2 data minimization).
- Data model and persistence technology.
- Visual design within §7.9.
- How the Moodle iCal URL is entered (paste vs. QR, etc.).
