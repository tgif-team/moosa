# Moosa demo (draft)

Owner: Márton (#18). Scope follows [MVP.md](MVP.md), the score follows [SCORE.md](SCORE.md). Patterns and nudges from PRD section 10 are **not** in this script.

Names: the product is **Moosa**, the checkout feature is **Pause**, the Chrome extension that delivers it is **MoosPause**.

## Setup

| What | State before we start |
| --- | --- |
| Simulator A | A fresh account, on the first onboarding screen. The sample bank CSV is already in the simulator's Files |
| Simulator B | The demo persona account: reset to seed that day, one goal saved by hand: **limit, delivery, 10,000 Ft a week**, on Today |
| Chrome | MoosPause loaded, signed in as the persona, demo mode **off**, a webshop product page open |
| API and database | Running locally. The app and MoosPause now default to the deployed server, so point them at the local one |

Why two accounts: the fresh one shows onboarding and the CSV head start. The persona has six weeks of history **with** calendar and workouts, which a bank CSV does not give.

## Script (3 minutes)

| Time | Screen | Do | Say |
| --- | --- | --- | --- |
| 0:00 | Title | Nothing | "Your bank app tells you what you spent. It never tells you why. Moosa connects spending with your day, and helps you decide, guilt-free." |
| 0:15 | A: onboarding | Type: "I waste money on delivery and I want to spend less on it" | "You set a goal in your own words." |
| 0:35 | A: goal cards | Change one number, save | "AI turns it into a goal you can read and change. You stay in control." |
| 0:50 | A: head start | Pick the CSV | "Moosa learns you before it scores you: at least 7 days and 10 purchases. Until then there is no score, because we don't make one up. If you bring your history, you don't wait." |
| 1:10 | A: what we found | Show the summary, confirm, land on the first score | "Six weeks of statements become your own baseline. You are compared with your usual, not with other people." |
| 1:25 | B: Today | Show the score, its tier and the goal check-in | "This is our student persona's yesterday: red, off rhythm. Delivery went over this week's limit. That is information, not a verdict." |
| 1:40 | B: breakdown | Show the four contributors and today's room | "Goals, spending rhythm, conscious choices, day fit. Each has a reason. Plain maths makes the number. The AI only judges whether a hard day explains a quick dinner, like you tapping 'Rough day', and your own answer always wins." |
| 1:55 | B: transaction detail | Open the late delivery, show the context chips | "Here is the why: deadline night." |
| 2:10 | Chrome | Go to checkout | "Now the moment before the next purchase." |
| 2:20 | Pause | Read the question, type one sentence, choose **Leave it** | "Pause asks about your own goal. It never blocks you." |
| 2:35 | B: app | Show the saved reflection | "Your reason is kept, so you can look back." |
| 2:45 | Close | | "The score and the Pause are real. The persona's bank, calendar and workout data are invented, and we say so." |

**Optional beat (about 15 s, #145): a hard day and a care pattern.** Only if rehearsal runs under time; otherwise skip it, the script above stands without it. Put it after 1:55, on simulator B.

| Screen | Do | Say |
| --- | --- | --- |
| B: Today, "Your week" | Tap **Mon 30 Nov**, show the conscious-choices reason: "…softened for a demanding day: Booked until 19:30, 6½ hours later than you usually finish…" | "On a day far heavier than her usual, a quick dinner counts like a rough day: half." |
| B: Patterns tab | Show one care pattern, e.g. "Most of your long days end in fast food: 6 of the last 8. For next time, …" | "When it keeps happening, it's a pattern, not an excuse. Moosa says so once, kindly, with a plan." |

Tiers: 67–100 green (In rhythm), 40–66 yellow (Steady), 0–39 red (Off rhythm).

### Bank connection step (decided 5 Dec, **not built yet**, needs #46)

A short, separate step on its own account, not the persona's: in onboarding's head start step choose "Connect your bank", log in to the **sandbox test bank**, come back to the app and see the purchases arrive. Say: "This is a test bank. With a real bank it is the same flow; today that is limited to our own accounts." Where it goes in the three minutes (instead of the CSV at 0:50, or after the close) is to be settled in rehearsal. If #46 is not ready, the CSV step stays and the bank connection is mentioned only.

**What the persona shows on Sun 6 Dec** (checked 5 Dec on `feat/145-score-reads-the-day` with the #145 seed, without `DECISION_API_KEY`; was 33 before the #145 seed): **35, red**. Goals 25 (18,100 of 10,000 Ft this week), spending rhythm 60, conscious choices 32 (unplanned delivery), day fit 45 (deadline, 1.6× similar days). The deadline's delivery is not softened: it belongs to her deadline habit. It needs the goal above: with a weekly cap of 20,000 Ft or more, or no goal, the day is yellow (50–52). The number changes with the demo date and if the seed or score code changes.

What the #145 seed adds (all relative to the reset day, so it holds on any demo date):

- **Days far heavier than her usual**, not the weekly Tuesday: on 6 Dec these are Mon 30 Nov (booked until 19:30, Foodora at home after: the delivery is softened, the day shows 41, Steady), Fri 27 Nov, Wed 25 Nov, Mon 16 Nov and Wed 11 Nov (an evening session until 19:15–19:45, fast food on the way home).
- **Sunday-morning gym** once a week (5 Sundays, 1 Nov to 29 Nov), delivery at home after 4 of them. The Mon/Wed/Fri workouts are gone: with 18 training days, 3–4 convenience meals could never make a pattern (it needs 60% of the days).
- **Deadlines:** every other Thursday plus yesterday, as before; the second-latest Thursday deadline's delivery comes on its eve (Wed 18 Nov), which still counts for that deadline (D1).
- **Patterns the persona shows on 6 Dec:** Saturday bars, long Tuesdays (fast food, 5 of 6), and three care patterns: "You trained on 5 days in the last 6 weeks and ordered food delivery on 4 of them. Going counts. For next time, you could pack something to eat for after training." / "Your last 4 deadlines all ended in food delivery. For next time, you could pack something for those days, or keep an easy meal ready at home." / "Most of your long days end in fast food: 6 of the last 8. For next time, Tesco Expressz Kálvin tér near campus has a ready baguette for about 1 389 Ft, around 5 minutes' walk from campus."

## Fallback path

| If this fails | Do this |
| --- | --- |
| AI call is slow or down | Remove `MISTRAL_API_KEY` (and `DECISION_API_KEY` for the hard-day decision), restart the API: rule-based or mock answers are used. Say so |
| CSV import fails | Skip to simulator B and say what the head start does |
| Data looks wrong or the score is off | Reset to seed (debug menu, #17, or `pnpm db:seed <email>`) |
| A new transaction is needed | Inject a fake bank notification (hidden demo menu: long-press the logo on Today) |
| The bank connection fails or the test bank is down | Use the CSV head start and say the bank connection exists |
| MoosPause cannot reach the API | Turn demo mode on. The Pause still works, but the reason is **not saved**, so skip the 2:35 step |
| MoosPause does not trigger | Show the backup screen recording |
| Venue network is down | Run everything locally |

## Real vs mocked

**State on Sat 5 Dec, after #50, read from the code on `main`.** To be re-checked at the Saturday 12:00 integration. "On `main`" means merged; the full loop has not been run together.

| Part | In the demo | State now |
| --- | --- | --- |
| Goal save and edit | Real | API on `main` |
| Goal text to goal cards | Real, Mistral | On `main`; keyword rules without a key. **Not yet run against Mistral** |
| Daily score, four contributors, learning period | Real, deterministic rules | On `main` |
| Deciding which purchase counts toward a goal | Real: rules for clear cases, Mistral for unclear ones (with "purchase details" on); each answer stored | `feat/65-smarter-score` (#65); rules only without a key. **Not yet run against Mistral.** With a key the persona's 33 on Sun 6 Dec can move: re-check |
| Spotting planned exceptions in the calendar | Real: keyword list, plus Mistral for titles it misses (with "Let the AI read your calendar" on); each answer stored | `feat/65-smarter-score` (#65); keywords only without a key. **Not yet run against Mistral** |
| Score insight wording | Real, Mistral | Wired on `main`; rule-written text without a key |
| Pause question and saved reflection | Real | On `main`; Mistral wired, rule question without a key |
| MoosPause checkout overlay | Real | On `main`; **not signed in** to the server yet and in demo mode by default (#21) |
| Bank CSV import | Real parser, invented sample file | API on `main`; layouts not checked against a real export |
| App screens (onboarding, Today, detail, reflections) | Real | Onboarding (#47), Today (#45), transaction detail (#48), goals tab and the hidden demo menu (#50) on `main`; the saved pauses screen is not built (#51) |
| Transactions | **Mocked**: seeded persona, about 120 over six weeks | On `main` |
| Bank connection | Real flow, **sandbox test bank** (disclosed) | API on `main` (#49), tried with a faked bank only; not switched on on the server; the app does not use it yet (#46) |
| Bank notifications | **Mocked**: injector, a demo tool only. We do not read notifications and no longer plan to in the hackathon | On `main`, in the hidden demo menu |
| Calendar, deadlines, workouts, location | **Mocked**: seeded | Seed on `main`; real calendar sync is on `main` (#42), not in the script |
| Persona | **Mocked**: invented student | On `main` |
| Places to eat near campus | **Hand-made list**, not live data: prices and hours checked 5 Dec; where no shop or restaurant price was found it is a delivery-listing price, likely higher than in the shop; many hours are delivery hours; walking times are estimates; no partnerships | In PR (#72); shown on the nudge card, only to users whose purchases show they are on campus |
| Patterns ("4 of your last 5 long Tuesdays") | The detector is real rules; the persona's habit it finds is **planted** in invented data | API on `main` (#67); no screen yet (#68) |
| Day load (how demanding a day was for this user) | Real rules, against her own usual days | `feat/145-score-reads-the-day` (#145); reads the seeded calendar |
| Hard-day decision ("softened for a demanding day") | Real: Clef (the decision model) with `DECISION_API_KEY`, decided once per purchase and stored; **without the key the rule estimate decides** (the day's heaviness, pulled toward past answers) | `feat/145-score-reads-the-day` (#145). Figures above are from the rule estimate. **Not yet run against Clef**: with a key, Mon 30 Nov may get the question ("ask") instead of the automatic softening. Needs `hard_day_decisions` pushed |
| Care patterns (hard days, training days) | Real rules on the day load and workouts; the persona's habits are **planted** in invented data | `feat/145-score-reads-the-day` (#145), on the Patterns tab |
| Gym (membership, "Trained today", Sunday question) | Real: the membership is read from purchases, training days only from the user; the persona's membership payment and workouts are **seeded**; the Sunday push is a demo trigger | `feat/145-score-reads-the-day` (#145, from `feat/145-gym`). Needs `gym_checkins` pushed |

## Open points

- [ ] Sample CSV: the one in the tests ends on 29 Nov. The demo file must run up to the day before the demo, or the first score has an empty "yesterday"
- [x] "Show the saved reflection" (2:35): the Your pauses screen (#51), reached from Today by the "Your pauses" row under the purchases
- [ ] Bank step: where it goes in the three minutes (#46). The sandbox application and the server settings are in place
- [ ] Goal drafting has not been run against the real Mistral model (on #18's checklist)
- [ ] The seed does not create the persona's goal, and reset keeps goals: save it once during setup, by hand rather than from an AI draft, so the cap is exact
- [ ] Red tier label: `SCORE.md` says "Off rhythm", the design note on #12 says "heavier day". Pick one
- [ ] Two simulators or one with an account switch: rehearse and keep what fits in 3 minutes

## Before going on stage

- [ ] Database schema pushed for everything merged (`pnpm db:push`); #145 adds `hard_day_decisions` and `gym_checkins`
- [ ] Reset to seed on the same day as the demo, then check the persona shows red with the delivery reason
- [ ] Fresh account on simulator A (import not yet run)
- [ ] Two clean run-throughs by someone who did not build that part
- [ ] `pnpm typecheck` and `pnpm lint` pass
- [ ] Backup screen recording made

## Backup recording: shot list

**Not recorded yet** (#23): it needs the full loop running. Record after the Saturday integration, on the same seeded data as the live demo. Screen capture only, no voice; one take per shot, joined into one video of about 2 minutes.

| # | Screen | Shot | Length |
| --- | --- | --- | --- |
| 1 | A: onboarding | Type the delivery goal, save, the goal cards appear, change one number | 20 s |
| 2 | A: head start | Pick the sample CSV (or connect the sandbox test bank, if #46 is in), the summary, land on the first score | 20 s |
| 3 | B: Today | The score with its tier, then the goal check-in | 15 s |
| 4 | B: breakdown | The four contributors with their reasons | 15 s |
| 5 | B: transaction detail | The late delivery with its context chips | 10 s |
| 6 | Chrome | Product page, click to checkout, MoosPause opens | 15 s |
| 7 | Pause | Read the question, type one sentence, choose **Leave it** | 15 s |
| 8 | B: app | The saved reflection (needs #51; skip if not built) | 10 s |

Rules: a caption on the first frame, "Demo data: invented persona, test bank"; no real names, emails or bank details on screen; hide the simulator's status bar notifications; check the persona shows the same score as on the demo day. Keep the file on the presenting laptop, outside the repo.
