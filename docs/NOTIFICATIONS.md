# Notifications (#272)

One sequence for everything Moosa puts on the lock screen. Decided by Péter on 6 Dec 2026 (P1 a, P3 a, P4 a, P5). The code is `apps/api/src/lib/moosa/{plan,sequence}.ts` (server) and `apps/mobile/lib/notifications/` (phone). Change the rules here first, then in `sequence.ts`, where every rule below has a test in `apps/api/test/moosa/sequence.test.ts`.

## How it works

1. When the app opens or comes back to the front, the phone asks `GET /api/nudges/plan`.
2. The server plans the next 7 days: every pattern with a usual weekday and time that works against an active goal (P4) gets a nudge 45 minutes before its usual time, with up to two cheaper places near where that purchase usually happens (P3). It then applies the sequence rules below.
3. The phone cancels what it scheduled last time and schedules exactly this plan as **local** notifications. They work in Expo Go and with the app closed; no Apple account or remote push is needed.
4. Remote push (`apps/api/src/lib/moosa/push.ts`) stays for real-time events later (#271 and beyond). Today it carries only the Sunday gym question.

## The types

| Type | When | Lock screen | Buttons | Tap opens |
|---|---|---|---|---|
| **Nudge** | 45 min before a pattern's usual time ("Burger King, Tuesdays around 17:25" → 16:40) | Title: "Before Burger King today?" Body: the two places with walking minutes and price, and what either keeps for the goal: "Leves, 3 min: 1 890 Ft · Tesco Expressz Kálvin tér, 4 min: 1 199 Ft. Either keeps 1 460 Ft for your Japan trip." | **Show me**, **It's fine** | The place card (`/nudge/<pattern>`) |
| **Evening line** | 21:00, only on a day you chose a place from a nudge | Picked: "You picked Leves today. 1 460 Ft stayed with your Japan trip." Going, not paid yet: "Did Leves work out? Pay there and Moosa counts what it kept." | none | Today |
| Weekly gym question (#145) | Sunday 19:00, remote push | unchanged | none | Gym week |

There are no other notification types. Anything that is not essential to the loop was cut: no morning summaries, no streak reminders, no "you haven't opened the app" pings.

## The rules

- **At most 2 nudges a day, plus 1 evening line.** The earlier one wins; the evening line never pushes out a nudge.
- **Quiet hours 22:00–08:00.** Nothing fires in them, and nothing is moved into the morning: a nudge whose moment is in quiet hours is simply not sent.
- **At least 3 hours between any two notifications.**
- **Cancel rules (today's nudge is dropped at the next plan):**
  - you already chose from this nudge ("I'll go here" or "It's fine");
  - the pattern already happened today (a purchase in its category before the window);
  - an on-goal meal: a food purchase in another category in the 3 hours before the window ("you already ate").
- **"It's fine"** (on the lock screen or the card) marks the pattern fine: it never nudges again and its score effect follows `docs/SCORE.md`, "What Moosa learned". Undo it on Your days.
- **No nudge without a place.** If no listed place near the usual spot is cheaper and open at that time, there is no nudge.
- **No nudge without a goal it works against.** A goal that covers the spending (a Limit on it, a Swap away from it) counts, and so does a savings goal for discretionary spending (fast food, delivery, restaurants, bars, shopping, entertainment, coffee).

## Known limits

- Cancelling needs the app to have been opened after the purchase: the phone holds the schedule, and without remote push the server can't reach in. When the bank notification arrives while the app is closed, the nudge may still fire that day. Remote push (later) removes this.
- The phone keeps the last plan when it is offline, and plans again on the next open.
- Expo Go shows the notifications under "Expo Go". A development build would show "Moosa" (needs an Apple account, P6 skipped).

## What the words may contain

- Place names, prices, walking minutes and the goal's short name ("your Japan trip"). Prices come only from `places.json` (the places' own sites); minutes are estimates from the usual spot.
- Never a person's name: a usual "shop" that reads like a person's name is replaced by the category (#199).
- Never guilt words, health or body comments.
- Lock-screen previews follow the phone's own setting. On a Face ID iPhone the default shows them only when unlocked.

## Permission

The phone asks for notification permission only after a one-line why on the pattern card on Your days ("Want a heads-up before Tuesday, with a cheaper spot nearby?"), when Moosa has found a pattern it can nudge about. Never at first launch. Denied: the card says how to turn it on in Settings, and nothing else asks again.
