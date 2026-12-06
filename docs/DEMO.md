# Moosa demo (draft)

Owner: Márton (#18). Scope follows [MVP.md](MVP.md), the score follows [SCORE.md](SCORE.md). The nudge before the decision (#272) has its own 60-second beat, "The nudge beat" below, made to slot into [DEMO_FLOW.md](DEMO_FLOW.md). Ask Moosa's cards and the profile page "What Moosa knows about you" (#196) are an optional beat after the script, not yet decided (see Optional beat 2).

Names: the product is **Moosa**, the checkout feature is **Pause**, the Chrome extension that delivers it is **MoosPause**.

## Setup

| What | State before we start |
| --- | --- |
| Simulator A | Signed out, on the welcome screen (the fresh account is made live, at 0:30). The demo bank CSV (`tools/demo-csv/revolut-demo.csv`) is already in the simulator's Files. Notifications already allowed for the app |
| Simulator B | The demo persona account: reset to seed that morning, which also sets its two goals, **limit, delivery, 6 500 Ft a week** (sized 15 % under her usual 7 500, #240) and **Japan trip, 300 000 Ft by 1 July** (70 000 saved in her Japan pocket, on track, #240). Today checked once after the reset, then reset again and left on Demo controls, so the morning flow and its count-up are still to come (see Before going on stage). Reduce Motion off |
| Chrome | MoosPause loaded, signed in as the persona, demo mode **off**, a food delivery order open, one click before checkout (wolt.com). On a clothes or electronics shop the Pause does not ask about her goal |
| API and database | Running locally. The app and MoosPause now default to the deployed server, so point them at the local one |

Why two accounts: the fresh one shows onboarding and the CSV head start. The persona has six weeks of history **with** calendar and workouts, which a bank CSV does not give.

## Script (3 minutes)

| Time | Screen | Do | Say |
| --- | --- | --- | --- |
| 0:00 | Title | Nothing | "Your bank app tells you what you spent. It never tells you why. Moosa connects spending with your day, and helps you decide, guilt-free." |
| 0:15 | A: welcome | Tap **Get started** | "Money that fits your day, no guilt." |
| 0:30 | A: create account | Sign up: name, email, password (paste them; have them ready) | "The account comes first, so everything after is saved." |
| 0:40 | A: goal | Pick no chip. In the text field under the chips type "Less food delivery, 10 000 Ft a week", tap **Continue** | "You say it in your own words, or pick what would make money feel better. It becomes a goal you can change later. You stay in control." |
| 0:50 | A: what you do | Tap **Skip** (or pick **Studying** and tap **Continue**) | "Moosa also asks what you do. It is saved to your profile for later, and you can skip it." |
| 0:55 | A: bank | On the bank step tap **Connect**, then on "Pick your bank" choose **Upload a statement file instead** (that link shows only when bank connection is available; otherwise the bank step goes straight to the file) and pick the CSV | "Moosa learns you before it scores you: at least 7 days and 10 purchases. Until then there is no score, because we don't make one up. If you bring your history, you don't wait." |
| 1:10 | A: what we found | Show the summary, confirm, **Skip** the calendar, **Skip** location, tap **Open Moosa**, land on the first score | "Six weeks of statements become your own baseline. You are compared with your usual, not with other people." |
| 1:25 | B: morning flow | Swipe back from Demo controls: the morning flow opens over Today (#315) and the score counts up to **31**, red, "for now", with "What moved it" under it (the Wolt order first, its points in peach). Tap **Next**. On the Wolt card (6 220 Ft) tap **Rough day**: the pill shows **Yesterday 31 → 34**. Skip the feel row. Tap **Next**, then **Start my day** | "This is our student persona's morning. Moosa opens with yesterday: red, off rhythm, and exactly what moved it: delivery went over this week's limit. Then it asks what only she knows. One tap, and the day settles. Being honest is never punished." |
| 1:40 | B: score sheet | On Today tap the big number: "How yesterday scored", **34**, "26 below your typical day", the Wolt order first under **Pulled it down**, the sparkle line "Letting Wolt (22:36, 6 220 Ft) wait would have made the day 58", and **Move today's score** ("Give food delivery a day off.", 0 Ft of delivery room today) | "Against her own typical day, not anyone else's. Every point has a real purchase behind it, and the sheet ends on what she can do today. Plain maths makes the number. The AI only judges whether a hard day explains a quick dinner, like you tapping 'Rough day', and your own answer always wins." |
| 1:55 | B: transaction detail | Under Purchases, open the Wolt: "Saturday night, at home", chips "deadline soon" and "27h since food" | "Here is the why: deadline night." |
| 2:10 | Chrome | Go to checkout on the delivery order | "Now the moment before the next purchase." |
| 2:20 | Pause | Read the question, type one sentence, choose **Leave it** | "Pause asks about your own goal. It never blocks you." |
| 2:35 | B: app | Show the saved reflection | "Your reason is kept, so you can look back." |
| 2:45 | Close | | "The score and the Pause are real. The persona's bank, calendar and workout data are invented, and we say so." |

**Optional beat (about 15 s, #145): a hard day and a care pattern.** Only if rehearsal runs under time; otherwise skip it, the script above stands without it. Put it after 1:55, on simulator B.

| Screen | Do | Say |
| --- | --- | --- |
| B: Today, "Your week" | Tap **Mon 30 Nov**, show the conscious-choices reason: "…softened for a demanding day: Booked until 19:30, 6½ hours later than you usually finish…" | "On a day far heavier than her usual, a quick dinner counts like a rough day: half." |
| B: Patterns tab | Show one care pattern, e.g. "Most of your long days end in fast food: 6 of the last 8. For next time, …" | "When it keeps happening, it's a pattern, not an excuse. Moosa says so once, kindly, with a plan." |

**Optional beat 2 (about 50 s, not rehearsed, #196): tell Moosa, then see what it knows.** Péter's 5 Dec decision covers patterns and nudges only, so whether this goes into the three minutes is open. It does not fit without cutting something: use it only if rehearsal runs under time, and otherwise show it in Q&A. Put it after 2:35, on simulator B, before the close. It needs the AI: with "Let the AI read your purchase details" off, or without `MISTRAL_API_KEY`, Ask Moosa gives a fixed line and no card (see the fallback table). The 1:25 step has already answered the Wolt purchase with "Rough day". By the code, "planned" is a different answer, so Ask Moosa still offers its card and saving it replaces the first one (not run: it needs the AI). Open the Patterns tab once after the reset: the reset deletes the found patterns, and Ask Moosa only knows the ones the Patterns tab has stored again, so without that it asks "Which pattern do you mean?". Tap each card before you type the next question: asking again closes the older card.

| Screen | Do | Say |
| --- | --- | --- |
| B: Today, "Moosa" section | Tap **Ask Moosa** ("Questions about your own days"). Type: "yesterday's delivery was planned" | "You can also just tell Moosa what was behind a purchase, in your own words." |
| B: Ask Moosa | Moosa says "Save this?" and a card names the Wolt purchase (6 220 Ft, yesterday) with "Planned it". Tap **Save it** | "Moosa never changes anything by itself. It shows what it understood, and you confirm." |
| B: Ask Moosa | The card shows "Done" and Moosa answers "Saved." with the purchase, "Planned it." and "Yesterday's score is now …". By rules this is **49**; read it off the screen (see the presenter notes) | "Planned, so yesterday counts differently. Your own answer always wins." |
| B: Ask Moosa | Type: "fast food on long Tuesdays is fine for me". Moosa says "Mark this as fine for you?" and the card reads "Fast food on long Tuesdays", "I'll stop bringing it up, and these purchases count as a treat on purpose in your score, up to any limit you've set for them." Tap **It's fine** | "The same for a habit. She decides it is fine, on purpose, and Moosa stops bringing it up." |
| B: Settings, What Moosa knows about you | Go back to Today, tap the profile avatar (top right), then **What Moosa knows about you**. Under "Your answers": "Fast food on long Tuesdays is fine for you.", "5 of your last 6 long Tuesdays", "Your answer about this pattern." and what it does to the score. Scroll to "Your usual". Optional: tap **That's not me** on the line; it is taken back at once, without a question | "This is everything Moosa knows about her, and every line says where it came from. She can take any of it back." |

**Avoid on stage.** Still true on `main` (65eb850):

- Renaming her goal from Settings or the Sunday check-in (the Goals tab has no edit since #240; goals change through Moosa). It still rewrites the words the goal matcher reads (`PATCH /api/goals/:id` takes `originalWords`, see the #194 comment). Since #185 a canteen purchase no longer counts as delivery, so the harm is smaller, but do not rename it on stage.
- A goal change from Ask Moosa. It no longer rewrites the goal's words (#194, `goalCards` in `apps/api/src/lib/moosa/act.ts`), but it moves her number until the next reset, like any rehearsed goal.

No longer needed: "what did I spend on delivery last month?" was avoided for a wrong total. #197 fixed it: the range is worked out in code as the calendar month and the answer names it (`rangeFromWords`, `apps/api/test/moosa/lookup.test.ts`). The real Mistral run of it was not done (see Open points).

Tiers: 67–100 green (In rhythm), 40–66 yellow (Steady), 0–39 red (Off rhythm).

### Bank connection step (decided 5 Dec; in the app since #80)

A short, separate step on its own account, not the persona's: in onboarding's bank step tap **Connect**, choose **Moosa Test Bank** (our own, no sign-in), come back to the app and see the purchases arrive. Say: "This is a test bank. With a real bank it is the same flow; today that is limited to our own accounts." The app side and the bank code are on `main` and deployed (#80); real banks for allow-listed team accounts are merged too (#153), and #46 is closed (the live connection works on the deployed server, #152). Still to do: show the test bank on its own account in a rehearsal. Where the step goes in the three minutes (instead of the CSV at 0:55, or after the close) is to be settled in rehearsal. If the test bank run fails, the CSV step stays and the bank connection is mentioned only.

**#240 seed note:** her delivery limit is now 6 500 Ft a week (sized from her usual, about 7 500), and the v2 seed adds seven 10 000 Ft transfers to her Japan pocket, so the Japan goal is tracked and on track (70 000 of 300 000). On the test clock (Sat 5 Dec) the v1 persona reads **32** instead of 34 and the v2 persona **31**, still red, Off rhythm, with the same four reasons ("Food delivery went over this week's limit (18 100 Ft of 6 500 Ft)"; `apps/api/test/review/persona-demo.test.ts`, `demo-seed-v2.test.ts`). Read the number off the screen after the reset.

**#272 seed note:** since the long-Tuesday streak (#272), the one Tuesday without fast food is the oldest one, and the v1 persona's Sat 5 Dec reads **34** instead of 35 (same four reasons; `apps/api/test/review/persona-demo.test.ts`). The persona also has a second goal, "Japan trip next summer" (save toward, untracked in the score). Read the v2 number off the screen.

**What the persona shows on Sun 6 Dec** (computed on the merged code with #143 and #145: the reset persona with its one goal, as if on Sun 6 Dec 08:00, rules only, no Mistral key and no `DECISION_API_KEY`; was 33 before the #145 seed): **35, red, Off rhythm**. Goals 25 (18 100 of 10 000 Ft this week), spending rhythm 60 (16 130 Ft, close to a usual Saturday), conscious choices 32 (unplanned delivery, 6 220 Ft), day fit 45 (deadline coming, 1.6× similar days). The deadline's delivery is not softened: it belongs to her deadline habit. The reset sets the goal this needs: with a weekly cap of 18 100 Ft or more, or no goal, the day is yellow (49–52). The number changes with the demo date, with a Mistral key (AI goal matching and exception days, #65), with `DECISION_API_KEY` (the hard-day decision, #145), and if the seed or score code changes. A Pause or a goal rehearsed on the persona also moves it until the next reset. "Fine for me" on her deadline pattern (Patterns tab) does **not** lift this day: she is over the weekly delivery limit, and since #182's cap a "Fine for me" purchase counts as a treat only while the week stays within the goal's limit, so Sat 5 Dec stays **35, red, Off rhythm** (before the cap it read 49, yellow). With the weekly cap raised to 30 000 Ft the same tap gives **54, yellow, Steady** (goals 62, choices 66: "Fine for you (deadline days): food delivery (6 220 Ft)"). Measured on the real API, rules only, on `feat/182-fine-cap`.

**Measured again on `main` a2e1bdf** (Sat 5 Dec, about 23:00; real routes and real sign-up on a throwaway database, clock set to Sun 6 Dec 08:00, no Mistral or decision key):

- After a reset: 123 purchases, the one goal, yesterday **35, red** (goals 25, rhythm 60, conscious 32, day fit 45), "for now", one question: Wolt 6 220 Ft (late at night, outside her delivery limit).
- Today (Sun 6 Dec, before any new purchase): 60, yellow.
- If the demo is on another day: Sat 5 Dec gives 32, red (one question); Mon 7 Dec gives 15, red (two questions, so one tap does not settle the day: rehearse the script again).
- CSV head start on a fresh account (the goal set at 0:40, at 10 000 Ft a week): 128 purchases, 26 Oct to 5 Dec, first score **61, yellow, Steady**.
- Patterns, in the tab's order: Saturday bars 6 of 6, delivery on deadline days 4 of 4, delivery on training days 4 of 5, fast food on long days 6 of 8, fast food on long Tuesdays 5 of 6.
- **A Pause** at wolt.com asks "You wanted “spend less on delivery”. Do you want this right now?" with "You've used all of this week's delivery limit, and 8 100 Ft beyond it." The reason is listed under Your pauses. One made on the demo day leaves yesterday at 35. One made the day before moves it (**40, yellow** after Leave it; 33 after going on), so reset on the demo morning.
- **The morning check-in** (#66) does not move the score or the question. It does add a first sentence to the insight ("You called it a rough day: tired and stressed."), and **a reset does not remove it**.

### Presenter notes: her number and the profile page (#184)

Checked against `main` a2e1bdf on 5 Dec, rules only. The numbers in the first version of #184 (33 to 47, 37 to 51) are from before the #145 seed and the #182 cap and are not to be quoted. With a Mistral or decision key, read them in a live run.

**What moves her number.** The base is **35, red, Off rhythm** on Sun 6 Dec, pinned by `apps/api/test/review/persona-demo.test.ts` (rules only).

- **Answering the late Wolt purchase** (6 220 Ft, the only delivery on Sat 5 Dec in the seed), by the day card, the purchase screen or Ask Moosa: **Rough day 38, red** (conscious choices 32 to 46); **Planned it, Needed it or A treat, on purpose 49, yellow**; **Just wanted it stays 35**. Any answer settles the day. Removing the answer (**Remove** on the purchase screen) puts back 35 and "for now".
- **"Fine for me" on Food delivery on deadline days** does **not** lift Sat 5 Dec while she is over the weekly delivery limit: it stays 35 (#203's cap; with the cap at 30 000 Ft the same tap takes 50 to 54, and the day is settled). Do not use this tap to show the number moving. "Fine for me" on the training-day delivery, long-day or long-Tuesday patterns leaves it at 35 too.
- **"Fine for me" on Fast food on long Tuesdays** covers fast food on Tuesdays (the rule is wider than the detector's long Tuesdays: `docs/SCORE.md`, "What Moosa learned", and `swapDraft` in `apps/api/src/lib/patterns/swap-draft.ts`), so it does not touch Sat 5 Dec. Use it to fill the profile page, not to move the number.
- **"Fine for me" on Bars on Saturdays** is different: the seed has two bar purchases on Sat 5 Dec, and this answer takes yesterday from **35 to 37, still red**. If the setup answers it, quote 37, not 35.
- Taking a pattern answer back ("That's not me" on its profile line) or a reset puts the number back to its base (checked: both patterns' take-back returns 35).

**Order of things.**

- Reset on the demo morning after the last rehearsal, then follow the two-reset order in Before going on stage. A purchase answer, a pattern answer or a goal change stays until the next reset. The same purchase answer again gets "That one is already saved" instead of a card; a pattern marked fine is no longer offered by Ask Moosa, which then asks "Which pattern do you mean?". The reset also deletes the found patterns, so open the Patterns tab once after it, before using Ask Moosa on a pattern.
- "Answer the pattern before saving the goal" no longer applies. Since #182 the Patterns tab keeps "Fine for me" for a pattern a goal covers (it shows "You already have a goal for this" with the goal as a card that opens Goals, and keeps only "Fine for me": "Yes, help me" and "Tweak it first" are gone; `apps/mobile/components/patterns/PatternAnswers.tsx`). The reset always sets the delivery goal, so the delivery pattern is shown that way from the start.
- "Test with a fresh user if the number looks off" is replaced by a reset: it removes the stored AI goal decisions with the transactions (`packages/db/src/seed/v1/index.ts`), and since #185 a stale wrong one is overridden once the rules are sure.

**The profile page after a reset.** The reset deletes noticed habits (answered or not), patterns with their answers, purchase answers, Pause checks and reflections, and Moosa's messages; settings stay (`packages/db/src/seed/v1/index.ts`, `apps/api/test/demo-reset-routes.test.ts`). The first version of #184 said it keeps noticed habits: it does not. So straight after a reset "What Moosa knows about you" shows only the "Your usual" lines (the month, the biggest weekday, the top category; the wording is pinned in `apps/api/test/knows.test.ts`, her amounts are read in a live run), plus, since the v2 seed (#291), the persona's people, group, shared bill, pay and budget lines (the v1 seed keeps whatever budget the account had). With no lines and nothing under "New: is this you?" it shows "Moosa is still learning you. Come back after a few days of purchases." To get more lines on it:

- **A habit line ("You confirmed").** Habits are noticed when the app connects (`GET /api/chat/token`), at most once in 24 hours per user and server process (`noticeOnOpen`, in memory). After a reset, start the API again if the app connected within the last day, then open the app. Today's Moosa card says "I noticed something: … Is that you?" but only opens the profile page; the answer is given there, under "New: is this you?", with "Yes, that's me" or "Not quite". The line then reads "Noticed in your purchases. You said yes." Which habit is found and how it is worded comes from her data and Mistral: read it in a live run. The delay after connecting was not measured.
- **An answer line ("Your answers").** Answer a pattern: in Ask Moosa as in Optional beat 2 (after opening the Patterns tab once), or on the Patterns tab.
- **"At checkout".** Do one Pause with the reflection saved (not in demo mode).
- The "you most often said" line needs three answered purchases in 90 days (`ANSWERS_MIN` in `apps/api/src/lib/knows.ts`); do not plan on it.

Taking a line back: a habit asks "Stop using this?" first (button "That's not me"), a pattern answer is taken back at once, a person line says "Forget this".

What the #145 seed adds (all relative to the reset day, so it holds on any demo date):

- **Days far heavier than her usual**, not the weekly Tuesday: on 6 Dec these are Mon 30 Nov (booked until 19:30, Foodora at home after: the delivery is softened, the day shows 41, Steady), Fri 27 Nov, Wed 25 Nov, Mon 16 Nov and Wed 11 Nov (an evening session until 19:15–19:45, fast food on the way home).
- **Sunday-morning gym** once a week (5 Sundays, 1 Nov to 29 Nov), delivery at home after 4 of them. The Mon/Wed/Fri workouts are gone: with 18 training days, 3–4 convenience meals could never make a pattern (it needs 60% of the days).
- **Deadlines:** every other Thursday plus yesterday, as before; the second-latest Thursday deadline's delivery comes on its eve (Wed 18 Nov), which still counts for that deadline (D1).
- **Patterns the persona shows on 6 Dec:** Saturday bars, long Tuesdays (fast food, 5 of 6), and three care patterns: "You trained on 5 days in the last 6 weeks and ordered food delivery on 4 of them. Going counts. For next time, you could pack something to eat for after training." / "Your last 4 deadlines all ended in food delivery. For next time, you could pack something for those days, or keep an easy meal ready at home." / "Most of your long days end in fast food: 6 of the last 8. For next time, Tesco Expressz Kálvin tér near campus has a ready baguette for about 1 199 Ft, around 5 minutes' walk from campus."

What the v2 seed adds (#291; `packages/db/src/seed/v2`, the default for **Reset to seed** and `pnpm db:seed <email>`). It is v1 plus the rows below, all relative to the reset day. Nothing in it is scored: on 6 Dec yesterday reads **35, red** and the Patterns tab lists the same patterns as with v1 (`apps/api/test/demo-seed-v2.test.ts` checks both). `pnpm db:seed <email> v1` or `POST /api/demo/reset?seed=v1` gives the old persona; v1 does not remove what v2 added to income, people, check-ins and the budget.

- **Money in:** pay from a student co-op and an allowance from "Mom", three months each, so Money has income and the budget screen has a payday. Her own budget is 90 000 Ft a month.
- **People:** rent to a flatmate (answered, "Rent, my half"), three payments to one person and one unknown bistro (both unanswered, so they are "Who's this?" cards with a question and a pre-selected guess, no model call needed), and a "Balaton weekend" group with one payment and one repayment.
- **Shared bills:** Netflix is split with a friend (done), and a friend's repayment the day after a restaurant waits as a split offer.
- **A meaning question:** "You're paying for AI tools every month (Claude, ChatGPT, 16 500 Ft)…" with a monthly limit to accept. Accepting it adds a second goal, which moves the score until the next reset.
- **Check-ins:** 12 of the 14 days before yesterday have a feeling and tags. Yesterday has none.
- **Late answers:** a cinema and a canteen purchase are answered after their day settled (they teach, they don't score).
- **The question deck** has about 10 cards: 4 "Who's this?", 5 older purchases and yesterday's Wolt.

## The nudge beat (#272, 60 s)

Moosa steps in **before** the decision. Built to slot into [DEMO_FLOW.md](DEMO_FLOW.md) in place of its 1:15 friends beat (the first one that flow cuts), or to run on its own in Q&A. One phone (Expo Go), the persona after a reset. It needs no AI key and no `DECISION_API_KEY`: every line on screen comes from rules, `places.json` and a saved OpenStreetMap snapshot. **Not rehearsed on a phone yet**: Péter's two device rehearsals are open (see Open points).

| Time | Screen | Do | Say |
| --- | --- | --- | --- |
| 0:00 | Your days | Under "What your days do to your money", the first card: "Burger King, on long Tuesdays. Around 17:24, 5 weeks in a row", the dots, "Next: Tue. I'll nudge you at 16:39." | "Moosa noticed this on its own: Burger King on long Tuesdays, five weeks in a row. She never told it." |
| 0:10 | Demo controls | Long-press the avatar, **Demo controls**, **Play Tuesday 16:40**. Lock the phone (or stay: the banner shows in the app too) | "Let's jump to next Tuesday, 45 minutes before." |
| 0:20 | Lock screen | It buzzes in about 10 s: "Before Burger King today?", "Leves, 3 min walk, 1 890 Ft / Tesco Expressz Kálvin tér, 4 min walk, 1 199 Ft / Either keeps 1 460 Ft for your Japan trip." | "Before the decision, not after. Two real places a few minutes from where she usually buys, and what it means for her own goal." |
| 0:30 | Place card | Long-press the notification, **Show me**. Map with Burger King and Leves, "1 460 Ft", "toward your Japan trip", "About 6 300 Ft a month if Tuesdays go this way". Tap **I'll go here** | "No guilt, no blocking. A better option, and the choice is hers." |
| 0:45 | Demo controls, then Today | **Pay at Leves** (a bank notification for 1 890 Ft), swipe back to Today: "You picked Leves, 1 460 Ft back toward your Japan trip." (also under the goal on Goals) | "And it shows up where it matters: her goal." |
| 0:55 | | | "If she says 'It's fine', Moosa learns that too and never asks about this one again." |

Numbers are from the v2 seed on Sun 6 Dec (local API, rules only): usual Burger King 3 350 Ft, Leves 1 890 Ft, kept 1 460 Ft. They follow the demo date; read them off the screen.

**Before going on stage (nudge):**

- [ ] Expo Go has notifications allowed at the iOS level (the simulator check on 6 Dec found Expo Go reporting "granted" while iOS said denied; Demo controls then shows the reason), and in iOS Settings, Notifications, Expo Go, **Show Previews: Always**. Otherwise a locked Face ID phone shows only "Notification". Focus / Do Not Disturb off
- [ ] Reset to seed, then open Your days once (it stores the patterns the nudge needs)
- [ ] One "Play Tuesday" run after the reset, then reset again: "I'll go here" and "It's fine" stay saved until the next reset, and "It's fine" stops this nudge for good
- [ ] The first time, the Your days card asks "Turn on" before iOS asks for notifications: tap it in rehearsal, not on stage

**If it goes wrong:**

| What | Do |
| --- | --- |
| No buzz after 15 s | Demo controls shows why under the button: notifications off (Settings) or "Nothing to nudge about" (reset, open Your days, play again). Fall back to opening the card from the Your days pattern card: it is the same screen |
| Buzz but no buttons | Long-press the notification (buttons only show expanded). Tapping it opens the same card |
| "Also nearby" empty | Fine: the two named places carry the beat. It is filled from a saved OpenStreetMap snapshot when the live servers are busy |

## The trip beat (#269, 20 s)

Moosa sees a ski weekend coming and what it does to her month. One phone (Expo Go), the v2 persona after a reset. No AI key needed: the forecast, the month effect and the matching are rules.

| Time | Screen | Do | Say |
| --- | --- | --- | --- |
| 0:00 | Your days | Top card under "Coming up": "Skiing in Jasná", Fri–Sun in mid-February, "≈ 86 000 Ft", "12 000 Ft put aside · on track". Tap it | "She's going skiing in February. Moosa already knows what that costs her." |
| 0:05 | Trip | "What it could cost": travel, stay, food, lift pass. Then "Safe to spend 2 776 → 1 511 Ft a day until payday", "Japan trip next summer · still on track" | "From her own history first: food is raised because her last trip ran over. And what it does to this month, not a budget category." |
| 0:12 | Trip, bucket | The bucket: about 1 100 Ft a day until then. "Moosa keeps count. Your money stays where it is." | "A bucket, not a bank account. Moosa never moves money." |
| 0:16 | Back, "Last trip" | Tap "Balaton weekend": forecast against actual, "Food ran 6 300 Ft over. Moosa plans for it next trip." | "And afterwards it learns." |

Numbers are from the v2 seed on Sun 6 Dec with the demo balance (96 450 Ft) and payday on the 28th. They follow the demo date; read them off the screen.

**Backup beat (live add, about 30 s):** **+**, **A trip or a few days away**, "Síelés Ausztriában", three days in March, **Save**. The forecast shows at once, and its food line says "raised from your last trips".

## Fallback path

| If this fails | Do this |
| --- | --- |
| AI call is slow or down | Remove `MISTRAL_API_KEY` (and `DECISION_API_KEY` for the hard-day decision), restart the API: rule-based or mock answers are used. Say so |
| CSV import fails | Skip to simulator B and say what the head start does |
| Data looks wrong or the score is off | Reset to seed (hidden demo menu, or `pnpm db:seed <email>`), then open Today once |
| A new transaction is needed | Inject a fake bank notification (hidden demo menu: long-press the **profile avatar**, top right on Today, Goals or Patterns) |
| The bank connection fails or the test bank is down | Use the CSV head start and say the bank connection exists |
| MoosPause cannot reach the API | Turn demo mode on. The Pause still works, but the reason is **not saved**, so skip the 2:35 step |
| MoosPause does not trigger | Show the backup screen recording |
| The demo nudge comes back "Not sent" | The alert's `gate.reason` says why. `no_evidence`, `marked_fine` or `no_goals`: Reset to seed (not on stage) and send again, or skip the nudge. `"forced": false` in the alert: the app is an old build that does not send `force` (#114), reload it |
| Ask Moosa answers "I couldn't reach my brain just now, try again." or says it can only answer while "Let the AI read your purchase details" is on | Ask Moosa has no rule-based answer. Turn the setting on, or fix the AI key, and ask again; if it stays down, skip Optional beat 2 and say what it does. The first row of this table (remove `MISTRAL_API_KEY`) switches this beat off too |
| Ask Moosa asks "Which purchase do you mean?" | Name the shop: "the Wolt purchase was planned" |
| Ask Moosa says the purchase is already saved, or a card has no button | The Wolt was already answered, or you asked again before tapping the card. Reset to seed (not on stage), or skip the step |
| The morning flow doesn't open at 1:25 (already seen today) | On Today tap the slim "things left for yesterday" row: it opens the flow on the Wolt card, and the tap and the new number still show. Or, on Yesterday, tap the score for the sheet |
| Venue network is down | Run everything locally |

## Real vs mocked

**State on Sat 5 Dec, about 16:30, read from the code on `main` (4c947af); the bank, day card, check-in and app screen rows updated about 23:00 (a2e1bdf).** "On `main`" means merged; the full loop has still not been run end to end by someone who did not build it.

| Part | In the demo | State now |
| --- | --- | --- |
| Goal save and edit | Real | On `main`; also from Settings and by chatting with Moosa (#73) |
| Goals from chips and your own words (drafted by the AI, no review step) | Real, Mistral | On `main`; keyword rules without a key. **Not yet run against Mistral** (#18) |
| Daily score, four contributors, learning period | Real, deterministic rules | On `main` |
| Deciding which purchase counts toward a goal | Real: rules for clear cases, Mistral for unclear ones (with "purchase details" on); each answer stored | On `main` (#65, merged in #83); rules only without a key. **Not yet run against Mistral.** With a key the persona's 35 can move: re-check after the reset |
| Spotting planned exceptions in the calendar | Real: keyword list, plus Mistral for titles it misses (with "Let the AI read your calendar" on); each answer stored | On `main` (#65, #83); keywords only without a key. **Not yet run against Mistral** |
| What was behind a purchase ("planned", "treat"...) | Real; an answer returns the day's new score at once, three asks a day in all | On `main`: API (#65, #102) and the one-tap day card on Today (#107) |
| Morning check-in (how yesterday felt) | Real; never changes the score, the insight reflects it, the typed line is never sent to the AI | On `main` (#66). Needs `checkins` pushed |
| Score insight wording | Real, Mistral | Wired on `main`; rule-written text without a key |
| Pause question and saved reflection | Real | On `main`; Mistral wired, rule question without a key; the question knows your day and your limit (#71) |
| MoosPause checkout overlay | Real | On `main`; signs in to your Moosa account and saves to the server; demo mode is **off** by default (#21, merged in #60) |
| Bank CSV import | Real parser, invented sample file | On `main`; layouts not checked against a real export. Demo file: `tools/demo-csv/revolut-demo.csv` (#143) |
| App screens | Real | On `main`: onboarding with the bank connection as the main head start (#80), Today (#45, design pass #59), transaction detail (#48), Your pauses (#51), Patterns tab (#68), your week and the weekly check-in (#69), Settings (#73), Ask Moosa (#70), hidden demo menu (#50), Today's score reveal and day card (#101) |
| Transactions | **Mocked**: seeded persona, about 120 over six weeks | On `main` |
| Bank connection | Real app flow, **our own test bank with invented purchases** (disclosed; no Enable Banking in this step) | API (#49) and app (#80) on `main` and deployed; real banks for allow-listed accounts merged (#153); test bank step not yet rehearsed for the demo |
| Habits the AI noticed in your history | Real, Mistral; you confirm or reject each | On `main` (#80) |
| Bank notifications | **Mocked**: injector, a demo tool only. We do not read notifications and no longer plan to in the hackathon | On `main`, in the hidden demo menu |
| Calendar, deadlines, workouts, location | **Mocked**: seeded | Seed on `main`; real calendar sync is on `main` (#42), not in the script |
| Persona | **Mocked**: invented student | On `main` |
| Moosa's nudges | Real: rules decide, Clef and Mistral word it, delivered live and by push | On `main` (#57, #58); not in the script. The demo button skips Clef's verdict and the 2-a-day limit, not the evidence rules (#114). Without `DECISION_API_KEY` the text is the rule template with no "You said" goal line; with the keys the goal line shows only if Clef picks the goal |
| Places to eat near campus | **Hand-made list**, not live data: prices and hours checked 5 Dec, prices only from the places' own sites, posts and menus (Tesco's is its online-shop price); a place with no such price is never offered; some hours are from OpenStreetMap or an old delivery listing; walking times are estimates; no partnerships | On `main` (#72, #157, #156); shown on the nudge card, only to users whose purchases show they are on campus |
| Clothes shops near campus (#147) | **Hand-made list** (two shops, prices from the chains' own sites, hours from map listings), not live data; walking times from campus are estimates; no partnerships | On the Moosa card after a Pause where the user leaves a clothes basket ("If you still need something, …"). Not tied to the opening hours, since it is for another day |
| Patterns ("4 of your last 5 long Tuesdays") | The detector is real rules; the persona's habit it finds is **planted** in invented data | On `main`: API (#67) and the Patterns tab (#68); not in the script |
| Day load (how demanding a day was for this user) | Real rules, against her own usual days | On `main` (#145); reads the seeded calendar |
| Hard-day decision ("softened for a demanding day") | Real: Clef (the decision model) with `DECISION_API_KEY`, decided once per purchase and stored; **without the key the rule estimate decides** (the day's heaviness, pulled toward past answers) | On `main` (#145). Figures above are from the rule estimate. **Not yet run against Clef**: with a key, Mon 30 Nov may get the question ("ask") instead of the automatic softening. Needs `hard_day_decisions` pushed |
| Care patterns (hard days, training days) | Real rules on the day load and workouts; the persona's habits are **planted** in invented data | On `main` (#145), on the Patterns tab |
| Gym (membership, "Trained today", Sunday question) | Real: the membership is read from purchases, training days only from the user; the persona's membership payment and workouts are **seeded**; the Sunday push is a demo trigger | On `main` (#145). Needs `gym_checkins` pushed |
| Ask Moosa cards (what was behind a purchase, a pattern marked fine, goals) | Real: Mistral reads the question, you confirm a card, rules save it. Needs "Let the AI read your purchase details" on; no rule-based fallback | On `main` (#146, #197, merged in #208). **Not yet run against Mistral** (#197 left it for a check on production). Not in the three minutes except Optional beat 2 |
| What Moosa knows about you (Settings) | Real: built from her habits, pattern answers, Pause reasons and usual figures; the persona's lines come from invented data, and habit and answer lines exist only after someone confirms them | On `main` (#144, #189). Not checked on a phone when #189 closed; the pattern-line ordering has not run against a database |

## Open points

- [x] Sample CSV: `tools/demo-csv/revolut-demo.csv` runs from Mon 26 Oct to Sat 5 Dec (#143). If the demo day moves, regenerate it (see Before going on stage)
- [x] "Show the saved reflection" (2:35): the Your pauses screen (#51), reached from Today by the "Your pauses" row under the purchases
- [ ] Bank step: where it goes in the three minutes, and one rehearsal of it with Moosa Test Bank on its own account (#46 is closed)
- [ ] Goal drafting has not been run against the real Mistral model (on #18's checklist)
- [x] The persona's goal: the reset now replaces the account's goals with exactly limit, delivery, 10 000 Ft a week (#143)
- [x] Red tier label: decided in #109, the app keeps the API words In rhythm / Steady / Off rhythm
- [ ] Two simulators or one with an account switch: rehearse and keep what fits in 3 minutes
- [x] Patterns and nudges stay out of the three minutes; show them in Q&A if asked (Péter, 5 Dec)
- [ ] Optional beat 2 (Ask Moosa cards and the profile page, #196): decide whether it goes into the three minutes, and time it (about 50 s is an estimate)
- [ ] Ask Moosa cards and the "last month" answer have not been run against the real Mistral model (#197)
- [x] Numbers for the day card, "Planned it" and "Fine for me": measured by rules and written into the presenter notes
- [x] The script shows the reveal and settle moment at 1:25
- [x] A reset no longer keeps the morning check-in: the v2 seed (#291) replaces check-ins with the persona's, none for yesterday (`packages/db/src/seed/v2/index.ts`)
- [ ] "What Moosa knows about you" on a phone: not yet looked at (#189), including what a habit line looks like after a confirmed habit

## Before going on stage

- [ ] Database schema pushed for everything merged (`pnpm db:push`); #145 adds `hard_day_decisions` and `gym_checkins`, #66 adds `checkins`
- [ ] Reset the persona to seed on the demo morning, **after the last rehearsal** (hidden demo menu or `pnpm db:seed <email>`). Since #143 a reset gives the same state every time: the persona's purchases, calendar and workouts, exactly two goals (limit, delivery, 6 500 Ft a week, and saving for the Japan trip; any other goal on the account is removed), and no Pause checks or reflections, purchase answers, Moosa messages (so the 2-a-day nudge limit starts again), noticed habits or cached reviews. Since the v2 seed (#291) it also replaces check-ins and the budget with the persona's, so yesterday's morning check-in card is back after every reset (the v1 seed keeps both). Rehearse the Pause on another account if you don't want to reset afterwards
- [ ] The reset does not clear Moosa's chat on the phone: if rehearsal nudges or Ask Moosa messages still show, use "Clear conversation" on the Moosa screen
- [ ] After the reset, open Today once on simulator B and wait for the morning flow (with a Mistral key the first review waits for Mistral). Check step 1 shows red with the delivery reason, then tap **Skip** (answer nothing)
- [ ] Then, right before going on stage: long-press the profile avatar, **Reset to seed** again, and **stay on Demo controls**. The morning flow (and its count-up) plays once per day on a phone; the check above used it up, and this reset (from the demo menu, not `pnpm db:seed`) brings it back. Swipe back to Today at 1:25
- [ ] Do not answer "How did the day feel?" (flow step 2) on the persona on the demo day: the v1 seed does not remove it, and the insight then starts from it. On stage, skip the feel row and go straight to **Next**
- [ ] Numbers at 1:25 and 1:40 were read off the screen on 6 Dec after #316 (v2 seed, local API, rules only): 31, then 34 after Rough day, "26 below your typical day". Read them again on the stage build after the last reset
- [ ] If a tap does nothing right after a screen appears (seen a few times in the simulator on 6 Dec, cause not found), wait a beat and tap once more; don't double-tap
- [ ] Expo Go's floating blue gear (its "Tools button", not ours) is off on simulator B and on any phone shown: tap it once, scroll the sheet, switch **Tools button** off. Shaking the phone (or Cmd+D on the simulator) still opens the menu
- [ ] Reduce Motion off on simulator B, or the count-up and the card's motion become fades. The simulator has no haptics: do not mention them
- [ ] Simulator A: allow notifications before going on stage. The app asks as soon as the account has a goal, so the prompt would pop up during onboarding or over the first score. Sign in once with any account that has a goal, choose Allow, sign out; the permission stays with the app until it is reinstalled
- [ ] Simulator A: put the demo CSV into Files. If the demo is not on Sun 6 Dec, regenerate it first: `node tools/demo-csv/make.mjs` (runs up to yesterday; or give the last day, e.g. `node tools/demo-csv/make.mjs 2026-12-05`). Drag `tools/demo-csv/revolut-demo.csv` onto the simulator window, save it to On My iPhone in Files, and check it shows in the bank step's file picker
- [ ] Simulator A: signed out, on the welcome screen; the name, email and password for the sign-up ready to paste
- [ ] If the nudge is shown: send it once from the phone on the server and app build used on stage (#114; not yet tried on a phone), then reset. "Fine for me" on any fast food pattern (Optional beat 2 does this on long Tuesdays) stops this nudge until the next reset, so send the nudge before that tap
- [ ] If Optional beat 2 is used: open the Patterns tab once after the reset (the reset deletes the found patterns and Ask Moosa needs them); "Let the AI read your purchase details" is on and the AI key works; the Wolt purchase, the day card and the Tuesday pattern are unanswered (reset after the last rehearsal); say the two sentences once on another account first to check Moosa names the same purchase and pattern
- [ ] If the profile page should show a habit line: restart the API after the reset (habits are noticed once a day per server process), open the app, and confirm the habit with "Yes, that's me" on the profile page before going on stage
- [ ] Two clean run-throughs by someone who did not build that part
- [ ] `pnpm typecheck` and `pnpm lint` pass
- [ ] Backup screen recording made

## Backup recording: shot list

**Not recorded yet** (#23): it needs the full loop running. Record after the Saturday integration, on the same seeded data as the live demo. Screen capture only, no voice; one take per shot, joined into one video of about 2 minutes.

| # | Screen | Shot | Length |
| --- | --- | --- | --- |
| 1 | A: onboarding | Get started, create the account, type "Less food delivery, 10 000 Ft a week" in your own words (no chip), Continue | 20 s |
| 2 | A: bank to done | Bank step with the sample CSV (or connect Moosa Test Bank), the summary, Skip the calendar and location, Open Moosa, land on the first score | 20 s |
| 3 | B: Today | The score counts up, then one answer on the day card (**Rough day**) | 15 s |
| 4 | B: breakdown | The four contributors with their reasons | 15 s |
| 5 | B: transaction detail | The late delivery with its context chips | 10 s |
| 6 | Chrome | Delivery order, click to checkout, MoosPause opens | 15 s |
| 7 | Pause | Read the question, type one sentence, choose **Leave it** | 15 s |
| 8 | B: app | The saved reflection on Your pauses | 10 s |

Rules: a caption on the first frame, "Demo data: invented persona, test bank"; no real names, emails or bank details on screen; hide the simulator's status bar notifications; check the persona shows the same score as on the demo day. Keep the file on the presenting laptop, outside the repo.
