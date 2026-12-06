# Moosa: consent wording and what we may connect (#54)

**Parked on 5 Dec:** the terms and legal follow-ups (email to Enable Banking, lawyer questions) are not needed for the demo. A real product would need a full contract with an open banking provider; come back to this then.

Draft, Sat 5 Dec 2026. Facts read from the code on `main` (fcfe47e); the running server was not inspected. **Not legal advice.** Team to confirm: Péter or Márk for the facts, a lawyer for the points at the end.

## What is allowed now

| Who | May connect or upload | Why |
|---|---|---|
| Anyone | **Moosa Test Bank**, built into our server: no login, invented purchases | No bank and no Enable Banking is involved |
| The person who registered the production application and linked the accounts | Their own real accounts | Same terms: evaluation or personal use, linked accounts only |
| Another team member, through someone else's application | **No** | The terms exclude accounts that are not the registrant's own |
| Anyone outside the team (including the user tests in #23) | **No real bank, statement or calendar.** Use the demo persona or a made-up file | No consent screen, privacy notice or account deletion yet |

Consequences for #46:

- Everyone is offered Moosa Test Bank (`apps/api/src/lib/bank/demo.ts`). Enable Banking's sandbox is no longer offered, because its test bank needs a sign-in of its own.
- A production application's real banks are seen only by the allow-listed user ids (`EB_ALLOWED_USER_IDS`). Each connection stays with the setup it was made with.
- A real account in the demo must belong to whoever registered the application.
- Never set `EB_SANDBOX=true` with a production application: it opens the connect button to every user.

## Facts the wording rests on

### Bank connection

| Topic | What the code does |
|---|---|
| Access | Reads account details and transactions. No payment calls. Balances are not requested |
| Received | All transactions of every account shared at the bank login, **including income and transfers**: 89 days on the first sync |
| Stored per purchase | Amount, currency, date (a time only sometimes), merchant name or, without one, the payment note, category, fixed-cost flag. Money moved to a vault or broker is stored as "Saved / invested"; money back from a vault as money in "From your savings". Card, account and long reference numbers are removed from the text |
| Stored per income (#199) | Amount, currency, date, the payer's name as the bank gives it (or the payment note without card, account and long reference numbers), a category (guessed from words or a regular rhythm, or the user's answer). Shown to the user only; context only, never moves the score |
| Stored per person (#199) | The user's answer about someone they pay or are paid by: a key made from the name (letters and digits of it, so the name can be read back from it), the category, the user's own words (up to 280 characters, #235) and, for a shop the user said serves one of their goals, which goal (its purchases then count as planned); and whether the answer is about a shop rather than a person (#232, see "Names of people") |
| Stored per payment (#234) | What the user said about one payment, for that payment only. For a payment out: its own category, the user's own words (up to 280 characters) and the trip or event it belongs to (the user's list of trips and events is stored by name, up to 60 characters each). For money in: only its own category (a repayment linked to a purchase becomes "Paid back to you") and "Not a split" when the user turns a split offer down; never words. For a shared bill: which money in paid back which purchase and how much, or only the amount when a friend paid back in cash. What the payment's category and bill flag were before the user's answers, so that taking an answer back puts them back exactly. All of it is deleted with the payment (so a removed bank connection takes it along with its purchases and money in) and with the account |
| Not stored | Moves between the user's own accounts (exchange, top-up), except moves to or from a vault or broker, which are stored as "Saved / invested" or "From your savings", cancelled payments, account holder name, full account number |
| Limit of the filter | Transfers are recognised by words. One without them is stored as a purchase and can contain a private person's name. Since #199 the app asks "Who's this?" about it, and its name is masked before purchases go to an AI: replaced by your own words for that payee, else "a friend", else "Bank transfer"; companies are never masked (see "Names of people" below) |
| Stored per connection | Bank, country, consent end date, Enable Banking session id, per account the last 4 characters, currency and a hash of the account number (a hash can be guessed, so it is not anonymous), a hash of each entry reference |
| Sent to Enable Banking | When you start the request: your IP address and browser or app details |
| Refresh | When the app opens, and every 6 hours without it |
| Duration | The bank's consent, 90 days at most. Expiry stops reading; **stored purchases stay** |
| Disconnect | Asks Enable Banking to end the session and deletes the purchases the connection added. Purchases that were already there from a file stay. Daily summaries already computed can remain until recalculated |
| Disconnect in the app | **Not there yet.** The API has it; the screen is #53 |
| Bank choice in onboarding | The bank screen shows "Connect" (the AI may read purchase details) and "Connect without AI" and no disclosure line; the "Before you go" screen, shown after picking a bank, still carries the note, in its "What Moosa reads" pop-up. The choice is saved as "Let the AI read your purchase details". Settings shows "Connect and let Moosa learn from it" / "Connect without AI". **Pending Márton's OK.** |
| Enable Banking | A Finnish account information provider supervised by the FIN-FSA. Its [end-user terms](https://tilisy.enablebanking.com/terms) say account data passes through and is not stored there. Access can be withdrawn at [Data Sharing Consents](https://enablebanking.com/data-sharing-consents/) |

### Location (#147)

"Use your location when Moosa speaks up" in Settings, Privacy, is off by default and kept on the phone only. The phone asks for location permission (while using the app, never in the background) only when you turn it on in Settings, or when you tap "Allow location" on the onboarding location step; a granted prompt turns the switch on. With it on, the phone reads its position when you open the app or bring it back to the front, and sends it to our server (in the request body, not the address) so Moosa can name a cheaper place a short walk away if it speaks up. The position itself is never stored, logged or sent to anyone else (not to Mistral or the Clef model). The suggestion Moosa writes, naming a place and the walk in minutes near you, stays in your Moosa messages like any other message. With it off, or if nothing fitting is open near you, Moosa names places near campus. When you leave a clothes order at a Pause, Moosa may name a cheaper clothes shop near campus for another day. It is picked on our server from the basket total and your recent shops, and nothing goes to an AI or to the shop.

### Other data

| Data | What the code does |
|---|---|
| Statement file | File not kept. Purchases and import counts stored. For an unknown layout, column names and 3 masked rows can go to Mistral |
| Phone calendar | Titles and times, last 90 and next 30 days, **stored on our server**. Once connected, the app sends them again each time it opens, when they changed, so edits and deletions on the phone reach the server (#275) |
| What you do (onboarding step and Settings) | The chips you pick or type ("Studying", "Climbing") are stored on our server with your profile. They are not sent to any AI service and not yet used for the score: the only readers are the profile read and write and a flag that says whether any are saved. The step can be skipped |
| Calendar link | The private link itself and its events are stored; the server fetches it again |
| Pause (MoosPause) | Shop site, page title, items, total, the question, your reason and decision are stored |
| Account | Name, email, hashed password; sign-in sessions keep IP address and browser details |
| AI (Mistral, only if the server has a key) | Goal text; goals, items and total at a Pause; score summaries with spending totals. With "Let the AI read your purchase details" on: purchases the rules can't place (merchant name or the statement text without numbers, and category; no amounts or dates) with the goal's words, to decide what counts toward a goal. Also with that switch on: **the note you write on a purchase** ("What was going on?", #65), with that purchase's merchant, amount, currency and category, the kinds of that day's calendar events (no titles) and your goals' words, so the AI picks the closest answer (planned, needed, rough day, treat or impulse); only the picked answer moves points, and with the switch off the note is kept without an answer. Also with that switch on: the next purchase after a nudge (merchant name and category, no amount) with that nudge's goal words, to word the line saying it fits your goal (#141). With "Let the AI read your calendar" on: **calendar event titles** the keyword list misses (no times or dates), to spot birthdays, trips and other special days. Only the decision is stored (the kind, with a hash of the title). Shop names the rules don't know go to the Clef decision model once (merchant text only, no amount or date), only with "Let the AI read your purchase details" on and never for a name that reads like a person's; the answer is stored without any user link and used for every user |
| Calendar titles to the AI | **Changed 5 Dec, decided by Péter for the hackathon (#65):** replaces the earlier rule that no calendar title goes to the AI (PRD §9.2, #57). A separate switch, on by default; the user picks it when connecting a calendar in Settings ("Connect and let Moosa understand my days" / "Connect without AI"). Onboarding does not ask: its calendar screen offers "Use my calendar app" or "Add a calendar link", and both turn the AI reading titles ON (saved before connecting), with no disclosure line there; the user turns it off in Settings. **Pending Márton's OK.** |
| Second AI service (berget.ai, the Clef decision model) | Only if the server has `DECISION_API_KEY`; the production compose file passes it since 5 Dec (#114), because without it Moosa never nudges. Before a nudge: the weekday, time of day, hours booked today, when your last event ended, whether you trained, hours since your last food purchase, whether a deadline is near, what you spent today, how many nudges you got today, how often this situation ended in which category, and your goals' words. Only while "Let the AI read your purchase details" is on: for the next purchase after a nudge, its merchant name and category with that nudge's goal words (#141; off, nothing about that purchase is sent and Moosa shows the plain purchase line), and the merchant text of an injected notification the rules can't place, to pick its category. "What was this?" cards (#235), only while "Let the AI read your purchase details" is on: for a shop Moosa can't place, its name (the same names goal matching sends; a name that reads like a person's never), how many payments, the typical amount and currency, the times of day (morning, evening…) and your goals' words, to pre-select the likeliest answer and to offer "Toward <goal>"; for a payment to a person or money in, only how many payments, the typical amount, currency and times of day, **never the name**. When you answer in your own words without tapping an answer: your words (and the shop's name for a shop), to file them under the closest answer. Stored: only the probability per answer (`teach_guesses`), never what was sent. With the switch off nothing is sent: the card offers your usual categories and words alone are kept without an answer |
| Hard-day decision (berget.ai, the Clef decision model, #145) | Only if the server has `DECISION_API_KEY` **and** "Let the AI read your calendar" is on. For each purchase that cost points on a day demanding for you (quick food, coffee, delivery or a ride, not a big spend), once: how heavy the day was (0–1) and how sure that is; the day-load facts made from your calendar ("Booked until 19:00, 2½ hours later than you usually finish", a deadline due today or tomorrow; never event titles); the purchase's category and kind, its time of day and local time; its amount relative to your usual for that category ("1.1× your usual"), never the amount itself; your past answers in similar situations in your own words as you tapped them ("Rough day", "Just wanted it", …) with their category, time of day and heaviness, at most 8, no merchants and no notes; and the merchant name **only** with "Let the AI read your purchase details" on. With the calendar switch off **nothing is sent**: a rule on our server decides. Stored: the probability, the day's heaviness and confidence, and whether the model or the rule decided; never what was sent. **Lawyer should confirm** (see "For a lawyer", 8) |
| Ask Moosa (chat) | Your questions and Moosa's answers and cards are stored by the chat service (dotwire). With "Let the AI read your purchase details" off, Moosa says it needs the switch and nothing goes to either AI service; taps outside the conversation (see below) still work and send nothing to an AI. With it on, each question goes to Mistral together with: the last few messages before it (yours and Moosa's, at most 6, sent within minutes of each other); the date and the moment you ask (weekday, time of day, hours booked today, whether it is a long day, whether a deadline is near, whether you trained today, what you spent today, what you usually buy at this time); the reviewed day's score, its reasons, goal check-ins with amounts, today's room and that day's insight, and the week's scores; check-in feel and tags (never the sentence); `told`: your own words on purchases, on one payment (#234) and on people, with what they are attached to, never the other person's name, the names of your trips and events with how many payments each holds and their total, and the told lookup across all stored history; companies named by brand; your confirmed habits; your month in numbers (budget and who set it, regular income, spent this month without bills, days left, next payday, the kinds of income; no payer's name); up to 40 purchases of the last 7 days, bills left out (shop name, category, amount, currency, day and time, and the answer you picked about what was behind it); a purchase friends paid part of (#234) is sent at your part, here, in lookups and in the period summaries below, and here and in lookups also with the amount that left your account; your goals; and the patterns Moosa noticed that you have not marked as fine, each with your answer. With "Let the AI read your calendar" on, it also gets **your days in numbers** (#239): per weekday over the last 6 weeks, the average hours booked, the average spent per day and how many of those days were booked past 6 pm, and the app's busy-and-free-day comparisons as sentences; never event titles. With "Let the AI read your calendar" off, the hours booked, the long day, the deadline, what you usually buy at this time, your days in numbers and the patterns found with your calendar (long days, days booked past 6 pm, deadlines and the days before them) are left out; other patterns and the score's reasons, which can be worked out from your calendar, are still sent. Event titles are never sent. A reason can name a demanding day from your calendar ("Booked until 19:00"), the kind of special day ("birthday"), or say a purchase was "Fine for you". A purchase with no category, or "Other", is sent without a shop name, and a payment to a person is sent as your own words for them, or "a friend". Other shop names are sent as Moosa cleaned them, unless they are longer than 40 characters or hold a long number. With each question Mistral also receives a summary of the period the question is about (#224; the last 30 days when it names none, any period you have purchases for, and a second period when you compare two), worked out on our server: what you spent, how many purchases and your bills' total; spending per category and per shop; the 5 biggest purchases; up to 5 purchases that look most like impulse buys, each with why (your answer about it, a habit Moosa noticed that you have not marked as fine (only with "Let the AI read your calendar" on, as a habit can be worked out from your calendar), late at night, several times at one shop that day, or much bigger than your usual purchase of that kind); the same totals for the stretch before (your "usual") and for the compared period; the 5 busiest days, each with what was going on: whether you trained, how you said the day felt and its tags (never your sentence), the day's score and, with "Let the AI read your calendar" on, up to 3 of its reasons, the hours booked, whether it was a long day, whether a deadline was near and the kind of special day ("trip", "birthday", never the event title); spending per weekday; the purchases themselves when the period is a week or less and the question names no shop, category or label (up to 40: shop name, category, amount, day and time, and your answer about each); totals for the payments you labelled, under your own words for them (for example "my half of the ski trip"; your words are sent as you wrote them, so a name you typed into them goes too, while the payee's name from the bank never does); and the trip days in the calendar with what you spent on them. The question's words decide which shop, category or label is looked at more closely, with up to 25 of its purchases. If Mistral does not answer, Moosa answers from that summary itself, and nothing more is sent. When a question needs it, Mistral also receives one of these instead: the same summary for another period; one past day of the last 4 weeks, with the same breakdown and that day's purchases; or the shop site, your decision and your reason at the last 10 Pauses (each with its day). When you ask for a goal or a change to one, say you want to spend less or save, ask for saving tips or a plan, or answer Moosa's "By when…?", the question, those last few messages and today's date also go to Mistral to draft the goal. When you tell Moosa what a payment was or ask it to change something (#232: one payment's category, words or trip, every purchase at a shop, a shared bill, what some money in was, a cash purchase to add, a check-in, your budget, a trip's name, or taking a change back), a second Mistral call gets the question, those last few messages, today's date, the purchases you may mean, the names of your trips and events and the list of categories. The purchases are the up to 40 above and up to 20 older ones of the last 92 days that your words name by amount, by shop, or by a word of a person's name as the bank gives it; each is masked as above and marked when your words name it or when it is the one open on your screen. The match on a person's name happens on our server, and only the masked purchase goes. Money in is never sent: our server finds it by the amount and day you give, or by a word of the payer's name, and asks which one when more than one fits. The model only points at a purchase and says what to change; every amount on Moosa's card comes from our database, and nothing changes until you tap. In the last few messages sent with later questions, a card about a split or about money in goes as its question and title only (its detail can name money a friend sent back, or the amount and day of money in), and Moosa's question asking which money in you mean is left out. Only your own messages (the question and your last few) go to the second AI service (berget.ai, the Clef decision model), and only if the server has `DECISION_API_KEY`. Moosa's cards, with the purchase they name, are stored by the chat service like any message and removed by Clear. Since #232 every change Moosa makes answers with a result, stored the same way: what was done, the change that would undo it, and a hash of what it changed, so an older change is never undone over a newer one; Undo works for 24 hours. The undo names payments, purchases and goals by their id and holds what you had set before (a category, your own words, a trip's name, a goal, a check-in's feel and tags, or the budget; for a removed cash purchase its amount, name, category and day, with a name that reads like a person's as "a friend"); never a payer's name from the bank or a person's key. The stored undo is never sent to an AI: the last few messages sent to Mistral hold only a result's text. A tap outside the conversation (a split offer on Today or on a purchase's screen, "Not a split", "For this payment", Undo on a purchase's shared part) and Undo under Moosa's result are sent to your one Moosa conversation (the Ask Moosa thread) as messages too, stored by the chat service and removed by Clear, so every change is logged there. A tap holds the payment's id and what you picked (a category, your own words, a trip's name), never a payer's name or a person's key, and sends nothing to an AI. A card that changes one payment out stores your chat message (the first 280 characters) as that payment's own words; a card about money in stores no words. A cash purchase added from a card is stored with its amount, the name you gave it, its category and the day, without a time. A purchase card you confirm stores your chat message (the first 280 characters) as that purchase's note, with the answer you picked, and both stay after Clear. **Clear** on the Ask Moosa screen removes the stored messages from the chat service, Moosa's lines included, and blanks the main text of Moosa's lines in our database (#119); the evidence line under each, what it was about and whether you followed it stay. A message the chat service is not allowed to remove stays, and the app says how many. |
| Habits Moosa noticed | Moosa looks for new habits again after onboarding: when the app opens, at most once a day, once you have answered every habit it showed and at least 10 new purchases have arrived since the last one. As in onboarding, with "Let the AI read your purchase details" on, Mistral gets the habits Moosa's rules counted in your purchases, your goals' words and your newest 400 purchases (date, weekday, shop name, category, amount, whether it is a bill; no times). A purchase with no category is sent without a name, and a payment to a person as your own words for them, or "a friend". Bills are included, so a bill paid to a person, like rent to a landlord, is sent with their name unless you told Moosa about them. With the switch off, Moosa words the habits by its rules and sends nothing to an AI. The habits and your answers are stored on our server. Each new habit question, with its evidence, is also stored by the chat service (dotwire) in your Ask Moosa conversation; it is removed there when you answer it (if it is among your last 50 messages there) or by Clear. A new habit is shown as a question on Today; Moosa asks before it uses one, and a habit you have not answered is not used anywhere. |
| What Moosa knows about you | The profile page is put together on the server, each time you open it, from data already stored there (habits you confirmed and ones waiting for your answer, your answers about patterns and purchases, your Pause decisions and reasons, the people you told Moosa about, your money in and budget, your usual spending, your trips and events with their totals, and the purchases you share with someone, #234). It is not kept on the phone. Opening it sends nothing to an AI service. |
| Morning check-in (#66) | How you said a day felt (one of five words), up to three tags and an optional sentence are **stored on our server**, one per day, and kept until you change them or delete the account. They never change the score. With "Let the AI read your purchase details" on, the word and the tags go to Mistral with that day's score summary to word the insight, and to Ask Moosa when a question is about that day or a period that holds it (#224); the sentence is never sent to any AI service. Péter accepted storing mood and stress on the server for the hackathon on 5 Dec. |
| Moosa's step on Today (#266) | When you answer Moosa's step ("I'll try it" or "Not for me", with an optional one-tap reason), we **store on our server** the step's words, what it is about (a shop name, a spending category or a goal's words; never a person's name, since steps are built from purchases and goals only), your answer and reason, and, after the day, whether it happened (worked out from that day's purchases, or your own "Did you?" answer). Kept until you delete the account. On the day a step you ticked is for, Moosa sends at most one push around 18:00 (only with push on, and within its daily nudge limit). These lines are shown on What Moosa knows. Nothing is sent to an AI today; once the Ask Moosa pipeline adds `commitmentsFor` (#262), Ask Moosa gets the last 14 days of these lines, with the same "Let the AI read your purchase details" switch as the rest of its context. |
| Goal chat | What you write in "Change your goals" and the goals Moosa drafts are stored by the chat service (dotwire), with a note of which drafted goal you added. The new message and the few sent just before it go to Mistral, as goal text already does. **Clear** in the goal chat removes the stored messages from the chat service (#119) |
| Gym (#145) | A gym membership is read from your purchases (the merchant and the monthly amount), not stored separately. **Stored:** your "Trained today" taps (as a workout for that day) and your weekly answers to "Did you get to the gym this week?" ("A few times", "Once", "Not this week"), with when you were asked, when you answered and whether Moosa mentioned the membership's cost. The weekly answers go to no AI. A "Trained today" tap reaches the second AI service only as the yes or no "whether you trained" listed above |
| Your days (#239) | Shown only to you in the app: each day's calendar events with their titles and times, your recorded workouts and your purchases, side by side, plus the patterns and busy-and-free-day comparisons Moosa counted from them. Nothing new is stored: it is read from the calendar, workouts and purchases already listed above. No AI is involved in showing it. A pattern's sentence is written by the rules. The AI (Mistral) may reword it from the situation ("long Tuesdays"), the category and the counts, never titles; with "Let the AI read your calendar" off, a pattern found with your calendar keeps the rules' words and nothing about it is sent. **Not me** on a pattern is stored as your answer and hides only that pattern; it changes no score |
| Your days: plan, tell, learn (#268) | **Stored:** events you add in Your days (in the calendar events table, marked as yours, with their titles and times) and purchases you add by hand, like any other; each sentence you tell Moosa about a day, in your own words (`day_told`), kept until you delete the account; and what the AI wrote about your days (the insight cards, a past day's conclusion, cost lines) with a hash of the facts it was given (`day_writings`). Titles of events you add count as calendar titles everywhere below. **To the AI (Mistral, only if the server has a key):** the sentence you tell Moosa, with the day and its weekday, to read events and purchases from it for you to confirm; people's names are replaced with "someone" first (your payees who are people, by the names your bank shows), and nothing is saved until you confirm. Plan items and a past day's conclusion: titles only with "Let the AI read your calendar" on, shop names only with "Let the AI read your purchase details" on, amounts as rounded figures. The insight cards ("What your days do to your money"): the facts behind each card, worked out on our server (busy-and-free-day figures and the hours booked on the coming day, a pattern's situation, category, counts and costs, how many events or purchases you added this week, your goals' words); the busy-and-free-day card, a pattern found with your calendar and the titles of events you added only with "Let the AI read your calendar" on; a shop name (words holding a digit removed, never one that reads like a person's name) only with "Let the AI read your purchase details" on. With a switch off, that card keeps the rules' plain words. "What Moosa knows" shows what you added and your latest told sentences to you only |
| Retention | Nothing is deleted automatically. The Ask Moosa conversation and the goal chat can be cleared by hand (see the rows above) |
| Delete the account | **Delete my data** in Settings (#120): ends every bank session and signs you out at once; the account and everything stored with it are deleted after 7 days, unless you sign in before then and keep it. See "Delete my data" below |

## The wording

For the bank step (#46) and the connections screen (#53). Replace `[contact]` before use.

### Test bank (the demo)

> **This is a test bank.** Its purchases are made up. Nothing from your real bank is read.

### Real bank, before the bank login

> **Connect your bank**
>
> You log in at your bank. Moosa never sees your bank password and cannot move money.
>
> **What Moosa gets:** the transactions of the accounts you choose, going back about 3 months, and new ones while you stay connected.
>
> **What Moosa keeps:** your purchases and money in (amount, date, the shop or person, category) and the last 4 characters of each account. Moves between your own accounts are left out.
>
> **Who else is involved:** Enable Banking, a licensed provider in Finland, connects to your bank. It receives your IP address and device details when you open or refresh Moosa. Moosa's AI (Mistral) can receive spending totals to word your score.
>
> **How long:** access lasts up to 90 days. What Moosa has stored stays until it is deleted.
>
> **To stop:** withdraw access at enablebanking.com/data-sharing-consents. To delete what Moosa stored, write to [contact].
>
> Responsible for your data: the Moosa team, [contact].
>
> [ Continue to my bank ] [ Not now ]

Once #53 is on `main`, replace "To stop" with:

> **To stop:** disconnect in Moosa at any time. This also deletes the purchases the connection added.

### Calendar (add to the existing text)

> Event titles and times are stored on Moosa's server until you remove the calendar.

With the AI choice (#65), also:

> If you let Moosa understand your days, an AI (Mistral) reads your event titles to spot birthdays, trips and other special days. You can turn this off in Settings.

For a link, add: "Moosa also stores the link."

Settings → Connections (#92) asks the same choice when the first calendar is connected there, with the sentence above, and the calendar sheet says which way it is now.

### "Let the AI read your purchase details" turned off (changed 5 Dec, #92)

Nudges don't follow this switch (`apps/api/src/lib/moosa/nudge.ts`, `speak.ts`): the decision model (berget.ai) and Mistral still get today's spending, hours since the last food purchase and the usual category in this situation. The next purchase after a nudge (its shop name) goes to them only with the switch on (#141, PR #160). The earlier lines "the AI doesn't see your purchases" and "No AI reads them" were not true, so they now say:

> It's off: your habits, insights and Pause questions use simple rules, without the AI. Nudges still use the AI with your day's spending and usual spending categories, never shop names.

> (Before the bank login, after "Connect without AI", "Where it goes":) Your purchases are stored on Moosa's server. Only nudges use the AI, with your day's spending and usual spending categories, never shop names. You can turn this on in Settings.

**Lawyer should confirm:** whether nudges may keep using purchase-derived data while this switch is off, or whether the switch has to turn nudges off too.

Check before using it: removing a calendar is on the onboarding step; a screen for later is #53.

### Statement import (replace the existing text)

> Export a CSV file from your bank's app or website, then choose it here. Moosa keeps your purchases (when, how much and where) and leaves out income and recognised transfers. The file itself isn't kept.

### Shop names and meaning groups (#264, 6 Dec)

With "Let the AI read your purchase details" on, a business's merchant text (card and account numbers already removed) goes to the AI, which writes its clean name, its meaning group and whether it is a person. The results are kept for all users, with no user id. Questions to the user send business names, totals, counts, categories and meaning groups, never a person's name or the user's own words. With the setting off, nothing is sent; answers already saved may still apply.

### Incomes and people (#199, 5 Dec)

What changed: money in is now kept, and the user can say who someone is. The phone's consent text now says (`apps/mobile/lib/onboarding/bank-consent.ts`, "What Moosa keeps"):

> Your purchases and money in: when, how much, and the shop or person. Moves between your own accounts and your full account number are left out.

and for a statement (`onboarding/purchases.tsx`):

> Moosa keeps your purchases and money in: when, how much and where. Moves between your own accounts are left out, and the file itself isn't kept.

Words that change the meaning: "money in" (was "Income … left out"), "the shop or person" (a person's name is now knowingly kept).

**Names of people.** A person's name is never meant to reach an AI (decision D2, #199). In code: a payment to a person is masked unless a brand matches the raw bank text at a word start or a legal suffix shows a company. The masked name becomes the user's own words for that payee ("my flatmate, we split dinners"), else "a friend", else "Bank transfer". In Ask Moosa's purchases and lookups, the user's own words for one payment (#234) come first: they replace the name on that payment before the words for the payee. Once any payment to a person has its own purpose, that person's name is hidden on all their payments. An answer saved through Moosa for every purchase at a shop (#232, "everything at Mammut is fitness") does not hide the shop's name when the AI could already see it; a name that was hidden stays hidden. Companies are never masked. Incomes never go to an AI, except as numbers in the month's budget (income per month, payday) for Ask Moosa. Which AI paths apply the mask is listed in the #199 pull request.

**Lawyer should confirm:** that keeping the names of people the user pays or is paid by, to show them back to the user only, is covered by the same basis as the rest of the account data (third parties' data in the user's own bank feed).

## Delete my data

**Settings > Delete my data** (#120, `apps/api/src/routes/account.ts`, `apps/api/src/lib/account-deletion.ts`). The app asks first. It only ever acts on the signed-in user. Decided by Péter on 5 Dec: a **7-day grace period with undo**.

**When you ask** (`POST /api/account/deletion`):

1. **Bank:** every bank connection is disconnected as in "Disconnect" above: Moosa asks Enable Banking to end the session and deletes the purchases the connection added. If Enable Banking can't be reached, the rest still goes ahead, and the app says how many sessions it couldn't end and points to enablebanking.com/data-sharing-consents.
2. **Pushes:** your push tokens are deleted, and while the deletion waits Moosa sends no nudges or pushes and the bank refresh skips you.
3. **Sign-in:** every sign-in session ends (phone and browser extension), so you're signed out everywhere.
4. Everything else stays for 7 days. The app shows the date.

**Undo:** signing in during the 7 days shows "Your data will be deleted on [date]" with **Keep my account** (cancels the deletion) and **Sign out**. The bank stays disconnected after an undo, with the purchases it brought in; you can connect it again in Settings.

**After 7 days** a check that runs every hour (`sweepDeletions`) deletes the account, so it happens within about an hour of the date shown, while the server is running:

1. **Chats:** the Ask Moosa conversation and the goal chat are cleared as with **Clear** (#119), Moosa's lines included, and the text of Moosa's lines in our database is blanked. A message the chat service won't remove stays there.
2. **Chat service (dotwire):** Moosa asks it to erase the user with `delete`: the messages you wrote (in every room) are deleted, not kept under another name, and your chat role and room memberships end at once. Only if it refuses `delete` does Moosa ask for `anonymize` (your messages kept, no longer linked to you). The erasure finishes in the chat service's own time: on the local server it was marked done about a minute later. Holds, a minimum keep period or write-once settings can keep it `waiting`.
3. **Our database:** the user row is deleted, and everything stored with it goes too: all the tables with a user column cascade from it (26 checked on the local database on 5 Dec, plus the new `account_deletions`). That is goals, purchases, notes on purchases, scores, calendar sources and events, workouts, Pauses and reflections, patterns, habits, settings, onboarding answers, import records, Moosa's messages, push tokens, direct-message rooms, the password and the deletion request itself.

If the chat service can't be reached, the account stays and the next hourly check tries again. Running it again is harmless.

What it does **not** do: no confirmation email, no notice when the deletion has happened (you're signed out by then), nothing about backups of the database or of the chat service (not checked), and nothing at Mistral or berget.ai (what they keep of earlier requests was not checked).

> **Lawyer should confirm: what we promise and how fast.** The app promises only "after 7 days" and the date, and that signing in before then keeps the account. The final deletion runs up to about an hour after that date, and the chat service's part can finish later or be held. Is that enough, does the grace period fit GDPR Art. 12(3) and 17 ("without undue delay"), and do we need a confirmation email or a rule for backups?

## Question to Enable Banking (to send)

To `support.api@enablebanking.com`, the contact in the terms:

> Subject: Restricted production use of a hackathon prototype
>
> Hello, we are building a student hackathon prototype that reads account information through your API. The application server is reachable on the public internet, but connecting a real bank is limited in our code to the one account holder who registered the application and linked the accounts. Others can only use the sandbox. We have two questions: (1) Is this publicly hosted setup within the "evaluation or personal use" allowed by your Terms of Service? (2) May we show it, with our own account, in a public pitch? Thank you.

Answer: not asked yet.

## For a lawyer

1. Who is the data controller while the team is not a company?
2. Is the legal basis consent or contract, and do purchases at pharmacies, clinics or churches need explicit consent as sensitive data?
3. Does a product using a licensed provider's access need its own registration with the MNB?
4. What agreements are needed with Enable Banking, Mistral and the hosting provider, and does data leave the EU?
5. How long may purchases be kept, and what about private people named in payment notes or calendar titles?
6. Is a data protection impact assessment required before launch (likely, see [BUSINESS.md](BUSINESS.md))?
7. Is a minimum age needed?
8. The hard-day decision (#145): a second AI service judges from calendar-derived facts whether a purchase was about getting through a demanding day, and that judgement softens the score automatically. Is the calendar switch the right consent for it, does it count as automated decision-making or profiling, and must the user be told each time (the reason line and the timeline marker say so)?

## Found while checking (for the team)

- The import route logs the whole error on a failure; a database error can include merchant names. The bank and calendar routes log only the error name.
- Mistral's training opt-out, the server's location and its backups were not checked.
- Unused bank login records are never cleaned up.
