# Moosa demo (draft)

Owner: Márton (#18). Scope follows [MVP.md](MVP.md). Patterns and nudges from PRD section 10 are **not** in this script.

**Setup:** iOS simulator with the app, Chrome with the MoosPause extension, API and database running, a fresh user, a webshop product page already open in a tab.

## Script (3 minutes)

| Time | Screen             | Do                                                               | Say                                                                                                                                        |
| ---- | ------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| 0:00 | Title              | Nothing                                                          | "Your bank app tells you what you spent. It never tells you why. Moosa connects spending with your day, and helps you decide, guilt-free." |
| 0:20 | Onboarding         | Type: "I waste money on delivery and I want to spend less on it" | "You set a goal in your own words."                                                                                                        |
| 0:45 | Goal cards         | Show the cards, edit one number, save                            | "AI turns it into a goal you can read and change. You stay in control."                                                                    |
| 1:05 | Today              | Show the score ring, then the timeline                           | "One number for yesterday. This student is our demo persona."                                                                              |
| 1:25 | Score breakdown    | Tap the ring, point at the late delivery line                    | "Every point has a reason. Rules calculate the score, AI only words it."                                                                   |
| 1:45 | Transaction detail | Open the delivery, show the context chips                        | "Here is the why: deadline night, long day."                                                                                               |
| 2:05 | Chrome             | Go to checkout                                                   | "Now the moment before the next purchase."                                                                                                 |
| 2:15 | MoosPause            | Read the question, type one sentence, choose to leave            | "It asks about your own goal. It never blocks you."                                                                                        |
| 2:35 | App                | Show the saved reflection                                        | "Your reason is kept, so you can look back."                                                                                               |
| 2:45 | Close              |                                                                  | "The core loop is real. Bank, calendar and workout data are seeded, and we say so."                                                        |

## Fallback path

| If this fails                        | Do this                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------ |
| AI call is slow or down              | Remove `MISTRAL_API_KEY`, restart the API: mock answers are used. Say that they are mocks. |
| Data looks wrong or the score is off | Reset to seed (debug menu, #17)                                                            |
| A new transaction is needed          | Inject a fake bank notification (debug menu, #17)                                          |
| Extension does not trigger           | Show the backup screen recording                                                           |
| Venue network is down                | Run everything locally; mock AI answers                                                    |

## Real vs mocked

To be confirmed at the Saturday 12:00 integration. This is the **plan**, not a record of what is built.

| Part                                  | Plan   | Note                                        |
| ------------------------------------- | ------ | ------------------------------------------- |
| Goal text to goal cards               | Real   | Mistral                                     |
| Daily score                           | Real   | Deterministic rules                         |
| Score insight wording                 | Real   | Mistral                                     |
| MoosPause checkout pause and reflection | Real   | Chrome extension and API                    |
| Transactions                          | Mocked | Seeded persona, about 120 over six weeks    |
| Bank notifications                    | Mocked | Injector; real reading is only a spike (#6) |
| Calendar, Moodle, workouts, location  | Mocked | Seeded                                      |
| Persona                               | Mocked | Invented student                            |

## Before going on stage

- [ ] Reset to seed on the same day as the demo
- [ ] Two clean run-throughs by someone who did not build that part
- [ ] `pnpm typecheck` and `pnpm lint` pass
- [ ] Backup screen recording made
