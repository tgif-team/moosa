# Moosa: business case, competitors and privacy

For the pitch (#23). Competitors and privacy researched 4 Dec 2026; user, market, model and go-to-market added 5 Dec. Not legal advice: see "Lawyer should confirm" at the end. Detailed evidence tables are in [research/target-user-and-market.md](research/target-user-and-market.md).

## Who it is for, and the problem

**Problem.** Bank apps show what you spent, not the situation that led to it. The gap is behaviour in the moment, not knowledge: Hungary ranked 4th of 39 countries on financial knowledge but in the bottom quarter on financial behaviour ([OECD/INFE 2023, via Eduline](https://eduline.hu/campus-life/20231215_penzugyi-tudas-OECD-Magyarorszag-penzugyi-ismeretek); secondary report, the OECD page did not open).

| Evidence | Source |
|---|---|
| More than half of Hungarian 16–29-year-olds say they often order online without planning; 16% of under-30s buy unplanned several times a week, against 6% of over-50s | [MediaMarkt survey, via hbkik.hu](https://hbkik.hu/?p=83569), 2025. Retailer survey, method not stated |
| Hungary's central bank lists "impulse buying, overspending" among BNPL risks and says BNPL appeals "especially" to younger generations | [MNB Fintech report](https://www.mnb.hu/letoltes/fintech-es-digitalizacios-jelentes-2025-hun-1103-en-final.pdf), Nov 2025 |
| The EU's new consumer credit rules cover most BNPL from 20 Nov 2026 | [Directive (EU) 2023/2225](https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32023L2225), Art. 48 |
| BNPL use peaks at 25–34 in the UK (39%) and is about equal at 18–24 and 25–34 in Ireland (31%, 30%) | [FCA](https://www.fca.org.uk/publication/research-notes/deferred-payment-credit.pdf), [Central Bank of Ireland](https://edit.centralbank.ie/publication/research-publications/staff-insights/who-clicks-pay-later---financial-vulnerability-and-buy-now-pay-later-usage) |
| 90% of EU internet users aged 25–34 bought online in 2025, the highest of any age group | [Eurostat](https://ec.europa.eu/eurostat/statistics-explained/index.php?title=E-commerce_statistics_for_individuals) |

**Target user: students or young professionals?** The evidence leans toward **working 22–34-year-olds** as the first paying user, with students as early adopters:

- For young professionals: in Hungary 81.6% of 25–29-year-olds work, against 46.8% of 20–24-year-olds ([Eurostat](https://ec.europa.eu/eurostat/databrowser/view/lfsa_ergan/default/table)), so they have their own income to manage. Online buying and BNPL peak at 25–34 (above).
- For students: the youngest report the most unplanned online orders (above), and their days have the richest context (timetable, deadlines). But 23% of Hungarian students report severe financial difficulties ([EUROSTUDENT 8](https://www.eurostudent.eu/storage/327/eurostudent_8_flash_report.pdf)), so their willingness to pay is likely low. That last step is our inference.

So: the demo persona stays a student (as [PRD](PRD.md) §4 says, a use case, not the market). The pitch says "young people in Budapest, starting with young professionals". **This is a team decision, not settled.**

## Market size (honest, bottom-up)

Every multiplier below is either sourced or marked as our assumption. The point is the order of magnitude, not the exact number.

| Step | Hungary | EU-27 | Basis |
|---|---|---|---|
| People aged 20–34 | 1,629,058 | 77,370,319 | [KSH](https://www.ksh.hu/stadat_files/nep/en/nep0003.html) 2026; [Eurostat](https://ec.europa.eu/eurostat/databrowser/view/demo_pjangroup/default/table) 2025 (our sums) |
| × banks online | × 80% = 1.30 million | × 75% = 58.0 million | Hungary 78–81% for 16–34, EU 68–82% ([Eurostat](https://ec.europa.eu/eurostat/databrowser/view/isoc_ci_ac_i/default/table) 2025); rounded by us |
| × already uses a money app | × 12% = **156,000** | × 12% = **7.0 million** | **Assumption.** GB 25–34: 57% budget, 21% of them use an app ([YouGov](https://yougov.com/en-gb/articles/54168-uk-financial-outlook-2026-consumer-spending-trends-budgeting-habits-and-financial-expectations)). No Hungarian figure exists that we found |
| × would pay | × 2.1% = about 3,300 | × 2.1% = about 146,000 | Median freemium conversion of installs ([RevenueCat 2026](https://www.revenuecat.com/state-of-subscription-apps-2026/)); not finance-specific |
| × price a year | × 17,880 Ft = **about 59 million Ft** | × €59.88 = **about €8.8 million** | Our price assumption below: 1,490 Ft or €4.99 a month |

**What this says:** Hungary is a proof market, not a business on its own; a subscription only works at EU scale. The conversion and price rows are the weakest; a hard paywall converts about five times better than freemium (10.7% vs 2.1%, same source), which is why the model below uses a trial.

## Business model

| Option | How it earns | For | Against |
|---|---|---|---|
| **A. Freemium** | Free score; Pause and context sources paid | Low barrier | 2.1% median conversion; small Hungarian base |
| **B. Trial, then paid** | 14 days free (covers the 7-day learning period), then 1,490 Ft a month or 11,990 Ft a year (assumed prices) | About 5× higher conversion than freemium (RevenueCat); first score arrives inside the trial | Fewer users; the product must prove itself in two weeks |
| **C. Through employers, universities or banks** | They pay per user as a financial-wellbeing benefit | Distribution; users pay nothing | Slow sales; a bank partner may want to sell products through us |
| **D. Financial-product offers** (as [Koin](https://www.penzcentrum.hu/megtakaritas/20260609/rengeteg-magyarnak-konnyitheti-meg-az-eletet-ez-az-uj-app-sokan-nem-is-tudjak-mennyit-nyerhetnek-vele-1200088) does) or cash advances (as [Cleo](https://apps.apple.com/us/app/cleo/id1447274646) does) | Commission when you borrow or buy | Proven revenue | We would earn when you spend or borrow: against the product. **Rejected** |

Price check: YNAB $14.99, Monarch $14.99 and Emma Plus £4.99 a month; Why Buy from $0.99 a week; Revolut Premium in Hungary 3,000 Ft a month (sources in [research](research/target-user-and-market.md#prices-people-already-pay)). 1,490 Ft is 0.34% of the Hungarian median net monthly wage of 435,600 Ft ([KSH](https://www.ksh.hu/en/first-releases/ker/eker2609.html), Sep 2026).

**Recommendation (to decide):** B, with C tested later through one employer or university. Trade-off: B keeps our incentive honest (we earn when Moosa helps, never when you spend) and converts better, but it limits reach in a small market, and every price here is untested. Costs are unknown: Enable Banking's prices are not public and Mistral costs per user were not estimated.

## First market and go-to-market

- **Where:** Budapest. 1.68 million residents ([KSH](https://www.ksh.hu/stadat_files/nep/en/nep0034.html)) and 128,708 full-time students at Budapest institutions ([KSH](https://www.ksh.hu/stadat_files/okt/en/okt0041.html), 2025/26), so one city gives both segments.
- **First users (plan, untested):** 20 to 30 testers from our own networks and university groups, using statement import, which needs no bank agreement.
- **Channels (assumptions):** university student groups for early adopters; MoosPause in the Chrome Web Store as the entry point (it works before any bank is connected); employer wellbeing programmes for option C.
- **Before real users:** the "Fix before real users" list below, a Hungarian-language version (the app is English, MVP decision 11), and an agreement with Enable Banking for real bank connections.
- **Then the EU:** Enable Banking lists [30 European markets](https://enablebanking.com/docs/markets/), Hungary among them; the market table shows that is where a subscription becomes viable.

## Competitors

| Who | What they do | Price | What Moosa adds |
|---|---|---|---|
| [YNAB](https://www.ynab.com/pricing) | Budgeting app | $14.99 a month or $109 a year | Looks at the day around a purchase and steps in before the next one |
| [Cleo](https://apps.apple.com/us/app/cleo/id1447274646) | AI chat money app: budgeting, saving, cash advances. Claims 9+ million users (Jan 2026) | Free, with paid tiers | No lending; a pause at checkout tied to your goal |
| [Why Buy](https://apps.apple.com/us/app/why-buy-stop-impulse-buying/id6743653713) | **Closest:** AI second opinion on a purchase, 24-hour waiting room, budget tracking | Free (3 a day), from $0.99 a week | Appears inside the checkout, and links to your history and daily context |
| Checkout-pause extensions, for example [Pause Before Purchase](https://chromewebstore.google.com/detail/olfpenodidflkcameehlkmocggdcjnnb), [Don't Buy That](https://chromewebstore.google.com/detail/lenjjabdmimacdebddfplnafnlljghhd), [Checkout Chill](https://chromewebstore.google.com/detail/bnadcnafliodbihnccncpehokdmjjeon) | Delay or checklist at checkout | At least one is free | A question about your own goal, and your reason is kept |
| [Bank360 Koin](https://www.penzcentrum.hu/megtakaritas/20260609/rengeteg-magyarnak-konnyitheti-meg-az-eletet-ez-az-uj-app-sokan-nem-is-tudjak-mennyit-nyerhetnek-vele-1200088) (Hungary) | Several bank accounts in one place, with bank and insurance offers | Not checked | We sell no financial products |

Extension and Koin rows rest on search summaries, not on opening the product.

**Say:** pausing at checkout is not new. Our difference is the combination: your goal in your own words, the context of your day, a score against your own normal, and a pause tied to your goal. Today the Pause uses your goals and similar past purchases; using the score and the day is planned (FEATURES_LATER L7). We found no product doing all four, which is not proof that none exists.

## Does a pause work?

[One Sec study, PNAS 2023](https://doi.org/10.1073/pnas.2213114120) (abstract via PubMed; 280 people, 6 weeks, **phone apps, not shopping**):

- People closed the app 36% of the times the pause appeared, and actual openings fell 57% by week six.
- In a follow-up experiment (500 people), the **option to back out** had the strongest effect, the delay helped, and the **reflective message did not**.
- One author is affiliated with the app maker's company.

So: make "Leave it" easy and prominent, and do not claim that our question or the one-sentence reason changes behaviour. We have not tested that.

## Privacy and legal, by data source

| Data | What real use would need |
|---|---|
| **Bank data by open banking (Enable Banking)** | **Now our primary source** (MVP decision 14). The demo uses Enable Banking's [sandbox](https://enablebanking.com/docs/api/sandbox/) test bank. Its restricted production mode reads only [accounts linked to the app](https://enablebanking.com/docs/api/linked-accounts/), for evaluation or non-commercial use, which for us means the registering person's own accounts. Real users need a signed agreement with Enable Banking. Separately, an account-information-only provider in Hungary [registers with the MNB](https://www.mnb.hu/letoltes/registration-of-the-activity-of-enterprises-providing-solely-account-information-services.pdf): services only on the user's consent (PSD2 requires it to be explicit), professional indemnity insurance, an internal auditor, a business plan, HUF 1,400,000 fee (PDF dated Aug 2023; the guide prints no date). Whether working under Enable Banking's licence avoids this: ask a lawyer. EU payment rules are [being replaced](https://www.dlapiper.com/en/insights/publications/2026/03/psd3-and-psr) (PSD3/PSR) |
| **Bank statement import** (the fallback) | GDPR: clear consent or contract basis, say what is kept and for how long, allow deletion |
| **Bank notifications** | Not pursued (MVP decision 15). Our own app cannot read them as far as we found; see [DATA_SOURCES.md](DATA_SOURCES.md) |
| **Calendar, location, workouts** | Separate opt-in per source, only what is needed, off switch. Titles and places can reveal sensitive things |
| **Merchants and cart items** | The EU court holds that data which [indirectly reveals sensitive facts](https://www.twobirds.com/en/insights/2022/global/what-is-in-a-name-cjeu) gets the stricter Article 9 protection. Our reading: a pharmacy, clinic or church purchase could count |
| **Chrome extension** | [Chrome Web Store rules](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq.md.txt): disclosure and a clear agreement inside the extension before collecting, plus a privacy policy |
| **Text sent to AI (Mistral)** | Mistral is our processor under its [data processing addendum](https://legal.mistral.ai/terms/data-processing-addendum), but acts as controller for model training, and trains on our data unless we opt out. On the free API tier training is on by default; for paid pay-as-you-go the default is not stated. [Opt out](https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training) before any real user data; the opt-out does not cover Labs or preview models |
| **AI talking to users** | EU AI Act: people must be [told they are dealing with AI](https://www.ropesgray.com/en/insights/viewpoints/2026/08/102nfqm/you-talkin-to-me-operationalising-the-eu-ai-acts-transparency-obligations), applying since 2 Aug 2026 |

[GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj) applies throughout. Large-scale, systematic profiling is on [Hungary's list of processing that needs an impact assessment](https://naih.hu/data-protection/gdpr-35-4-mandatory-dpia-list); expect to need one. Never use the score to judge creditworthiness.

## Where the build stands

Read from the code on 4 Dec, including unmerged branches.

**Can say:** the demo data is invented; the import does not store the uploaded file; MoosPause reads the page only after a checkout click; without a Mistral key nothing is sent to an AI. With a key, goal drafting sends the user's goal text to Mistral.

**Do not say:**

- "Your data stays on your phone." [PRD](PRD.md) §9.2 says raw notifications, locations and calendar data stay on-device, but we store transactions, calendar events and location types on our server.
- "You can delete your profile." There is no such function yet.
- "GDPR compliant." There is no consent screen, privacy policy, retention period or impact assessment.
- "We read your bank notifications."
- "Moosa only gets your purchases." The server receives all transactions and keeps the purchases.
- "Anyone can connect their bank." Real accounts are limited to the person who registered with Enable Banking.
- "You can disconnect your bank in the app." The screen is not built yet (#53).
- "We are a licensed provider." Enable Banking is; Moosa is not.
- "Your data is anonymous."

What may be connected, the consent wording and the facts behind it: [CONSENT.md](CONSENT.md).

## Fix before real users (proposals, not decided)

1. Delete-my-account, which removes everything.
2. Consent screen before import, for example: "Moosa reads the dates, amounts and shop names in this file to learn your usual spending. We don't keep the file. You can delete everything at any time."
3. Retention: keep imported transactions only while the account exists; review anything older than 13 months.
4. Turn off Mistral training; keep Pause reasons out of prompts unless the user agrees. Cart item names and goal wording are in the planned Pause prompt.
5. Ask for the extension's site access when needed; today its script loads on every page.

## Lawyer should confirm

We are not lawyers. Before real users:

1. Does Moosa need its own MNB registration as an account-information provider if it connects banks through Enable Banking under contract?
2. Our legal basis under GDPR for each data source, and the impact assessment that profiling likely needs.
3. Whether merchant names (pharmacy, clinic, church) make some purchases special-category data under Article 9.
4. That the daily score and the Pause are not financial advice or a creditworthiness assessment.
5. Subscription rules for option B: the trial, automatic renewal, and the consumer's right of withdrawal for digital services.
6. Chrome Web Store disclosure and the privacy policy wording.
7. AI Act transparency wording for the AI-written insight and Pause question.
8. Mistral as processor: training opt-out, data location and transfers.
