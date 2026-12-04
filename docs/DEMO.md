# Moosa demo (draft)

Owner: Márton (#18). Scope follows [MVP.md](MVP.md), the score follows [SCORE.md](SCORE.md). Patterns and nudges from PRD section 10 are **not** in this script.

Names: the product is **Moosa**, the checkout feature is **Pause**, the Chrome extension that delivers it is **MoosPause**.

## Setup

| What | State before we start |
| --- | --- |
| Simulator A | A fresh account, on the first onboarding screen. The sample bank CSV is already in the simulator's Files |
| Simulator B | The demo persona account: reset to seed that day, delivery goal saved, on Today |
| Chrome | MoosPause loaded, signed in as the persona, demo mode **off**, a webshop product page open |
| API and database | Running locally |

Why two accounts: the fresh one shows onboarding and the CSV head start. The persona has six weeks of history **with** calendar and workouts, which a bank CSV does not give.

## Script (3 minutes)

| Time | Screen | Do | Say |
| --- | --- | --- | --- |
| 0:00 | Title | Nothing | "Your bank app tells you what you spent. It never tells you why. Moosa connects spending with your day, and helps you decide, guilt-free." |
| 0:15 | A: onboarding | Type: "I waste money on delivery and I want to spend less on it" | "You set a goal in your own words." |
| 0:35 | A: goal cards | Change one number, save | "AI turns it into a goal you can read and change. You stay in control." |
| 0:50 | A: head start | Pick the CSV | "Moosa learns you before it scores you: at least 7 days and 10 purchases. Until then there is no score, because we don't make one up. If you bring your history, you don't wait." |
| 1:10 | A: what we found | Show the summary, confirm, land on the first score | "Six weeks of statements become your own baseline. You are compared with your usual, not with other people." |
| 1:25 | B: Today | Show the score, its tier and the goal check-in | "This is our student persona's yesterday. Green is in rhythm, yellow a steady day, red off rhythm." |
| 1:40 | B: breakdown | Show the four contributors and today's room | "Goals, spending rhythm, conscious choices, day fit. Each has a reason. Plain maths makes the number." |
| 1:55 | B: transaction detail | Open the late delivery, show the context chips | "Here is the why: deadline night." |
| 2:10 | Chrome | Go to checkout | "Now the moment before the next purchase." |
| 2:20 | Pause | Read the question, type one sentence, choose **Leave it** | "Pause asks about your own goal. It never blocks you." |
| 2:35 | B: app | Show the saved reflection | "Your reason is kept, so you can look back." |
| 2:45 | Close | | "The score and the Pause are real. The persona's bank, calendar and workout data are invented, and we say so." |

Tiers: 67–100 green (In rhythm), 40–66 yellow (Steady), 0–39 red (Off rhythm).

## Fallback path

| If this fails | Do this |
| --- | --- |
| AI call is slow or down | Remove `MISTRAL_API_KEY`, restart the API: rule-based or mock answers are used. Say so |
| CSV import fails | Skip to simulator B and say what the head start does |
| Data looks wrong or the score is off | Reset to seed (debug menu, #17, or `pnpm db:seed <email>`) |
| A new transaction is needed | Inject a fake bank notification (debug menu, #17) |
| MoosPause cannot reach the API | Turn demo mode on. The Pause still works, but the reason is **not saved**, so skip the 2:35 step |
| MoosPause does not trigger | Show the backup screen recording |
| Venue network is down | Run everything locally |

## Real vs mocked

**State on Fri 4 Dec, 23:30.** To be re-checked at the Saturday 12:00 integration. "Branch" means built but not merged into `main`; the full loop has not been run together. Open pull requests: #25 (`feat/9`, `feat/10`, `feat/15`), #26 (import, after #25), #27 (MoosPause).

| Part | In the demo | State now |
| --- | --- | --- |
| Goal save and edit | Real | Branch `kertai` |
| Goal text to goal cards | Real, Mistral | **Not built** (#7, #8) |
| Daily score, four contributors, learning period | Real, deterministic rules | Branches `feat/9`, `feat/10` |
| Deciding which purchase counts toward a goal | Keyword rules; AI is the plan | Branch `feat/9` |
| Spotting planned exceptions in the calendar | Keyword rules; AI is the plan | Branch `feat/10` |
| Score insight wording | Real, Mistral | Rule-written text only; AI call **stubbed** (`feat/10`) |
| Pause question and saved reflection | Real | API on `feat/15`; question is rule-based, AI call **stubbed** |
| MoosPause checkout overlay | Real | Branch `feat/16`; **not signed in** to the server yet (#21) |
| Bank CSV import | Real parser, invented sample file | Branch `feat/24`; layouts not checked against a real export |
| App screens (onboarding, Today, detail, reflections) | Real | **Not pushed yet**: only login and register (#11–#14) |
| Transactions | **Mocked**: seeded persona, about 120 over six weeks | On `main` |
| Bank notifications | **Mocked**: injector. We do not read notifications | On `main`; message formats are guesses (#4) |
| Calendar, deadlines, workouts, location | **Mocked**: seeded | On `main` |
| Persona | **Mocked**: invented student | On `main` |

## Open points

- [ ] Seed: Péter measured the persona's last 14 days as all yellow (48–63), and a deadline-night delivery barely moves the score. Decide on the three seed changes on #18 before rehearsing the 1:25–1:55 part
- [ ] Sample CSV: the one in the tests ends on 29 Nov. The demo file must run up to the day before the demo, or the first score has an empty "yesterday"
- [ ] "Show the saved reflection" (2:35) needs a screen; confirm which issue builds it
- [ ] The seed does not create the persona's goal: save it by hand during setup
- [ ] Red tier label: `SCORE.md` says "Off rhythm", the design note on #12 says "heavier day". Pick one
- [ ] Two simulators or one with an account switch: rehearse and keep what fits in 3 minutes

## Before going on stage

- [ ] Database schema pushed for everything merged (`pnpm db:push`)
- [ ] Reset to seed on the same day as the demo, then check the persona's score and colour
- [ ] Fresh account on simulator A (import not yet run)
- [ ] Two clean run-throughs by someone who did not build that part
- [ ] `pnpm typecheck` and `pnpm lint` pass
- [ ] Backup screen recording made
