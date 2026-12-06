# Notifications: where Moosa needs them and how to build them

Checked on `main` bba0a54, Sun 6 Dec 2026. From reading the code and docs; nothing was run on a phone and the server's `push_tokens` table was not looked at.

## Build status (6 Dec, local on `kertai`)

Steps 1 to 3 of section 5 are built: `notify` with switches, quiet hours, limits and duplicates; the new-purchase push; heads-ups for every pattern; the tap router, options screen and switches. Sections 1 and 2 below describe the state before this.

Checked: type-check, lint, all tests, and the real queries on a scratch database with the demo persona and Expo intercepted. **Not checked:** any phone, any screen, a real push, the chat server in the loop.

Still open:

- EAS project ID and development build (step 0). Until then no push arrives.
- The location wording (Settings, `app.json`, `docs/CONSENT.md`) does not mention that the options screen reads the position.
- Heads-ups can show goal words and training habits on the lock screen; "hide details" is not built.
- A purchase push is also held back from 22:00 to 08:00 and after 4 a day, the demo injector included. Only the demo nudge skips the rules.
- Signing out offline leaves the token on the server.
- With heads-ups switched off, the card is still written in the app and counts toward the 2 a day.
- The options screen offers nothing for shopping without a position, and no places outside food and clothes.

## 1. What exists

| Piece | Where | State |
|---|---|---|
| Token registration | `apps/mobile/lib/moosa.ts`, `POST /api/push-token` | Built. Never runs in Expo Go |
| Sending (Expo push) | `apps/api/src/lib/moosa/push.ts` | Built |
| Nudge push | `moosaPostSend` (dotwire postSend hook) | Only messages of kind `nudge` |
| Weekly gym question | `apps/api/src/lib/gym/schedule.ts` | The only clock-driven push, and the only one whose tap opens a screen |
| Nudge pipeline | `lib/moosa/speak.ts`: rules, Clef, Mistral | Built. Fires on app open and the demo button |
| Cheaper places | `lib/moosa/alternatives.ts`, `places.json` (25 places) | Built, hand-made list near campus |
| Purchase questions | `app/(app)/transaction/[id].tsx` with `ContextPicker` | Built (today and yesterday only) |

## 2. What blocks it today

1. **Push probably reaches no phone.** The repo has no EAS project ID (`app.json`, no `eas.json`), and the bundle ID is `com.example.moosa`. Without a project ID, getting the Expo token normally fails, and the error is swallowed. Remote push on iPhone also needs a development build and a paid Apple Developer account.
2. **A new purchase sends no push.** `speak` writes a purchase message to the inbox, but only nudges are pushed.
3. **Bank purchases are too late to announce.** The server asks the bank every 6 hours when the app is closed. A bank row has a date and no time. It gets a time only if the previous sync was under 30 minutes earlier, or it matches a Pause; only timed rows are announced. So a closed app never produces a "you just paid" moment.
4. **Tapping a nudge goes nowhere in particular.** The push carries only a message id, and only the gym type has a tap handler. On Today, the card with a place opens Ask Moosa, which shows the text but not the place.
5. **No clock or place trigger for nudges.** A nudge is considered only when the app comes to the front, so the "before you buy" push cannot happen. Location is foreground only.
6. **Real bank users rarely pass the nudge rules.** The rules need 3 or more matching same-weekday days and a 60% share within ±90 minutes; date-only rows never count. Without a position, a place is named only if past purchases show campus.

### Defects to fix whatever we build

- **Sign-out keeps the push token.** A signed-out phone keeps getting that account's pushes.
- **Foreground banners are off for every type**, the gym question included, and the handler is set only during registration.
- **No Android notification channel.**
- **No per-type off switch and no quiet hours.**
- **The daily limit is not shared:** the gym push does not count toward it.
- **Expo receipts are never checked**, and sends are not split into batches of 100.

## 3. Where notifications belong

| # | Moment | Trigger | Tap opens | Priority |
|---|---|---|---|---|
| 1 | New purchase: "What was this?" | Purchase saved with a time | `/transaction/{id}` | P0 |
| 2 | Before any recognised pattern happens (lunch is one) | Clock, ahead of the pattern's usual time on a day it applies | New "options near you" screen | P0 |
| 3 | Bank consent expiring or expired | Daily check of `validUntil` | `/connection/bank` | P1 |
| 4 | Unanswered purchases before the day settles | Evening, only if some are open | Today's day card | P1 |
| 5 | Goal limit nearly or fully used | Part of push 1, not a second push | `/transaction/{id}` | P1 |
| 6 | Week ready | Sunday or Monday | `/week` | P2 |
| 7 | Recurring charge due tomorrow | Daily check (`lib/money/recurring.ts`) | `/budget` | P2 |
| 8 | Near a place at lunchtime | Geofence on the phone | Options screen | Later |
| 9 | Gym this week | Exists | `/gym-week` | Done |

Folded into push 4 or kept in the app: "Who is this payment from?", new habit or pattern noticed, morning check-in.

Not pushed: Pause results (the user is at the laptop), Ask Moosa answers, score changes, anything for an account waiting to be deleted.

## 4. How to build it

### One front door

All pushes go through one `notify(userId, event)` on the server, replacing the direct `pushToUser` calls.

- **Event:** `type`, dedupe key, text, and `data: { type, ...ids }`.
- **Rules in order:** type switched on, not a duplicate, quiet hours (proposal: 22:00 to 08:00 Budapest), daily budget.
- **Budget:** proactive pushes (2, 4, 6, 7, 8, 9) share 2 a day. Pushes answering the user's own purchase (1) have their own cap (proposal: 4 a day, then one summary). Consent expiry is exempt, once per stage.
- **Log:** a `notification_log` table, unique on user, type and key, with sent and opened times.
- **Phone:** one tap router mapping `data.type` to a screen, replacing `useGymPushOpen`; it must also work from a cold start.
- **Clock:** one 15-minute tick with a list of jobs, following the existing in-process timers.
- **Lock screen:** merchant and amount are visible to anyone nearby. Offer "hide details". Private people stay masked, as now.

### Push 1: new purchase

1. Send a push for kind `purchase` as well as `nudge`, with `{ type: "purchase", transactionId }`.
2. Route the tap to `/transaction/{id}`, where the questions already are. Optionally add an "Ask Moosa about this" button.
3. Skip fixed costs.

Where a fast enough purchase signal can come from:

| Source | Speed | Notes |
|---|---|---|
| Demo injector | Instant | Works with steps 1 and 2. Demo only |
| iOS Shortcuts, Apple Pay "Transaction" trigger | Seconds | In-shop taps only. Needs a per-user key, an ingest route and duplicate matching with the bank row. Untested, and set aside on 5 Dec (MVP decision 15) |
| Open banking | Hours | 4 unattended fetches a day. Good for push 4, not for "just now" |
| Android notification listener | Seconds | Native module; not looked into |

### Push 2: any recognised pattern

The Patterns detector (`lib/patterns/detect.ts`) already finds which situations come before which spending. Lunch near Kálvin is one case; every pattern gets the same treatment, for any category.

**Which patterns:** every active pattern except those marked "Fine". This includes unanswered ones, which goes further than PRD 7.4 (problem patterns only).

| Situation | Applies today when | Send time |
|---|---|---|
| `weekday`, `long_weekday` | Today is that weekday (and long, or not) | 30 minutes before the usual time |
| `long_day` | Calendar shows 5 or more class hours | same |
| `deadline` | A deadline today or tomorrow, as the detector counts it | same |
| `gym_day` | A workout is recorded today | same |
| `time_of_day` | Every day | same |
| `long_since_food` | A food purchase today, then nothing for 6 hours | When the gap opens |

- **No usual time** (date-only purchases, as from banks): day-based situations get a morning heads-up at 10:00, so real bank users get these too. `time_of_day` uses the start of its band.
- **Late habits** (usual time after 22:00) are announced between 21:30 and 22:00.
- **Needs today in the data:** long-day and deadline patterns need a calendar with upcoming events; gym-day patterns need the workout recorded before the usual time.
- **Not sent** if that category was already bought today, once per pattern per day, within the shared limit of 2 a day.
- **Text:** from the pattern's own numbers and the user's goal words; care patterns keep their credit-first wording. A cheaper place is named only when the list has one that fits.
- **Tap:** an options screen that reads the position then, and shows places for that category with price, walking minutes and "open in Maps". The push cannot say "you are near Kálvin", because the server does not know; the screen can.
- **Limit of today's data:** `places.json` covers food and clothes near one campus. Other categories get the heads-up with no place.

**Geofence, later:** the phone watches a few areas (iOS allows 20) and asks the server on entry. It needs "Always" location permission, a development build and new consent text.

## 5. Order of work

Steps 1 to 3 are built (see Build status). Step 0 needs the team's Expo and Apple accounts.

| Step | What | Rough size |
|---|---|---|
| 0 | EAS project ID, real bundle ID, development build, one push on a real phone | Hours, plus the Apple account |
| 1 | Delete the token on sign-out; one tap router; purchase push | Half a day |
| 2 | `notify`, log table, preferences, quiet hours, Android channel | 1 day |
| 3 | Scheduled heads-up for every recognised pattern, and the options screen | 1 to 2 days |
| 4 | Consent expiry, evening unanswered, week ready, recurring charge | 1 day |
| 5 | Shortcut purchase signal; geofence | Spike first |

Sizes are estimates, not measured.

## 6. Decisions for the team

1. Reopen the Shortcuts Apple Pay route? Without it or something like it, push 1 works only in the demo.
2. Is background location acceptable for the product, or does step A stay?
3. Daily caps and quiet hours: are the proposals above right?
4. Does anyone hold a paid Apple Developer account for this app?
