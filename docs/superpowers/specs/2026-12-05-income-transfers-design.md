# Incomes and payments to people (#199)

## Why
With real banks connected (5 Dec), Péter saw two gaps. Income never shows. A payment to a person ("Kovács Anna") shows up as an uncategorised purchase under that person's name and counts as spending. He wants to say once what it is, have Moosa remember it for that person, and see it on "What Moosa knows about you".

Root cause: `normalise.ts` recognises transfers only by words ("utalás", "transfer to"). Enable Banking often sends just the other party's name, so the payment is stored as a shop purchase with `category: null`. Money coming in (CRDT) is counted in `skipped.income` and dropped.

## Decided (for Péter, by the orchestrating session and this one)
| # | Decision | Why | Source |
|---|---|---|---|
| D1 | One issue (#199), branch `feat/199-income-transfers` | The team sees it; the one exception to the freeze | Orchestrator |
| D2 | A person's name never goes to Mistral/Clef. Matching happens in code; the AI only sees the user's own words and the category | Third-party personal data | Orchestrator |
| D3 | Income is context only and never moves the score. An **unlabelled** person payment keeps counting as spending (today's behaviour) and is marked "Counted for now". A labelled one counts as its category. "Not spending" (paying back, own account) is left out of the score | YNAB and Finly keep counting uncategorised items; exclusion is always deliberate; a silent drop hides spending | Research agent: YNAB categorising guide, Copilot/Emma transfer docs, Monzo "Don't count" thread |
| D4 | Ask on **Today** (a "Who's this?" card, at most 3 people, biggest amount first, "Not now" hides one for 3 days) and on the transaction detail. One answer applies to every past and future payment with that person. **Not** as an Ask Moosa chat card: the room history goes to Mistral, so a name in it would break D2. No push | Home-screen prompts get answered (YNAB banner); capped queues (Copilot caps review at 25); label once beats Monzo's per-payment labels that don't stick | Research agent |
| — | Jev: no fit. The user's answer is the label, and nothing safe is left to guess from | This session |

## Design
**Data** (new file `packages/db/src/tables/money.ts`; `transactions` is unchanged)
- `money_in`: one row per bank income entry: account (cascade with the connection), ref hash (unique per account), amount, currency, payer name (shown to the user only), payer key, category (null = unknown), occurredAt. Own-account movements (exchange, top-up, savings) are skipped as before.
- `counterparty_labels`: (user, key, direction in|out) → category, note (the user's words, ≤ 80 chars), snoozedUntil. The key is `merchantKey` of the name (folded, letters and digits only), so "KOVÁCS ANNA" and "Kovacs Anna" match.

**Categories**
- Out: the usual presets, plus `rent` and `transfer` ("Not spending"). `transfer` joins `FIXED_CATEGORIES` (both copies), so the score and the usual-month summary leave it out exactly like rent.
- In: `salary`, `allowance` (from family), `scholarship`, `refund`, `paid_back`, `gift`, `own_account`, `other_income`. Rules guess salary, scholarship, refund and interest from words; everything else is unknown until asked.

**Flow**
1. Bank sync stores incomes next to purchases (`storeIncomes`), then `applyLabels(user)` gives every bank purchase or income whose key has a label that label's category.
2. Today asks about up to 3 unknown counterparties: uncategorised bank purchases and incomes, grouped by key and direction, with a count and total.
3. The answer (chips plus an optional "In your words" note) is saved per key and direction, applied to all matching rows, and the score is refreshed.
4. Transaction detail: a "Who's this?" section for an uncategorised bank purchase, or "Moosa knows this person" with a Change link.
5. Today shows a "Money in" section for the day: payer, category or "Who's this?", amount.
6. "What Moosa knows about you" gets a "People and money in" section: one line per label (name, category, the user's words, the effect on the score), removable.

**AI (D2)**: the Ask Moosa pack masks bank purchases that are uncategorised or labelled by key: the merchant becomes the user's note or "a bank transfer". Names never reach a prompt from this feature.

## Not in this version
Incomes in the CSV import (statements); an Ask Moosa chat card; an "unsure" range on a day's score; a person seen in both directions with one shared note.
