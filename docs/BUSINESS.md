# Moosa: competitors and privacy

For the pitch (#23). Researched 4 Dec 2026. Not legal advice: a lawyer should confirm the legal points before launch. Market size, target user, business model, user tests and the deck are not covered yet.

## Competitors

| Who | What they do | Price | What Moosa adds |
|---|---|---|---|
| [YNAB](https://www.ynab.com/pricing) | Budgeting app | $14.99 a month or $109 a year | Looks at the day around a purchase and steps in before the next one |
| [Cleo](https://apps.apple.com/us/app/cleo/id1447274646) | AI chat money app: budgeting, saving, cash advances. Claims 9+ million users (Jan 2026) | Free, with paid tiers | No lending; a pause at checkout tied to your goal |
| [Why Buy](https://apps.apple.com/us/app/why-buy-stop-impulse-buying/id6743653713) | **Closest:** AI second opinion on a purchase, 24-hour waiting room, budget tracking | Free (3 a day), from $0.99 a week | Appears inside the checkout, and links to your history and daily context |
| Checkout-pause extensions, for example [Pause Before Purchase](https://chromewebstore.google.com/detail/olfpenodidflkcameehlkmocggdcjnnb), [Don't Buy That](https://chromewebstore.google.com/detail/lenjjabdmimacdebddfplnafnlljghhd), [Checkout Chill](https://chromewebstore.google.com/detail/bnadcnafliodbihnccncpehokdmjjeon) | Delay or checklist at checkout | At least one is free | A question about your own goal, and your reason is kept |
| [Bank360 Koin](https://www.penzcentrum.hu/megtakaritas/20260609/rengeteg-magyarnak-konnyitheti-meg-az-eletet-ez-az-uj-app-sokan-nem-is-tudjak-mennyit-nyerhetnek-vele-1200088) (Hungary) | Several bank accounts in one place, with bank and insurance offers | Not checked | We sell no financial products |

Extension and Koin rows rest on search summaries, not on opening the product.

**Say:** pausing at checkout is not new. Our difference is the combination: your goal in your own words, the context of your day, a score against your own normal, and a pause that uses all of it. We found no product doing all four, which is not proof that none exists.

## Does a pause work?

[One Sec study, PNAS 2023](https://doi.org/10.1073/pnas.2213114120) (abstract via PubMed; 280 people, 6 weeks, **phone apps, not shopping**):

- People closed the app 36% of the times the pause appeared, and actual openings fell 57% by week six.
- In a follow-up experiment (500 people), the **option to back out** had the strongest effect, the delay helped, and the **reflective message did not**.
- One author is affiliated with the app maker's company.

So: make "Leave it" easy and prominent, and do not claim that our question or the one-sentence reason changes behaviour. We have not tested that.

## Privacy and legal, by data source

| Data | What real use would need |
|---|---|
| **Bank data by open banking** | Reading accounts for users is a regulated service. In Hungary an account-information-only provider [registers with the MNB](https://www.mnb.hu/letoltes/registration-of-the-activity-of-enterprises-providing-solely-account-information-services.pdf): explicit consent, professional indemnity insurance, internal auditor, business plan, HUF 1,400,000 fee (guide last amended Aug 2023). Whether partnering with a licensed provider avoids this: ask a lawyer. [Enable Banking's free mode](https://enablebanking.com/docs/api/linked-accounts/) covers only accounts linked to the app. EU payment rules are [being replaced](https://www.dlapiper.com/en/insights/publications/2026/03/psd3-and-psr) (PSD3/PSR) |
| **Bank CSV upload** (our MVP) | GDPR: clear consent or contract basis, say what is kept and for how long, allow deletion |
| **Bank notifications** | Our own app cannot read them as far as we found; see [DATA_SOURCES.md](DATA_SOURCES.md). A user-built iOS Shortcut is untested |
| **Calendar, location, workouts** | Separate opt-in per source, only what is needed, off switch. Titles and places can reveal sensitive things |
| **Merchants and cart items** | The EU court holds that data which [indirectly reveals sensitive facts](https://www.twobirds.com/en/insights/2022/global/what-is-in-a-name-cjeu) gets the stricter Article 9 protection. Our reading: a pharmacy, clinic or church purchase could count |
| **Chrome extension** | [Chrome Web Store rules](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq.md.txt): disclosure and a clear agreement inside the extension before collecting, plus a privacy policy |
| **Text sent to AI (Mistral)** | Mistral is our processor under its [data processing addendum](https://legal.mistral.ai/terms/data-processing-addendum), and may train on data unless opted out. [Opt out](https://help.mistral.ai/en/articles/455207-can-i-opt-out-of-my-input-or-output-data-being-used-for-training) before any real user data; the API default is not stated |
| **AI talking to users** | EU AI Act: people must be [told they are dealing with AI](https://www.ropesgray.com/en/insights/viewpoints/2026/08/102nfqm/you-talkin-to-me-operationalising-the-eu-ai-acts-transparency-obligations), applying since 2 Aug 2026 |

[GDPR](https://eur-lex.europa.eu/eli/reg/2016/679/oj) applies throughout. Profiling is on [Hungary's list of processing that needs an impact assessment](https://naih.hu/data-protection/gdpr-35-4-mandatory-dpia-list); expect to need one. Never use the score to judge creditworthiness.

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
