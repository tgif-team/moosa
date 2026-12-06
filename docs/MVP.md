# Moosa MVP plan

**One line:** Moosa connects your spending with your everyday life, and an AI companion helps you make more conscious money decisions, guilt-free.

Hackathon: AI Builders Hackathon (Startup Hungary × Myner). Started Fri 4 Dec 20:00, ends around Sun 6 Dec 12:00 (exact time to be confirmed).

The MVP is the smallest loop that works end to end on seeded data. Everything else is in [FEATURES_LATER.md](FEATURES_LATER.md). Product background is in [PRD.md](PRD.md).

## What the MVP does

1. **Set a goal in your own words.** Goals come from the chips you pick, plus your own words drafted by the AI; there is no review step.
2. **See your day.** Transactions from a seeded persona (plus a fake bank-notification injector) for the demo; a user's own purchases come from a bank statement import and, once #46 is finished, a bank connection. Each has context: how long the day was, whether you trained, time since the last food purchase.
3. **Get a daily score with reasons.** A 0–100 money-smartness score with signed line items and a short, friendly insight. Rules compute the score; the AI words it.
4. **Pause.** Our Chrome extension, MoosPause, pauses you at checkout, asks a goal-aware question, and asks for one sentence on why you want this purchase. Your reason and decision are saved to your profile.

**MVP is done when** a fresh user can go through 1–4 in the iOS simulator and Chrome without anyone touching the database by hand.

## Built after the MVP gate (on `main`, Sat 5 Dec)

From the later list, these are merged. They are not part of the MVP loop above, and not in the demo script yet ([DEMO.md](DEMO.md)).

| Feature | Later list | Issues |
|---|---|---|
| Pattern detection, with a Patterns tab: evidence days and Yes / Tweak / Fine | L3 | #67 (server), #68 (phone) |
| Proactive nudges: Moosa's live line, live on Today and by push, at most 2 a day | L4, L5 | #57 (server), #58 (phone); the demo nudge button is #114 |
| Nearby options: a nudge can name a cheaper place near campus, from a hand-made list | L13 | #72 (merged in #77); more places in #157 |
| Weekly check-in (keep, adjust or drop) and the week's scores on Today | L15, L16 | #69 |

## Not in the MVP

Real bank-notification reading (dropped from the plan, see decision 15), Health and Moodle, analytics, visual polish. All listed in [FEATURES_LATER.md](FEATURES_LATER.md).

## Decisions locked (Fri 4 Dec)

| # | Decision |
|---|---|
| 1 | Stack is Expo React Native + Hono API + Postgres (the repo as it is). Not native Swift. |
| 2 | Pause (delivered by the MoosPause Chrome extension) is in the MVP. |
| 3 | MVP transactions come from a seeded persona and a fake-notification injector. Real notification reading is a 2-hour spike in parallel. |
| 4 | LLM provider is Mistral. Key setup happens when the first AI task starts. Every AI call has a mock fallback so other lanes are never blocked. |
| 5 | Tasks are GitHub issues under the `MVP` milestone. One feature branch per issue. Nobody pushes to `main`. |
| 6 | Mocks are disclosed in the demo (it is a judging criterion). |
| 7 | Naming: the brand is Moosa, the feature is Pause, the Chrome extension is MoosPause. |
| 8 | The daily score is personal and evolving: no fixed starting number, a learning period of a few days before the first score, then scored against the user's own baseline. Amount spent counts. Design follows research on how wearables do it (in progress). |
| 9 | Score tiers: 67–100 green, 40–66 yellow, 0–39 red. |
| 10 | The daily review also shows progress on weekly/monthly goals and how yesterday contributed. |
| 11 | App and AI wording are in English. |
| 12 | Calendar event titles and times are stored on the server when a user connects a calendar (PRD §9.2 updated). |
| 13 | Onboarding order: welcome, sign-up first, then the goal, then bank, calendar and location. Goals are made straight from the picked chips (plus the user's own words, if any), with no review step. |
| 14 | Real purchases: a bank connection through open banking (Enable Banking) is the primary way; statement import stays as the fallback. The API is on `main` (#49); the app side and the server settings are #46. |
| 15 | (Sat 5 Dec) The iOS notification and Shortcut route is not pursued in the hackathon: #6 and #39 are closed, the idea stays as L9 in [FEATURES_LATER.md](FEATURES_LATER.md). This replaces the spike in decision 3; the injector stays as a demo tool only. |
| 16 | (Sat 5 Dec) The demo shows the bank connection as a short, separate step on its own account with the sandbox test bank, and says it is a test bank. The seeded persona stays the main story. Changed the same night (Márton): the test bank is our own, served by our server, instead of Enable Banking's sandbox. |
| 17 | (Sun 6 Dec) Onboarding gets a "What do you do?" step right after the goal (account, goal, what you do, bank, calendar, location, done), because the owner asked for it. It uses the same chips and the same save as Settings' "What you do" (studying, working, your own), and saves them to the profile for later (nothing reads them yet); it can be skipped. |
| 18 | (Sun 6 Dec) Goal words that say "less" ("kevesebb") make a spending limit; with a saving word (save, put aside, fund, spórol, félretesz) they make a saving goal. When the model still guesses saving for "less" words without one, Moosa asks one question instead of guessing, because a wrongly drafted saving goal goes silent (no score signal, no tracking). Decided in #230; the build was #248, now part of #262. |
| 19 | (Sun 6 Dec) Goals are sized from real spending (#240, #249). "Usual" is the average of the last four full weeks (or months) in that category. "15 000 less a week" sets the limit at the usual minus 15 000, and the card says so ("15 000 Ft less than your usual 50 000 Ft"); a cut as big as the usual makes Moosa ask instead. A limit with no amount starts 15 % under the usual, rounded to 500 Ft. In the learning period (under two weeks of data) Moosa asks one question, "About how much do you spend on it a week now?", and sizes from the answer. Goals change only through Moosa ("Adjust with Moosa" on each card); the Goals tab has no edit of its own. |

## Judging criteria and how the MVP answers them

| Criterion | Weight | Our answer |
|---|---|---|
| Demonstrated value | 20% | A person sees why yesterday went the way it did, and gets stopped before an impulse purchase. |
| User experience | 20% | Onboarding to first score in under a minute; one dominant number; works live. |
| AI-native execution | 20% | AI structures goals, words the daily review, and asks the right question at checkout from the user's goals. |
| Scope: real vs fake | 15% | Core loop is real (goals, scoring, Pause). Seeded transactions and context are disclosed as mocks. |
| Judgement & trade-offs | 15% | Rules compute the score (predictable), AI for language. The AI makes a few yes/no calls the rules can't: whether an unclear purchase counts toward a goal, and whether a demanding day explains a quick get-through purchase, which then gets the same treatment as a "Rough day" answer. The user's own answer always wins. Seeded data over fragile notification reading. |
| Originality | 10% | Context behind spending plus a conscious pause at checkout. |

## Lanes

Each lane owns different files, so merges stay small.

| Lane | Label | Owns |
|---|---|---|
| 0. Contracts | `lane:contracts` | `packages/shared` |
| A. Data | `lane:data` | `packages/db`, `apps/api/src/routes/{transactions,context,demo}.ts` |
| B. AI brain | `lane:ai` | `apps/api/src/lib/llm.ts`, `apps/api/src/routes/{goals,score}.ts` |
| C. Mobile | `lane:mobile` | `apps/mobile` |
| D. Pause | `lane:pause` | `apps/extension`, `apps/api/src/routes/purchase-check.ts` |
| E. Demo | `lane:demo` | debug menu, demo script |

Lane 0 goes first and everyone reviews it. After that, lanes build against the shared shapes and mock whatever is not ready yet.

## Timeline

| When | What | Exit gate |
|---|---|---|
| Fri by 23:00 | Scope locked, contracts merged, issues claimed | Shared schemas on `main` |
| Fri 23:00 – Sat 12:00 | Lanes build | Each issue's acceptance criteria met on its branch |
| Sat 12:00 – 14:00 | Integration on `main` | **MVP gate:** full loop runs in simulator + Chrome |
| Sat 14:00 – 24:00 | Features from the later list, in priority order | Each feature demo-able on its own |
| Sun 00:00 – 12:00 | Design pass, copy, onboarding polish | Screenshots reviewed by the team |
| Sun 12:00 | Feature freeze (moved from 08:00 on Sat 5 Dec) | Only fixes after this |
| Sun 12:00 until the demo | Demo rehearsal (with fallback path), pitch | Two clean run-throughs |

## How we work

1. Pick an unassigned issue in the [`MVP` milestone](https://github.com/tgif-team/moosa/milestone/1) and assign yourself.
2. Branch from fresh `main`: `feat/<issue-number>-<short-name>` (for example `feat/7-goals-api`).
3. Small one-line commits. Push the branch often.
4. When the acceptance criteria are met, comment on the issue. Merging into `main` is decided together.
5. New dependency or a change to `packages/shared`: tell the team first.
