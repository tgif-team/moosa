# Notifications: where Moosa needs them and how to build them

Checked on `main` 78c8d25, Sun 6 Dec 2026. From reading the code and docs; nothing was run on a phone and the server's `push_tokens` table was not looked at.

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
| 2 | Before the usual purchase (lunch) | Clock, at the user's usual time | New "options near you" screen | P0 |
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

### Push 2: lunch near Kálvin

**Step A, server clock, no background location (recommended first):**

1. Every tick, find users whose usual food window starts in about 20 to 30 minutes, from the same similar-days evidence the nudge uses.
2. Run the existing rules and `speak` with a new `schedule` trigger.
3. The tap opens an options screen. It reads the position then, and asks the server for places near the user: price, walking minutes, "open in Maps".

The push itself cannot say "you are near Kálvin", because the server does not know. The screen can.

**Step B, geofence, later:** the phone watches a few areas (iOS allows 20) and, on entering one between 12:00 and 14:00, asks the server whether to speak. This needs "Always" location permission, a development build, and new consent text: today's text and `docs/CONSENT.md` promise location is never read in the background.

Both need: purchase times (an import with times, or the Shortcut route), and a wider, maintained place list than one campus.

## 5. Order of work

| Step | What | Rough size |
|---|---|---|
| 0 | EAS project ID, real bundle ID, development build, one push on a real phone | Hours, plus the Apple account |
| 1 | Delete the token on sign-out; one tap router; purchase push | Half a day |
| 2 | `notify`, log table, preferences, quiet hours, Android channel | 1 day |
| 3 | Scheduled lunch nudge and options screen | 1 to 2 days |
| 4 | Consent expiry, evening unanswered, week ready, recurring charge | 1 day |
| 5 | Shortcut purchase signal; geofence | Spike first |

Sizes are estimates, not measured.

## 6. Decisions for the team

1. Reopen the Shortcuts Apple Pay route? Without it or something like it, push 1 works only in the demo.
2. Is background location acceptable for the product, or does step A stay?
3. Daily caps and quiet hours: are the proposals above right?
4. Does anyone hold a paid Apple Developer account for this app?
