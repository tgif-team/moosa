# Features for later

Everything we want that is not in the [MVP](MVP.md). Work starts here after the MVP gate (Sat 14:00). Order within each tier is the suggested build order. IDs in brackets refer to [PRD.md](PRD.md) §8.

When you pick one up: open an issue, label it `later`, branch from `main`.

## How ideas get routed

This file is a running list. Any new idea goes through the same three questions:

1. **Does an open issue already cover it?** Add it to that issue (description or comment) and note it in the log below.
2. **Is it needed for the MVP loop and nobody covers it?** New issue in the `MVP` milestone, with a recommended person in the title.
3. **Otherwise** it goes into a tier below, and becomes an issue when someone picks it up.

### Routing log

| Date | Idea | Where it went |
|---|---|---|
| 5 Dec | Every Pause reason and decision is saved to the profile and reused | Issue #15 |
| 5 Dec | Score is personal and evolving, with a learning period | `docs/SCORE.md`, issues #9, #12, #13 |
| 5 Dec | Weekly or monthly goal check-in, and how yesterday contributed | `docs/SCORE.md` (daily review), issues #10, #13 |
| 5 Dec | Onboarding asks about everyday life and spending; income later, in ranges | Issue #12 |
| 5 Dec | Import spending history (CSV), calendar and activities to skip the learning period | New issue #24, UI in issue #12 |
| 5 Dec | How the extension signs in and records events | New issue #21 |
| 5 Dec | Onboarding must cover how real purchases arrive; claim only what works now | Issue #12 ("Your purchases" step: statement import now, live purchases marked coming soon); new issue #39 to add the Shortcut setup once #6 is tested |
| 5 Dec | Always-on integrations so Moosa sees the user's real day (calendar now; more sources later); connecting is encouraged, skipping leaves a basic tracker | New issue #40 (phone calendar sync and calendar link), "Connect your day" step in #12. More sources (health, tasks, MCP-style connectors) stay in Tier 2 |
| 5 Dec | Sign-up after the user has seen value | Issue #12 (welcome before sign-up); research on exact placement running |
| 5 Dec | Open banking as the primary way to bring in real purchases, Shortcut as a secondary option | Issue #39 updated; onboarding's purchases step (#12) kept self-contained for it; `docs/MVP.md` decision 14. Becomes its own issue when the team's solution is on GitHub |
| 5 Dec | Predictive model: foresee the next purchase from history, calendar and location, and push a better or cheaper nearby option before it happens | Tier 1 L4 (predictive nudges) and Tier 2 L13 (better options nearby), both rewritten with the examples; builds on L3 patterns. No issue yet: becomes one when someone picks it up after the MVP gate |
| 5 Dec | Real purchases from your own bank account through Enable Banking | New issue #44 |
| 5 Dec | Bank connection becomes the primary purchase source; the Shortcut and notification route is set aside | #6 and #39 closed, the idea kept as L9 below; #46 rewritten (server and app, Péter); `docs/MVP.md` decisions 14–16 |
| 5 Dec | Manage connections (bank, calendar, statement import, MoosPause) after onboarding | New issue #53 |
| 5 Dec | Consent wording and delete-my-data before anyone else connects a bank | New issue #54 |
| 5 Dec | Close the unauthenticated template routes; make the tests run from one script | New issue #55 |
| 5 Dec | Extension works without the phone: sign-in, register and goal setup in the popup | Issue #21 |
| 5 Dec | Web view of the app inside the extension to mirror more features | Tier 2 L24. No issue yet |
| 4 Dec | Real transactions through an iOS Shortcuts notification trigger (untested) | Issues #6 and #4, `docs/DATA_SOURCES.md` |
| 5 Dec | A screen to look back on saved Pause reasons, including the times you left it (demo step 2:35) | New issue #51 |
| 5 Dec | Today design pass: hero gradient that reacts to the phone's tilt, goal cards with more distinction, readable hero text, all text checked with the design skills | New issue #52 |
| 5 Dec | One settings structure: profile avatar on every tab, a Settings page with your profile on top, goals and onboarding answers editable later, Connections as a sub-page | New issue #73 (builds on #53). Profile photo upload is Tier 3 L25 |
| 5 Dec | Change goals after onboarding by chatting with Moosa: it answers with goal cards to add or swap in | Issue #73 (its own glass layer, opened from a "Change goals with Moosa" card on the Goals tab, on the existing goal draft endpoint; the gear by "Your goals" opens a layer to edit or remove a goal). A Moosa that remembers the conversation and sees your current goals needs a new AI endpoint: raise it with #70 (Ask Moosa) |
| 5 Dec | Real bank accounts (own Revolut via Expo Go) next to the sandbox test bank; Mistral training off first | Issue #74 |
| 5 Dec | AI layer: context + realtime — Moosa's live line (Clef decides, Mistral writes, dotwire delivers, push for nudges) | New issues #57 (server) and #58 (phone); spec docs/superpowers/specs/2026-12-05-moosa-live-line-design.md. Builds on Tier 1 L4/L5 without L3 patterns: evidence is a direct count. Nudges fire on app open (dotwire token, 30 min cooldown) and from the demo button |
| 5 Dec | Use dotwire for a live Today: the phone refreshes when a purchase arrives | New issue #81. Related ideas not built: friend check-in and ask-a-friend at checkout (need a friend picker), widgets and Live Activities (need a dev build, not Expo Go) |
| 5 Dec | L22 Chat with the companion: ask about your own spending and get answers from your data | Issue #70 (Ask Moosa: thread in the inbox room, Clef checks the topic, Mistral answers from a privacy-safe pack) |
| 5 Dec | Instead of a plain "planned" toggle, ask what was behind the purchases that pulled a day down (planned, needed, rough day, treat, impulse, plus a few words), with the score "for now" until answered | Issue #65 part 1 (`docs/SCORE.md` "Purchase context"); `source: "chat"` reserved for #70, check-in mood as a future `rough_day` input in #66 |
| 5 Dec | Patterns tab polish: more distinction between patterns and between the parts of the screen, and analytics-style visuals for the numbers (occasions as segments, amounts as bars, time of day, weeks) | New issue #96 (after #68); the occasions view needs the skipped dates from the server (#94) |
| 5 Dec | Ask Moosa remembers the recent conversation (messages picked by how close in time they are) and does not repeat a made-up claim such as "I spent ten trillion yesterday" | New issue #100 (after #70; shares the conversation problem with #99) |
| 5 Dec | Today feels static: make it a loop with a score reveal, a one-tap settle card that ends the day, and a breakdown that opens (Máté) | New issues #101 (plan and order), split between the four: Márk #104 motion kit, #103 `expo-haptics` and phone check, #108 small motion; Máté #105 reveal, #107 day card; Péter #102 server (answer returns the score), #106 what shaped the score; Márton #110 the words; demo step on #18, screen order on #66 and #69. Found on the way: #109 (two sets of tier words). Later: L27, L28 below |
| 5 Dec | Clear the stored chat from the app: Ask Moosa and the goal chat | Issue #119. `clearRoom` in `apps/api/src/lib/chat-clear.ts` is ready for #120 (delete my data) |
| 5 Dec | The goal chat keeps its conversation, and a follow-up like "make it 8000" changes the goal Moosa just drafted | Issue #99 (its own dotwire room per user; context pulled in using #100's time-gap picker; spec docs/superpowers/specs/2026-12-05-goal-chat-dotwire-design.md). Clearing it is #119, built on the same branch |
| 5 Dec | Week view (L15, L16): the seven days on Today as columns in the tier gradients, not a line (the app has no drawing library); weekly check-in with keep, adjust or drop | Issue #69, branch `feat/69-week-view`. Answers are kept on the phone and the reviewed week is not frozen (both would need a new table); patterns stay out of the check-in |
| 5 Dec | "Your week" card rethought after a reference card: one big average with its change against the usual, the bars as the biggest element in the middle, an inset box with three facts and the link to the check-in; colours unchanged | Issue #69, same branch. Today now asks for 28 days so the change uses the check-in's rule (adds to #135) |
| 5 Dec | Ask Moosa acts from the conversation: cards the user confirms with one tap (purchase context up to 7 days back, goals, pattern answers) and lookups of older purchases, past days and Pause reasons | Issue #146, branch `feat/146-agentic-chat`; spec docs/superpowers/specs/2026-12-05-agentic-chat-design.md. The tap is a dotwire message and the room is the action log; no new table. Consent wording changed (`docs/CONSENT.md`, Ask Moosa row) |
| 5 Dec | A profile that updates itself: what Moosa knows about you with where each line came from, a way to take a line back, new habits looked for after onboarding, and a 'Fine for me' pattern scoring as a treat on purpose | Issue #144, branch `feat/144-profile`; spec docs/superpowers/specs/2026-12-05-self-evolving-profile-design.md. Computed on read, no new table; the rule is in `docs/SCORE.md` ('What Moosa learned'); weights do not move |
| 5 Dec | A way to bring back a pattern answered "Fine for me" after the Undo card is gone | Tier 3 L29, after the demo (Péter); the API side is in #94 |
| 5 Dec | #147 closed after #191 (phone location, position-aware nudges) and #210 (clothes alternative after a Pause). Three pieces were not built | Moved here (issue freeze): the timed push before the usual purchase stays in L4; ranking by liked places and kinds beyond food and clothes are in L13 |
| 5 Dec | #18 (demo checkpoint) closed: integration checks ran on `main` (Márton, Sat ~17:00) and the loop works. Not done: two clean run-throughs by someone who did not build that part; goal drafting checked once against the real Mistral model with the three #8 sentences (Swap + Limit, friendly follow-up, Hungarian); the bank step shown live on its own account with the sandbox bank; `docs/DEMO.md` script updated for the reveal and settle moment at 1:25 and for the "Fine for me" cap (#203: the persona over her limit stays at 35) | Demo rehearsal before Sun noon (Márton, DEMO.md); not features, kept here so they are not lost |
| 5 Dec | A gentle loading moment built on the Spark M logo, in place of the blank frame at app start and the plain spinner | Issue #174 (Máté), after the demo. `LoadingMark` and `LaunchFrame`; the one motion loop allowed, in `docs/DESIGN.md` (Motion) |
| 5 Dec | Morning check-in (#66) follow-ups: a one-line "Yesterday" summary under the hero's number on the first open of the day; the check-in mood in the onboarding consent wording; the mood as a hint for the `rough_day` answer (docs/SCORE.md) | Tier 3, no issue yet (issue freeze). Logged by #66 |
| 5 Dec | A saving goal keeps its purpose and its weekly or monthly rhythm on the goal card: "15000 a week for car maintenance" now reads "Car maintenance fund, every week" under "15 000 Ft by 12 December 2026" | Issue #133, branch `feat/133-goal-purpose`. The model only says whether the amount is weekly or monthly; code sets the first date and writes the words into the goal's existing short line, so there is no database or app change. Not done: the recurring goal itself and the wording edge cases (new issue #226), and the screens that show a saving goal without its purpose (new issue #227) |
| 5 Dec | A test bank on our own server, with seeded purchases, for accounts without real bank access, instead of Enable Banking's sandbox | Built: `apps/api/src/lib/bank/demo.ts` |
| 6 Dec | Push notifications across the whole app: a new purchase opens its questions, a lunch-time nudge with cheaper food nearby, and the other moments that need one | Analysis and design in `docs/NOTIFICATIONS.md`; nothing built yet, no issues opened. Builds on L4 and L13 |
| 6 Dec | One navigation (#236): a one-line AI summary strip above the Moosa button on some screens (Whoop-style), and one "+" to add a cash purchase or a note about your day | First parked as L30/L31, then built in #236 the same day (orchestrator: part of the exit gate). See `docs/NAVIGATION.md` |
| 6 Dec | Money with friends: each payment can carry its own purpose, words and trip or event; a bill paid for others counts at the user's part and the money friends send back is not income; Moosa offers the split from the amounts and days, and offers the next one "like last time" | Issue #234, branch `feat/229-232-234-moosa-acts`; spec docs/superpowers/specs/2026-12-06-moosa-acts-and-friends-design.md. Four new tables, no amount rewritten; the rules are in `docs/SCORE.md` ("Shared purchases and own purposes"), the stored data in `docs/CONSENT.md` ("Stored per payment"). Not built: a push for a split offer, settling who owes whom, removing a whole trip in one step |
| 6 Dec | Moosa changes anything from the conversation: one card and one tap for a payment's category, words or trip, every purchase at a shop, a split, money in, a cash purchase, a check-in, the budget, a trip's name, goals and patterns; every change is a message in the Moosa room and can be undone | Issue #232, branch `feat/229-232-234-moosa-acts`; same spec. Taps outside the chat (split offer, "For this payment") are room messages too, so they are logged and undoable; consent wording in `docs/CONSENT.md` (Ask Moosa row). Not built: changing settings, connections or noticed habits from the chat |
| 6 Dec | "<thing>, N less per week" (e.g. "car maintenance, 15000 less per week"): a saving goal or a spending limit? | Decided in #230: a limit, and Moosa asks when the model guesses saving (`docs/MVP.md` decision 18). The build was issue #248, now part of #262. "N less" read as a cut from current spending, not a cap: issue #249, covered by #240. The recurring saving goal left in #226 is on `main` in 15fb4d9; #229 asked to be ticked and closed |
| 6 Dec | Calendar changes made on the phone (new, moved, deleted events) should reach Moosa, and Google Calendar should connect too | Phone calendar: issue #275 (sent again each time the app opens). A real Google Calendar connection: Tier 2 L32 |
| 6 Dec | Clean shop names and meaning groups, people paid shown as transfer, spot-check script | `docs/CONSENT.md`, `docs/SCORE.md`, issue #264, branch `feat/264-clean-purchases` |
| 6 Dec | Version the demo seed: keep the 5 Dec persona as v1, the up-to-date one is v2 | Issue #291 (`packages/db/src/seed/v1`, `v2`; `pnpm db:seed <email> [v1\|v2]`) |
| 6 Dec | Shop logos: are we allowed to show them, and from which source | Issue #308, PR #314. Péter chose: Google's favicon service for the demo, logo.dev before any public launch (accepted risk below) |
| 6 Dec | A daily start flow (yesterday, fill in, today) and a score sheet you can act on; Today calmer | Issue #315 |
| 6 Dec | Sort unknown expenses from Where it went and Other; one "What was it?" control; link payments to trips at any date; all-time history per shop or person; answer each payment to a person separately | Sorting builder's own issue (opened with its PR); trips side agreed with #269 |
| 6 Dec | Follow-ups seen in the #315 walk-through: the hero's big number slid under the status-bar clock when Today scrolled, and "Yesterday's money" cut its safe-to-spend line (both fixed in #315); a first tap is sometimes dropped right after a screen appears (cause not found; presenter note in DEMO.md) | Péter, 6 Dec: no issue; the tap one stays here |
| 6 Dec | Two #317 gaps (people's unanswered payments in the feed, sorting money in) and the dropped first tap | Tier 3, L33 to L35 (Péter: later, no new additions now) |

## Tier 1: makes the demo much stronger

| # | Feature | What it is | Notes |
|---|---|---|---|
| L1 | Morning review of yesterday | When you open the app in the morning, you review yesterday: score, what you spent, what went well, what to try differently. Guilt-free. | MVP shows the score for a day; this makes it a daily ritual. |
| L2 | Daily check-in input | Tell the AI how your day was (text or voice). It becomes context for the score and the insights. | New context source next to transactions and calendar. |
| L3 | Pattern detection [P1–P4] | Rules find situations that repeat before a kind of spending ("4 of your last 5 long Tuesdays"). Patterns screen with evidence and Yes / Tweak / Fine. | Deterministic rules; AI only words the explanation. |
| L4 | Predictive nudges [N1, N4, N5] | Moosa predicts the next purchase from your history and your calendar, and speaks up before it happens. Example: on Tuesdays around 17:00 between classes you usually buy a hot dog or sandwich at the same corner shop, so a push arrives a little earlier: "Hungry? Here are some better options nearby you haven't tried." Each prediction comes from a pattern with its evidence (time, weekday, calendar gap, place, usual item and cost) and a confidence; nothing is sent below a threshold. Max 2 a day, never when the pattern is marked "fine for me". | Needs L3. Push notifications need a device token and the user's OK. Still open after #147: nudges fire only on app open, a purchase, a Pause or the demo button; there is no scheduler for a push before the usual time. |
| L5 | Companion persona | One consistent, friendly voice across onboarding, review, Pause and nudges, with tone rules (no shame, no diet talk). | Shared prompt file used by every AI call. |
| L6 | Richer onboarding | A few prompted questions about your life and routine, not just one goal box. Goals stay editable later. | |
| L7 | Pause: smarter context | The pause uses today's score, budget left, and recent reflections, and shows past reasons for similar purchases. | Builds on the MVP extension. |
| L8 | Demo controls [D9] | Hidden menu: time travel, set location, reset to seed. | MVP has inject and reset only. |
| L27 | Morning story | On the first open of the day, a full-screen sequence: the score reveal, settle the day, the check-in, done. Reuses the parts from #101. | Needs #105, #107 and #66. Considered and set aside in #101 as too large before the freeze. |
| L28 | Settled days in the week strip | Each day of the 7-day line shows whether it was settled, with a count ("5 of 7 settled this week"), never a streak that breaks. | Needs #69 and a settled flag per day from the server (#102 explains why there is none). |
| L26 | Ask a friend | When MoosPause stops a purchase at checkout, the user can tap to ask a friend whether to go ahead. | Needs friend accounts and a friend picker, which the app doesn't have; nice to have, not essential. Noted with #81 in the routing log. |

## Tier 2: real data instead of seeded

| # | Feature | What it is | Notes |
|---|---|---|---|
| L9 | Live purchases from notifications [D1] | A purchase shows up seconds after paying, from the bank's or Wallet's notification. | Set aside on 5 Dec (#6 and #39 closed): our app cannot read other apps' notifications; the only route found is an iOS Shortcuts automation the user sets up, never tested on a phone. The bank connection (#46) is the primary source instead and can show a payment within about a minute while the app is open. Worth revisiting for instant feedback; notes in [DATA_SOURCES.md](DATA_SOURCES.md). |
| L10 | Real calendar [D4] | Device calendar and Moodle iCal URL. | |
| L32 | Google Calendar connection | Sign in with Google once; the server keeps the calendar up to date itself, and Google pings our server when something changes, so a new, moved or deleted event counts even while the app is closed. | Today Google events already arrive two ways: through the phone's calendar when the Google account is added in iOS Settings → Calendar → Accounts (sent again on each app open since #275), or by pasting Google's secret iCal address as a calendar link (fetched again when older than 6 hours). Building it: better-auth `linkSocial` with the read-only calendar scope and offline access; incremental sync with a sync token (it returns deletions too; a 410 means a full resync); `events.watch` to an HTTPS address on the deployed API. Costs: calendar is a sensitive scope, so until Google verifies the app it allows 100 named test users, shows an "unverified app" warning and the sign-in lasts 7 days; Google's pings carry no event data and are not fully reliable, so polling stays as a backup; each watch expires and must be renewed by a scheduled job, which the API doesn't have yet; `docs/CONSENT.md` and PRD §9.2 need wording for storing the Google token. Mostly helps Android users and people who don't add Google to their phone. |
| L11 | Workouts [D5] | Health workouts, or a gym geofence. | |
| L12 | Location and place matching [D3] | Where the purchase happened, shown on a map. | |
| L13 | Better options nearby [N2, N3] | Paired with L4: the nudge names a concrete alternative close to where you are right now. Two kinds: something that fits your goal better ("a proper meal 4 minutes away"), or the same kind of thing for less ("Planning on the burger place again? Here is a more affordable option nearby that also fits your goal"). Prefers places you have not tried. Curated list of about 20 places for the demo; real places data later. | Location and food + clothes shipped in #147 (#191, #210). Still open: ranking by places the user likes, and kinds beyond food and clothes. |
| L14 | Pause on Safari and mobile | Safari extension, or an in-app/Shortcuts version for phone checkouts. | |
| L24 | Web view of the app in the extension | An embedded view of the Moosa app inside the extension, mirroring more of its features than the popup does. | Needs sign-in from the popup (#21). No issue yet. |

## Tier 3: nice to have

| # | Feature | What it is |
|---|---|---|
| L15 | Weekly check-in [G5] | Score trend, goal outcomes, keep / adjust / drop. |
| L16 | Score history [S2] | 7-day sparkline on Today. |
| L17 | Analytics [S3] | Spend by category, income vs spend, monthly trend. |
| L18 | Manual entry and recategorising [D7] | Covered on 6 Dec by #232: adding a cash purchase and recategorising one payment, or every purchase at a shop, by telling Moosa. One payment can also be recategorised on its screen ("For this payment", #234), and a cash purchase added from the "+" sheet (#236). |
| L19 | Income detection [D2] | |
| L20 | Reflection journal | All your Pause reasons in one place, with what you decided. |
| L21 | Privacy controls [§9.2] | Per-source off switch, one-tap delete my profile. |
| L22 | Chat with the companion | Ask about your spending. |
| L23 | Pattern decay [P5] | |
| L25 | Profile photo | Upload your own picture for the Settings avatar. Needs an upload endpoint, storage and an image picker. Initials until then (#73). |
| L29 | Patterns you set aside | A small "Set aside" section at the bottom of the Patterns tab listing the categories answered "Fine for me", each with **Bring back**. The API already supports it (`verdict: "none"`, #94). Decided by Péter on 5 Dec: after the demo. Until then, Undo shows right after answering. |
| L33 | Unanswered payments to people in the money list | Today they show as "Not spending" in the feed while Where it went counts them as "to sort" (#317). Show them as "to sort" in the feed too. |
| L34 | Sort money coming in | A payment someone sent you (e.g. a parent) has its all-time history but no "What was it?" card (#317). Add the card for money in. |
| L35 | First tap sometimes ignored | Seen a few times in the simulator right after a screen appears (#315 walk-through); cause not found. DEMO.md has a presenter note. |

Moved into the MVP on 5 Dec: CSV import of spending history [D8], as the onboarding head start.

## Accepted risks

| Risk | Owner | Plan |
|---|---|---|
| Real notification reading may not work in Expo on iOS | Closed 5 Dec | Not pursued (L9). Purchases come from the bank connection and statement import; the injector is a demo tool. |
| The bank connection has only run against a faked bank, and the deployed server has no Enable Banking settings yet | Péter (#46) | Statement import and the seeded persona carry the demo if it is not ready. |
| Without an agreement with Enable Banking, real banks are limited to the registered person's own accounts | Márton (#54) | Sandbox test bank in the demo, said out loud; allow-list for the one real account. |
| Extension checkout detection misses some shops | Lane D | Demo on 2–3 tested shops; list them in the demo script. |
| Mistral latency during live demo | Lane B | Mock fallback and cached responses for the demo persona. |
| Shop logos come from Google's undocumented favicon service, which has no terms of its own; trademark use and logo copyright are not yet checked by a lawyer (#308) | Márton (lawyer check), Péter (logo.dev account) | Demo only. Before any public launch: switch to logo.dev (`SHOP_LOGOS=logodev` + `LOGO_DEV_TOKEN`), add its attribution link if we count as commercial, and get the 5 "lawyer should confirm" points on #308 answered. `SHOP_LOGOS=off` turns logos off at once. |
