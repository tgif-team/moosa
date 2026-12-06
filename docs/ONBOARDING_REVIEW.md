# Onboarding review: problem registry and a simpler flow

Status: proposal, 5 Dec 2026. Based on screenshots of the current build on an iPhone, a read of the code (`apps/mobile/app/welcome.tsx`, `start.tsx`, `register.tsx`, `login.tsx`, `apps/mobile/app/(app)/onboarding/*`, `apps/mobile/lib/onboarding/*`) and the habit code in `apps/api/src/lib/habits/`.

Target feel: the reference welcome screen. One full-bleed gradient, the logo, one headline, one sentence, one white button, "Takes about a minute". **One idea per screen, one button.**

## The main problem: asking people to confess what Moosa already knows

After a bank connection, the purchases step shows "Here's what Moosa noticed" with cards such as "Fridays are your biggest eating-out day", each asking **"Yes, that's me" / "Not quite"** (`components/onboarding/HabitCard.tsx`).

- Moosa already knows the pattern from the data. The question adds no information for the user. It only asks them to claim it, which reads as an admission.
- There is no action attached. Saying "yes" gives "Got it. Moosa will keep this in mind." and nothing changes on screen.
- It is the most guilt-heavy moment in an app whose promise is "no guilt".
- Hidden reason it exists: the "yes" answer is the **consent gate**. An unanswered habit is never used (`docs/CONSENT.md`). Only "yes" habits feed the review insight (`apps/api/src/lib/review/service.ts:80`), Ask Moosa (`lib/moosa/ask.ts:612`) and the Pause question (`routes/purchase-check.ts:103`). So removing the question means moving that consent somewhere else (see "Noticed habits, the new way" below).

## Problem registry

Severity: **C** critical, **H** high, **M** medium, **L** low.

### Whole flow

| ID | Problem | Why it hurts | Sev |
|---|---|---|---|
| F1 | Value comes last. Account, bank and calendar are all asked for before Moosa shows anything, and the last screen still shows nothing when there is no history ("day 1 of 7"). | Drop-off, trust | C |
| F2 | "About a minute" is not true. The real path is 9 to 10 screens plus a bank login, a password and an OS permission prompt. | Trust | H |
| F3 | Progress numbering is broken. The welcome counts as "1 of 6" but asks nothing. "2 of 6" shows on the goal words, again after sign-up, and again while drafting. Register and login have no number. Done starts a second counter, "day 1 of 7". | Feels like going backwards | H |
| F4 | Three answers are collected and never used: usual monthly spending, the end-of-month question and the weekly activities. Only Settings shows them back (`api/lib/onboarding.ts`, `routes/profile.ts`). | Wasted effort, and the copy promises a use that doesn't exist ("So Moosa can tell a usual day from a heavier one", "so its suggestions fit your month", "It helps Moosa read your days") | H |
| F5 | The top-right slot changes meaning on every screen: nothing, the logo, "Sign out", "Skip". Back comes and goes (missing on the goal cards, present on the done screen). | Inconsistency | M |
| F6 | Two ways to say "no" on several screens: a header Skip plus "Not sure" / "Prefer not to say" in the list, and they store different things. | Clarity | M |
| F7 | Disabled grey Continue with no hint, and the disabled grey looks like the secondary links. | Clarity | M |
| F8 | Every screen uses the same "gradient header, grey body" frame, so the welcome looks like a form and short screens (register, login, done) end in a large empty grey area. | Feel | M |
| F10 | **Too much text at once.** Rough word counts: the reference welcome has about 25 words, today's welcome about 60, "Before you go" (bank) about 140, "Connect your day" about 170. Most screens stack a title, a two-line "why", a card with its own title and paragraph, and a helper line under the button, so the eye has no single place to land. | Cognitive load, drop-off | H |
| F9 | The voice switches between "We'll" and "Moosa", and "We'll learn you" (ungrammatical) appears twice. | Brand, clarity | M |

### 1. Welcome

| ID | Problem | Sev |
|---|---|---|
| W1 | Second line "We'll learn you for about a week first." is ungrammatical and opens with a wait, before any value. | H |
| W2 | Three feature cards with soft pill tags (Goals, Why, Pause) that repeat the line beside them. A feature tour, not a hook. Pastel-style tags also go against the design preferences. | M |
| W3 | The brand promise "No guilt, no judgement" is the smallest, greyest text on the screen. | M |
| W4 | Headline leads with "money score", which reads as a grade. | M |
| W5 | Progress dots on a screen that asks nothing. | L |
| W6 | "I already have an account" appears here, on the goal words and on register: three times in four screens. | L |

### 2. Goal words ("What would make money feel better for you right now?")

| ID | Problem | Sev |
|---|---|---|
| G1 | The placeholder "e.g. I order too much delivery after work" is a confession example. It teaches people to describe their failings. | H |
| G2 | Most chips are deficit framings ("Stop running out", "Spend less on impulse", "Pay something off"). | M |
| G3 | "Something else" duplicates the text field below, and on its own it keeps Continue disabled (`lib/onboarding/goals.ts:22`) with no explanation. | M |
| G4 | Multi-select plus free text: unclear how many goals will come out. | M |
| G5 | The same question, chips and copy are shown again after sign-up while drafting, after a failed draft and after "Start over" (`goal.tsx:176`). | M |

### 3. Register and login

| ID | Problem | Sev |
|---|---|---|
| A1 | "Save your goal" asks people to save a goal they haven't seen yet. The card appears on the next screen. | H |
| A2 | Name is asked but not used in onboarding. Three fields where two would do. | L |
| A3 | Login's "New here? Create an account" drops the `from=goal` parameter, so the "Save your goal" framing is lost (`login.tsx`). | L |
| A4 | No "Forgot password". | M |

### 4. Goal cards ("Here's what Moosa heard")

| ID | Problem | Sev |
|---|---|---|
| C1 | "Up to 50 000 Ft a month on **other**": the raw category key leaks into the copy, on this screen and on the done screen. | C |
| C2 | The amount is invented before Moosa knows the user's spending. | H |
| C3 | Subtitle says "These are your goals, in your words", but it is one goal, in Moosa's words, with a number the user never gave. | H |
| C4 | "Sign out" top right right after creating the account, with no Back and no confirmation (`goal.tsx:114`). | H |
| C5 | "Add another, set up by hand" plus three full-width outlined buttons outweigh the actual goal. "A swap" is jargon. | H |
| C6 | "Start over" is ambiguous, and re-drafting silently overwrites hand edits. | M |
| C7 | Edit and Remove are low-contrast links. Removing the only goal leaves nothing to keep. | M |

### 5. Purchases ("Give Moosa a head start", not in the screenshots)

| ID | Problem | Sev |
|---|---|---|
| P1 | **Habit claim**: "Yes, that's me" / "Not quite" (see the main problem above). | C |
| P2 | The best payoff in the whole flow, "With about four weeks of history, your first score is ready straight away", is a grey sub-line on the heaviest ask. | H |
| P3 | 11 internal phases. Three screens in a row summarise the same import: "Here's what we found", "Your history is in" (loading) and "Your history is in" (stable). | H |
| P4 | The AI choice is two buttons that look like the same action ("Connect and let Moosa learn from it" / "Connect without AI"). The statement-file path has no choice at all, just a paragraph. | M |
| P5 | Bank versus file is offered on four screens. | M |
| P6 | Habits answered "yes" show on the done screen only within one session; reopening the app empties the list (`store.tsx:128`). | M (bug) |

### 6. Usual spending ("Roughly how much do you spend…")

| ID | Problem | Sev |
|---|---|---|
| S1 | Never used (F4). | H |
| S2 | Asked after the bank already gave the answer, and the found summary showed the same number one screen earlier. | H |
| S3 | "Ranges only, never exact numbers" sounds hollow right after giving exact bank transactions. "Rent excluded" is unclear about bills. | M |
| S4 | Skip silently throws away the guessed range. | L (bug) |

### 7. Connect your day

| ID | Problem | Sev |
|---|---|---|
| D1 | Five decisions on one screen: phone calendar with AI, without AI, an iCal link, weekly activities chips and a second text field, then Continue or Skip. | C |
| D2 | The value is explained four times: subtitle, the highlight card title, its body, and "Birthdays… won't count against you". | H |
| D3 | Two dark primary buttons at once (in-card "Connect…" and sticky "Continue"). Unclear whether Continue connects. | H |
| D4 | The sticky Continue covers the "A calendar link" card. | H |
| D5 | The same label "Connect and let Moosa understand my days" appears twice for two sources; the second is disabled grey. The label wraps to two lines. | H |
| D6 | "Connect without AI" and "private iCal link" are jargon. | H |
| D7 | "won't count **against you**" frames the score as a punishment. | M |
| D8 | Activity chips overlap ("Training regularly" versus "Football") and are never used (F4). Skip with chips picked throws them away (`day.tsx:173`). | M |
| D9 | The highlight card is a pastel gradient (lilac to peach), against the design preferences. | L |

### 8. End of month ("At the end of a usual month, you're…")

| ID | Problem | Sev |
|---|---|---|
| E1 | An income question that announces itself ("asks this instead of your income"), with "Usually short" first. The most sensitive question in the flow. | H |
| E2 | Never used (F4), and repeats the goal chip "Stop running out before month end". | H |
| E3 | Three ways to skip (Skip, "Prefer not to say", "You could skip it"). "You could skip it" should be "you can". | M |

### 9. Done ("You're all set")

| ID | Problem | Sev |
|---|---|---|
| R1 | Without history, nothing to see for a week right after giving bank and calendar access. Conflicts with the judging line "Onboarding to first score in under a minute" (`docs/MVP.md`). | C |
| R2 | "We'll learn you" again, and "Learning you, day 1 of 7" starts a new counter right after "6 of 6". | M |
| R3 | A Back button on a completion screen. "Go to today" is vague. | L |

## A simpler flow

Four steps the user acts on, one decision each. Everything else is cut, inferred from data, or asked later when it is useful.

| # | Screen | The one thing | Replaces |
|---|---|---|---|
| 1 | **Welcome**, as the reference | "Get started". A small "Log in" text link for returning users. No dots, no cards. | Welcome |
| 2 | **What would make money feel better?** | Pick one chip or type. Four positive chips ("Money left at month end", "Save for something", "Fewer buys I regret", "See where it goes"), one text field with a hopeful example ("e.g. a summer trip without stress"). No "Something else". | Goal words |
| 3 | **Your goal** | One card in Moosa's words, no invented amount (the amount comes from real data later), an Edit link, then "Save my goal", which opens email and password. | Register, goal cards |
| 4 | **Give Moosa a head start** | "Connect your bank" (primary), "Upload a statement file" (secondary), "Not now". The payoff is the headline: "Get your first score today". One plain AI switch on the "Before you go" screen instead of two buttons. | Purchases (bank half) |
| 5 | **Connect your calendar** | "Connect calendar" or "Not now". The iCal link and the calendar AI setting move to Settings, Connections. | Connect your day |
| 6 | **Your first look** | With history: the first score, plus **one** pattern tied to the goal, with an action (below). Without: "Your first score arrives in a few days", with the gradient bar. | Found, habits, done |

Text budget for every screen: a headline of at most 8 words, at most one supporting sentence of about 15 words, button labels of 1 to 3 words, no helper paragraph under the button. Anything longer (the bank's "what Moosa keeps" details, the AI explanation) goes behind a "How it works" link or into Settings.

Progress: three dots on screens 2, 4 and 5 only ("1 of 3"). Welcome, the account and the result are not numbered.

### Cut

- Usual spending question: the bank gives it. If there is no bank, the existing Settings sheet stays.
- End-of-month question: never ask it.
- Weekly activities chips: nothing uses them. Keep the Settings sheet.
- "Add another, set up by hand", "A swap", "Start over", "Sign out" during onboarding.
- Name field (ask later in the profile).
- Welcome feature cards and the progress dots on the welcome.
- The habits screen, and the "noticing" and "imported" screens: collapse to one result screen.

### Noticed habits, the new way

Moosa never asks people to confirm a pattern. It says what it saw, in the situation's words, and offers one optional action.

1. **Describe the situation, not the person.** "Most eating out lands on Fridays", not "You eat out too much". Lead with a steady or good pattern when there is one.
2. **One pattern in onboarding, tied to the goal they picked.** The rest show up later on the day they happen, next to the calendar context.
3. **Attach an action, and let the action be the consent.** "Want a short pause before eating out on Friday evenings?" with **Try it for a week** / **Not now**. Both move on. "Try it" is what lets Moosa use the pattern, replacing "Yes, that's me".
4. **Correcting is fixing Moosa's data, not denying a behaviour.** A small "This doesn't look right" link, not a yes/no question.

Consent trade-off: today "yes" is what lets the AI use a habit. With this change the AI choice made at the bank ("Let Moosa's AI read your purchases") plus "Try it" become the consent. `docs/CONSENT.md` and the #195 wording need to follow, so whoever owns consent (Márton) should agree before this is built.

## Open questions for the team

1. Goal drafting calls `POST /api/goals/draft`, which needs a signed-in user. Showing the goal card before the account (screen 3) needs either a signed-out draft endpoint or a draft that runs right after sign-up while the card animates in.
2. Is it fine to drop the three unused answers from onboarding now, or does someone plan to use them in the score soon?
3. Does the demo need the calendar step inside onboarding, or can it be the first card on Today?

## Bugs found on the way (separate from the redesign)

- "on other" category key shown to users (C1).
- Habits list lost on resume (`apps/mobile/lib/onboarding/store.tsx:128`, P6).
- Skip throws away the spending guess (S4) and picked activity chips (D8).
- Login's "New here?" drops `from=goal` (A3).
- `FlowStep.skippable` is defined but never read (`lib/onboarding/flow.ts:12`).
- Sign out on the goal step has no confirmation and leaves the server draft (C4).
