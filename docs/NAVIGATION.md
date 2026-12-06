# Navigation (#236)

One structure for the whole app. Decided by Péter on 6 Dec 2026. Build into this; ask the #236 session before changing it.

## Tabs

| Tab | Route file | Owner of the content |
|---|---|---|
| **Today** | `app/(app)/(tabs)/index.tsx` | #237 |
| **Money** | `app/(app)/(tabs)/money.tsx` | #238 (the #236 shell ships a plain list of recent purchases; #238 replaces the body) |
| **Goals** | `app/(app)/(tabs)/goals.tsx` | #240 |
| **Your days** | `app/(app)/(tabs)/patterns.tsx` (file name stays, title is "Your days") | #239 |

## The bottom dock

- A solid strip at the bottom of every tab: the black pill tab bar (icon + short label per tab) on the left, the round **Moosa button** on the right. Content scrolls above the strip and never under it.
- Full screens you open from a tab (a purchase, Pauses, ...) get the same strip with only the Moosa button, in the same corner.
- Pop-up layers (glass sheets), onboarding and the Moosa sheet itself have no dock.
- A screen built with `<Screen>` gets the right bottom padding automatically. Never position anything absolutely at the bottom of a tab.

## Settings and adding things

- Settings only through the avatar (your initials), top right of every tab's header. No floating buttons anywhere.
- Right next to the avatar, a round **+**: the one place to add anything (a cash purchase, how your day is going, or anything else for Moosa). It opens the `/add` sheet.

## Moosa's line

- When Moosa has something useful to say about the screen you're on (not on Today, which has Moosa's own line in the page), one short line appears in the dock, above the tab bar (on an opened screen: left of the Moosa button). Tap it to ask Moosa about it; the x hides it until Moosa has something new. It comes from `GET /api/moosa-line` for the current context, so a screen that sets `useMoosaContext` gets the right line for free.

## Headers

- Tabs: dark hero with the same top row: left the screen's own control (logo, day pills), right the avatar.
- Opened screens: round 44pt back chevron top left (`<BackButton />`), same spot as the close button on glass layers.

## Moosa (one Moosa, many conversations)

- One Moosa, with separate **conversations** (#263, decided by Péter on 6 Dec). Each conversation is its own chat room, so Moosa only reads the one that is open. Top right of the sheet: the clock icon opens the conversations list (a drawer from the left: "From Moosa" pinned on top, then your conversations by Today, Yesterday, Previous 7 days, Older, each with a model-written title, the start of Moosa's last answer and a time; swipe left to delete, with Undo for 5 s; "Delete all conversations" at the bottom), and the pencil starts a new one with the screen's chip attached again.
- Opening Moosa picks up your latest conversation only if it is under 30 minutes old and about the same thing (the same chip, or none); otherwise it starts a new one. Touch and hold the Moosa button to always start a new one.
- **From Moosa** is Moosa's own room: its nudges and Pause notes show there (and on Today's card), never in your conversations. Habit questions are stored there too but are answered on Today, so the thread leaves them out. You can reply there, and Clear empties it.
- Kept: your 10 newest conversations, or everything from the last 14 days, whichever is more; older ones are deleted on the server every hour. From Moosa is not part of that rule.
- The separate goal chat (`goals-chat`) is gone: adding, changing and removing goals happens in Moosa, and a drafted goal can be edited right on its card before you confirm it.
- Opens as a full dark-glass sheet from the Moosa button: `router.push("/moosa")`.
- **It knows what you're looking at.** Each screen tells it with one hook:

```tsx
import { useMoosaContext } from "@/lib/moosa-context";

// While this screen is focused, the Moosa button opens with this context.
useMoosaContext({ screen: "purchase", label: "Lidl · 3 450 Ft", transactionId: id });
```

  `screen` is one of `today`, `money`, `goals`, `days`, `purchase`, `pauses`, `week`, `day`; `label` is the short chip text the user sees ("This week", "Lidl · 3 450 Ft"); optional `transactionId` (a purchase) and `date` (`YYYY-MM-DD`, a day). Tabs set a default; a screen that shows one item should set its own. The user can remove the chip before asking.

- To open Moosa from your own button (e.g. "Ask Moosa about this"): `openMoosa(context?, text?)` from `@/lib/moosa-context`.
- Suggested questions only show in an empty conversation: 4, written for you and the screen from your own data (`GET /api/moosa/suggestions`), only ones Moosa can answer, and never the same set twice in a row on a screen. Under them, "Pick up where you left off" offers your two latest other conversations.

