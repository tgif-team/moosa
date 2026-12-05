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
| 1:40 | B: breakdown | Show the four contributors and today's room | "Goals, spending rhythm, conscious choices, day fit. Each has a reason. Plain maths makes the number." |
| 1:55 | B: transaction detail | Open the late delivery, show the context chips | "Here is the why: deadline night." |
| 2:10 | Chrome | Go to checkout | "Now the moment before the next purchase." |
| 2:20 | Pause | Read the question, type one sentence, choose **Leave it** | "Pause asks about your own goal. It never blocks you." |
| 2:35 | B: app | Show the saved reflection | "Your reason is kept, so you can look back." |
| 2:45 | Close | | "The score and the Pause are real. The persona's bank, calendar and workout data are invented, and we say so." |

Tiers: 67–100 green (In rhythm), 40–66 yellow (Steady), 0–39 red (Off rhythm).

**What the persona shows on Sun 6 Dec** (checked 4 Dec with the score code from #25, seed unchanged): 33, red. Goals 25 (13,500 of 10,000 Ft), spending rhythm 60, conscious choices 32 (unplanned delivery), day fit 45 (deadline, 1.6× similar days). It needs the goal above: with a weekly cap of 15,000 Ft or more, or no goal, the day is yellow (50–52). The number changes with the demo date and if the seed or score code changes.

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

**State on Sat 5 Dec, about 04:00.** To be re-checked at the Saturday 12:00 integration. "On `main`" means merged; the full loop has not been run together.

| Part | In the demo | State now |
| --- | --- | --- |
| Goal save and edit | Real | API on `main` |
| Goal text to goal cards | Real, Mistral | On `main`; keyword rules without a key. **Not yet run against Mistral** |
| Daily score, four contributors, learning period | Real, deterministic rules | On `main` |
| Deciding which purchase counts toward a goal | Keyword rules; AI is the plan | On `main` |
| Spotting planned exceptions in the calendar | Keyword rules; AI is the plan | On `main` |
| Score insight wording | Real, Mistral | Wired on `main`; rule-written text without a key |
| Pause question and saved reflection | Real | On `main`; Mistral wired, rule question without a key |
| MoosPause checkout overlay | Real | On `main`; **not signed in** to the server yet (#21) |
| Bank CSV import | Real parser, invented sample file | API on `main`; layouts not checked against a real export |
| App screens (onboarding, Today, detail, reflections) | Real | App shell, goals tab, Today (#45) and design system on `main`; onboarding is a placeholder (#12), detail (#14) not built |
| Transactions | **Mocked**: seeded persona, about 120 over six weeks | On `main` |
| Your own bank account | Not in the script yet | API on branch `kertai` (#46), tried with a faked bank only; stopgap tool `tools/bank-sync` |
| Bank notifications | **Mocked**: injector. We do not read notifications | On `main`; message formats are guesses (#4) |
| Calendar, deadlines, workouts, location | **Mocked**: seeded | Seed on `main`; real calendar sync is on `main` (#42), not in the script |
| Persona | **Mocked**: invented student | On `main` |

## Open points

- [ ] Sample CSV: the one in the tests ends on 29 Nov. The demo file must run up to the day before the demo, or the first score has an empty "yesterday"
- [x] "Show the saved reflection" (2:35): the Your pauses screen (#51), reached from Today by the "Your pauses" row under the purchases
- [ ] The seed does not create the persona's goal, and reset keeps goals: save it once during setup, by hand rather than from an AI draft, so the cap is exact
- [ ] Red tier label: `SCORE.md` says "Off rhythm", the design note on #12 says "heavier day". Pick one
- [ ] Two simulators or one with an account switch: rehearse and keep what fits in 3 minutes

## Before going on stage

- [ ] Database schema pushed for everything merged (`pnpm db:push`)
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
