# Demo flow v2 (proposal, 6 Dec)

Owner: Márton (#296, #295). Replaces the script in [DEMO.md](DEMO.md) once it has been run on a phone; until then DEMO.md stays the reference for numbers, setup and fallbacks. **Nothing here has been run on a device yet.** Steps marked (check) rest on reading the code on `main` (c1ea13d plus the kertai merge), not on watching the app.

## What changed since the DEMO.md script

The app moved under the old script: Today is a 20-second ritual (#237) with a question deck instead of the day card (#265), the Patterns tab is "Your days", Moosa is one chat that can change things and undo them (#232), payments can be split with friends (#234), the persona has a v2 seed (#291), and Your pauses lives in Settings. Onboarding with the CSV took 70 seconds of the old three minutes and showed the least of what is new.

## The idea

Judges score six things: demonstrated value 20, UX 20, AI-native 20, real vs fake 15, judgement 15, originality 10. The old script spent most of its time on setup. This one puts the two things nobody else has up front, and keeps everything risky off the critical path:

1. **Your day explains your money** (originality, value): the score and its reason, and the context behind one purchase.
2. **You talk, Moosa acts, you can take it back** (AI-native, judgement): one sentence becomes a card, one tap saves it, undo is one tap. The AI proposes, the user decides.
3. **Moosa stops you before the next purchase** (value): MoosPause at checkout, asks about your own goal, never blocks.

One phone, one persona (v2 seed), plus Chrome. No live sign-up. Onboarding goes in as a 15-second clip on the pitch slide or stays for Q&A.

## Script: 2:00 (fits inside PITCH.md's 4-minute slot; slot length still unconfirmed)

| Time | Screen | Do | Say |
|---|---|---|---|
| 0:00 | Phone: Today, yesterday | Open on Demo controls, swipe back: the score counts up to **35, red** (check) | "Yesterday: red. Not because she is bad with money. Look at the reason." Read the one sentence under the score |
| 0:15 | Phone: question deck | Tap the Wolt row, answer **Rough day**: **38**, "for now" goes (check: the deck replaced the day card) | "Moosa asks what was going on. One tap and the day settles. Being honest is never punished" |
| 0:30 | Phone: What shaped it, then the Wolt | Open **What shaped it** (four contributors with reasons), then the Wolt purchase: "Saturday night, at home", chips "deadline soon" and "27h since food" (check: reach the purchase through **Yesterday's money**) | "Your bank shows 6 220 Ft. Moosa shows why: deadline night, 27 hours without food. That is the part no bank app has" |
| 0:50 | Phone: Moosa (dock button) | Type: "yesterday's delivery was planned". A card: "Save this?" with the Wolt purchase and "Planned it". Tap **Save it**: the score moves (about 49, read it off the screen). Tap **Undo**: back (check: needs the AI key) | "Moosa never changes anything by itself. It shows what it understood, you confirm, and you can always take it back" |
| 1:15 | Phone: Money, "With friends" | Show the Balaton group or the split offer, accept one (check: v2 seed content) | "Money is not only yours. A bill paid for friends counts at your part" |
| 1:30 | Chrome: wolt.com checkout | Click to checkout: MoosPause asks about her goal ("You've used all of this week's delivery limit…"). Type one sentence, choose **Leave it** | "And before the next order, it asks about your own goal. It never blocks you" |
| 1:55 | Slide | Disclosure line | "The score and the Pause are real. The persona, her bank, calendar and workouts are invented, and we say so" |

If time is short, cut 1:15 (friends) first, then the Moosa act. The Chrome Pause is never cut: it is the demonstrated-value moment.

## Why this order

- **Red first.** A red score with a human reason lands in 15 seconds; a green one proves nothing.
- **Rules before AI.** Beats 1 to 3 run on deterministic rules and need no AI key. If Mistral is slow, the first 50 seconds still work and the AI beat is the only one at risk.
- **The AI beat comes with an undo.** It answers "scope" and "judgement" together: AI proposes, user confirms, everything is reversible.
- **The Pause last.** It is the strongest "real" moment and ends on the user's own choice, which carries the no-guilt message.

## Keep for Q&A, not for the clock

| If asked | Show |
|---|---|
| "How does it learn me?" | Your days tab (patterns with evidence, "Fine for me"); the fresh-account onboarding with the CSV head start (old DEMO.md 0:15 to 1:25) |
| "Is the bank real?" | The test-bank step: "a real flow on our own test bank; real banks for allow-listed accounts" |
| "What does Moosa know about me?" | Avatar, Settings, What Moosa knows about you: every line says where it came from, "That's not me" takes it back |
| "Does it nudge me?" | Yes, before the decision: [DEMO.md](DEMO.md) "The nudge beat" (#272, 60 s, local notifications that work in Expo Go; can replace the 1:15 friends beat). Remote pushes (NOTIFICATIONS.md sections 1 to 6) still need a development build |
| "Does the Pause reduce spending?" | "We have not tested that, and we say so." (PITCH.md "Do not say") |

## Before going on stage

Reuse the checklist in [DEMO.md](DEMO.md) "Before going on stage" and add:

- [ ] Local database has the merged schema (`pnpm db:push` on the dev DB; the test run on 6 Dec found the dev DB missing tables from `main`)
- [ ] Reset the persona with the **v2 seed** after the last rehearsal, then reset again from the demo menu and stay on Demo controls (the count-up plays once per day)
- [ ] Do not accept the "AI tools" meaning question on stage: it adds a second goal and moves the score
- [ ] Do not rename her goal and do not answer "How did yesterday feel?" (DEMO.md "Avoid on stage")
- [ ] Run the 0:50 Moosa step once on another account with the real key: if it asks "Which purchase do you mean?", say "the Wolt purchase" (#299 tracks stale offers and claimed changes)
- [ ] Time the script twice end to end; anything over 2:00 loses the friends beat
- [ ] Backup recording of the same seven steps, on the same seed

## Open points

- [ ] Run every (check) step on a phone; then update DEMO.md's script and close #296
- [ ] Does Undo on the Moosa card restore **35** and the "for now" state? Measure it
- [ ] Which friends step is reliable on the v2 seed: accept the split offer, or only show the group?
- [ ] Slot length (PITCH.md): 3 minutes means cutting to Today, the Moosa act and the Pause
- [ ] Onboarding: 15-second clip for the pitch slide, recorded from a fresh account with the CSV
