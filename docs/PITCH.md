# Moosa pitch

For #23. Draft, 5 Dec 2026. Deck: [pitch/moosa-pitch.pptx](pitch/moosa-pitch.pptx) (speaker notes included), previews in [pitch/preview/](pitch/preview/), rendered with macOS Quick Look. The deck uses Arial, not the app's system font, so it looks the same on any laptop. The live demo follows [DEMO.md](DEMO.md); every number comes from [BUSINESS.md](BUSINESS.md) and its sources.

**Length: 4 minutes, with a 2-minute live demo in the middle.** If the slot turns out to be 3 minutes, drop slides 3 and 8 and keep them for questions. The slot length is not confirmed yet.

**Judging criteria this pitch answers** (the ones #23 owns):

| Criterion | Where |
|---|---|
| Demonstrated value | Slides 2, 4 and the demo (5) |
| Originality | Slide 6 |
| Judgement and trade-offs | Slides 7 and 8, and the honest disclosure on 5 and 9 |

## Storyline

Problem in the moment, who has it, the loop, the loop working live, why it's different, what we chose not to do, how it earns, what's next.

## Slides

### 1. Title (0:00–0:10)

- **Message:** Moosa helps you with the why behind your spending.
- **On screen:** the Moosa wordmark on the night hero; "Money that fits your day. No guilt."; team names.
- **Say:** "Your bank app tells you what you spent. It never tells you why. Moosa connects your spending with your day, and helps you decide before the next purchase."
- **Backed by:** nothing to back; a product statement.

### 2. The problem (0:10–0:35)

- **Message:** the gap is behaviour in the moment, not knowledge.
- **On screen:** three numbers. "4th of 39" in financial knowledge, bottom quarter in behaviour. "Over half" of Hungarians aged 16 to 29 say they often order online without planning. "Nov 2026": EU credit rules now cover buy now, pay later; the MNB names impulse buying as a risk.
- **Say:** "Hungarians know a lot about money: fourth of 39 countries on knowledge. On behaviour, we're in the bottom quarter. More than half of young Hungarians say they often order online without planning. And buy now, pay later makes that one tap easier. The problem isn't knowing. It's the moment."
- **Backed by:** OECD/INFE 2023 via [Eduline](https://eduline.hu/campus-life/20231215_penzugyi-tudas-OECD-Magyarorszag-penzugyi-ismeretek) (secondary report); [MediaMarkt survey via hbkik.hu](https://hbkik.hu/?p=83569) (retailer survey, method not stated: say "say they"); [Directive (EU) 2023/2225](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32023L2225); [MNB Fintech report](https://www.mnb.hu/letoltes/fintech-es-digitalizacios-jelentes-2025-hun-1103-en-final.pdf).

### 3. Who it's for (0:35–0:50)

- **Message:** young people in Budapest, starting with those who earn their own money.
- **On screen:** two columns. Young professionals 22–34: 81.6% of Hungarian 25–29-year-olds work (only 46.8% of 20–24-year-olds, in the notes); 90% of EU internet users aged 25–34 shop online. Students: the richest day context, our demo persona and early adopters; 128,708 full-time students at Budapest institutions.
- **Say:** "Our demo persona is a student, because a student's day is easy to read. But the first people who'll pay are young professionals: they earn their own money and shop online more than any other age group."
- **Backed by:** [Eurostat lfsa_ergan](https://ec.europa.eu/eurostat/databrowser/view/lfsa_ergan/default/table); [Eurostat e-commerce](https://ec.europa.eu/eurostat/statistics-explained/index.php?title=E-commerce_statistics_for_individuals); [KSH](https://www.ksh.hu/stadat_files/okt/en/okt0041.html). The segment choice is a team decision, still open.

### 4. How Moosa works (0:50–1:05)

- **Message:** one loop: your goal, your normal, your score, your pause.
- **On screen:** four steps in a row. 1 Your goal, in your own words. 2 Moosa learns your normal from your bank and your day. 3 A daily score against your own normal, with reasons. 4 MoosPause asks about your goal at checkout. A score card: "33 /100" with the low-tier bar.
- **Say:** "You write a goal the way you'd say it. Moosa learns your usual rhythm, not anyone else's. Every morning you get a score with the reasons. And at checkout, MoosPause asks one question about your own goal. It never blocks you."
- **Backed by:** [SCORE.md](SCORE.md), [MVP.md](MVP.md). The 33 is the seeded persona's score checked on 4 Dec; re-check on the day ([DEMO.md](DEMO.md)).

### 5. Live demo (1:05–3:05)

- **Message:** it works, end to end.
- **On screen:** "Live demo" with the four checkpoints, and the disclosure line at the bottom.
- **Do:** the [DEMO.md](DEMO.md) script, cut to 2 minutes: goal and goal cards, head start, Today with the breakdown and the late delivery, MoosPause with **Leave it**.
- **Say first:** "One honest note: the persona is invented. Their bank, calendar and workouts are seeded, and the bank connection runs on a test bank."
- **Backed by:** the running build. If the bank step (#46) is not ready, say "the bank connection exists; today we show the statement import" instead.

### 6. What's different (3:05–3:20)

- **Message:** pausing at checkout is not new; the combination is.
- **On screen:** four ingredients: your goal in your own words, the context of your day, a score against your own normal, a pause tied to your goal. (Today the Pause uses your goals and similar past purchases; using the score and the day is planned, FEATURES_LATER L7. Do not say it uses all three.) Next to them, what the closest products do: Why Buy (AI second opinion and a 24-hour waiting room), checkout-pause extensions (a delay or checklist), YNAB and Cleo (budgeting, chat).
- **Say:** "Others pause you, or budget for you. We found no product that does all four together. That's not proof none exists, but it's what we found."
- **Backed by:** [BUSINESS.md competitors](BUSINESS.md#competitors). Some competitor rows rest on search summaries only; do not add claims beyond that table.

### 7. What we chose not to do (3:20–3:35)

- **Message:** every cut was on purpose.
- **On screen:** five short pairs.
  - No notification reading: iOS doesn't let our app read them, so a real bank connection with a statement-import fallback.
  - No AI-made number: rules compute the score, AI only words it.
  - No score without data: 7 days and 10 purchases first; imported history counts.
  - No blocking: "Leave it" is always one click; continuing asks for one sentence first.
  - No lending, no product offers: we never earn when you spend.
- **Say:** "In a study of a pause for phone apps, the option to back out did the most, and the reflective message did not. So Leave it is always one click away, and we don't claim our question changes behaviour until we've tested it."
- **Note:** in the current MoosPause build (`apps/extension/src/overlay.ts`), Continue is the filled button and Leave it is outlined; Continue stays disabled until a reason is typed. BUSINESS.md recommends making Leave it the prominent one. Do not say "Leave it is the big button" unless that changes.
- **Backed by:** [DATA_SOURCES.md](DATA_SOURCES.md); [SCORE.md](SCORE.md); [One Sec study, PNAS 2023](https://doi.org/10.1073/pnas.2213114120) (phone apps, not shopping); MVP decisions 14 and 15.

### 8. Business model and market (3:35–3:50)

- **Message:** a subscription that earns only when Moosa helps; Hungary proves it, the EU pays for it.
- **On screen:** a price line: 14 days free, then 1,490 Ft a month, no commissions, no lending (assumed price). Two columns. Hungary: 1.63 million aged 20–34, about 156,000 already use a money app (assumption), about 59 million Ft a year. EU-27: 77.4 million, about 7.0 million, about €8.8 million a year at €4.99 a month. A footnote with the assumptions.
- **Say:** "Hungary alone is small: about 59 million forints a year at today's conversion rates. That's a proof market. The same model across Europe is about 9 million euros. We'd rather earn a subscription than a commission on your next loan."
- **Backed by:** the market table in [BUSINESS.md](BUSINESS.md#market-size-honest-bottom-up): [KSH](https://www.ksh.hu/stadat_files/nep/en/nep0003.html), [Eurostat](https://ec.europa.eu/eurostat/databrowser/view/isoc_ci_ac_i/default/table), [YouGov (UK proxy)](https://yougov.com/en-gb/articles/54168-uk-financial-outlook-2026-consumer-spending-trends-budgeting-habits-and-financial-expectations), [RevenueCat](https://www.revenuecat.com/state-of-subscription-apps-2026/). The 12% and the price are our assumptions; say so if asked.

### 9. Next steps and close (3:50–4:00)

- **Message:** honest about what's real, clear about what's next.
- **On screen:** next: 5 user tests at the venue, 20–30 Budapest testers, an agreement with Enable Banking for real banks, a Hungarian version. The disclosure line. The tagline.
- **Say:** "The goals, the score and the Pause are real. The persona's data is invented and the bank is a test bank, and we say so. Next: real testers in Budapest. Money that fits your day. No guilt."
- **Backed by:** [DEMO.md real vs mocked](DEMO.md#real-vs-mocked); [USER_TESTS.md](USER_TESTS.md) (not run yet: do not quote results until it is).

## Honest disclosure (one line, on slides 5 and 9)

"Demo data: an invented student persona with seeded bank, calendar and workout data. The bank connection shown is our own test bank with invented purchases."

## Do not say

- "Data stays on your phone", "GDPR compliant", "we read your notifications" (see [BUSINESS.md](BUSINESS.md#where-the-build-stands)).
- "The Pause reduces spending by X%." We have not tested it.
- Any user-test result before the tests are run.
- "No one else does this." Say "we found no product that does all four".

## Open before Sunday 08:00

- [ ] Slot length: 3 or 4 minutes, and whether the demo counts inside it
- [ ] Target segment wording (slide 3): team decision
- [ ] Price and model (slide 8): team decision
- [ ] Re-check the persona score (slide 4) on the demo day
- [ ] After user tests: replace slide 9's "5 user tests" with what we learned, if they ran
