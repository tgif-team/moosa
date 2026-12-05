# Getting real transaction data

Researched 4 Dec 2026, updated 5 Dec. **Decision (5 Dec): the bank connection is the primary source of real purchases, statement import is the fallback, and the notification route below is not pursued in the hackathon** (#6 and #39 closed, kept as L9 in [FEATURES_LATER.md](FEATURES_LATER.md)). It was never tested on a phone. The pitch must not claim that Moosa reads notifications by itself.

## Primary: bank connection in the product (#46)

The API is on `main` (`apps/api/src/routes/bank.ts`, `apps/api/src/lib/bank/`): connect, return to the app, sync, refresh when the app opens and every 6 hours, pending payments, disconnect. It is off unless the server has the `EB_*` settings. **Checked against a faked bank only; the app does not use it yet.** Sandbox mode lets anyone connect a test bank; real banks are limited to allow-listed user ids, and without an agreement with Enable Banking that means the registered person's own accounts. Bank rows carry a date, not a time: the time is filled in only when a payment appears right after a sync or matches a Pause the user continued.

## Stopgap: your own account through a local tool

[tools/bank-sync](../tools/bank-sync/README.md) runs on your computer, downloads your own accounts and sends the purchases to Moosa's CSV import (#44). Checked with made-up data only. Own accounts and non-commercial use, dates without times, on demand rather than live.

## Finding

PRD section 9.3 assumes a third-party iOS app can read other apps' notifications. We found no way for our app to do that. The notification forwarding Apple added in the EU that we found is for watches and similar accessories.

iOS 27 adds a **Notification trigger in Shortcuts**: the user sets it up once, and the Shortcut can send a notification's title and body to our API.

## Notification route (not built, not pursued)

1. The user pays; the bank or Wallet app shows a notification.
2. A Shortcut automation on that app's notifications takes the title and body.
3. The Shortcut posts the text to our API.
4. The API parses amount and merchant and saves a transaction with `source: notification`.

Still needed on our side:

- A per-user key for the Shortcut. `POST /api/transactions/inject` needs an app login and saves `source: injected`.
- A server the phone can reach.
- A parser for the real wording. The Revolut and OTP formats in `apps/api/src/lib/notification.ts` are guesses (#4).
- Protection against saving the same payment twice.

## How to test it (about 10 minutes, iPhone on iOS 27)

1. In Shortcuts, create a shortcut with the Notification automation and choose the bank app or Wallet.
2. Add an action that saves the notification's title and body to a note.
3. Lock the phone and make one small payment.
4. Record on #6: did it run by itself, and what was the wording. Remove card numbers, balances and names first.

## Open questions

- Does it run without a confirmation tap? [Apple's list of automations that can](https://support.apple.com/guide/shortcuts/add-automations-apdfbdbd7123/ios) does not include notifications; [one tester on a beta](https://www.derekseaman.com/2026/06/home-assistant-notifications-that-run-apple-shortcuts-yes-really.html) says it ran on a locked device.
- Is it reliable? [Reports collected here](https://getexpensa.com/blog/apple-pay-automation-not-working/) include 7 of 10 notifications caught in one test, and none in over 20 bank-transfer tests in another.

## Other routes

| Route | Gives | Limits |
|---|---|---|
| Shortcuts Apple Pay (Transaction) trigger | Amount and merchant | In-shop taps only, not online |
| Bank CSV import (#24, in the MVP) | Past transactions | Manual, no live data |
| Open banking through [Enable Banking](https://enablebanking.com/docs/api/linked-accounts/) ([Hungary, incl. OTP](https://enablebanking.com/docs/markets/hu/)) | Account history from the bank | Free tier only for your own linked accounts, for evaluation or non-commercial use; bank login and consent |
