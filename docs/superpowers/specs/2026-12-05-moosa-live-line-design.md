# Moosa's live line: context, Clef, Mistral and dotwire

- **Work:** Moosa gets a live line to the phone, built on the user's existing dotwire inbox room.
  - **Pause:** a Pause saved from the MoosPause extension shows up on the phone within about a second as a card, and Today refreshes.
  - **Purchase:** a fresh purchase (injector or bank) does the same. When it follows a nudge, Moosa recognises the aligned choice.
  - **Nudge:** before a likely purchase, a "now" context pack plus cheap rules decide whether Moosa may speak, Clef decides whether *now* is the moment and which goal to mention, and Mistral writes the line. The nudge arrives as a card in the app and as a push banner when the app is in the background.
- **Scope:** two issues, both recommended for Márk.
  - **Server issue (#57):** "now" pack, rules, Clef + Mistral, the `moosa_messages` log, the dotwire bot, Expo push, push-token route, `POST /api/demo/nudge`, plus the triggers in the reflection, inject and bank-sync paths.
  - **Phone issue (#58):** inbox listener, Moosa card on Today, push permission and token registration. Depends on the server issue.
  - **Out of scope:** no clock-driven nudges, no inbox history screen, no actions on the card, no chat with Moosa, no profile summary.
- **Locked decisions:**
  - **One in-API pipeline, `speak(userId, trigger)`** (approach A), called from the three triggers. Chosen because it means few files, one path to test, and every Moosa message goes through dotwire.
  - **Rules first, then Clef.** Rules keep it predictable and supply the evidence line (PRD §9.1, anti-nagging); Clef judges the moment and picks the goal.
  - **What fires a nudge:** (revised 2026-12-05) two triggers.
    - **App open over dotwire:** `GET /api/chat/token`, which the phone calls whenever it connects to dotwire, also runs `speak(userId, { type: "open" })` without waiting for it. All the normal gates apply, and a per-user in-memory cooldown of `OPEN_COOLDOWN_MS = 30 min` means token refreshes (about every 15 min) can't turn it into a timer. Chosen because the user prefers dotwire to carry the moment, and it makes "steps in before the decision" real on real days with no timer and no new phone code.
    - **The demo function** `POST /api/demo/nudge` with an optional fake "now". The demo runs on a Sunday, when the real gate finds no evidence, so the button stays.
    - **No timer for nudges** (your decision).
  - **The context pack is computed, not stored.** Only the message log and push tokens are stored, because a saved snapshot goes stale the moment a purchase lands.
  - **dotwire delivers in-app; Expo's push service delivers banners.** dotwire can't wake a suspended iPhone. Moosa posts as the bot user `moosa` with `sendAsUser`, so dotwire's hooks run.
  - **Pause messages use a fixed template, not Mistral.** They have to be instant.
  - **"Max 2 a day" covers nudges only.** Pause and purchase messages answer something the user did.
- **Open assumptions** (each has a check in the handoff):
  - ~~dotwire's postSend hook also runs for `sendAsUser`.~~ **Verified 2026-12-05** on local dotwire 0.7.1: `sendAsUser` fires presend then postSend; `sendSystemMessage` fires neither. Push stays in the postSend hook (preferred: dotwire carries every Moosa message and its push).
  - `expo-notifications` remote push works in Expo Go on a physical iPhone on SDK 58 with an EAS project ID. If not, the demo needs a development build.
  - The Clef threshold of 0.5 holds on the seeded persona's demo moment (the probe below gave 0.63 for a hand-written equivalent).

## Push sequence: the weekly gym question (#145, added 5 Dec)

The second kind of push, decided by Péter on 5 Dec (#145, point 7). It changes the anti-goal below ("pushes for anything but nudges"): this one push a week is allowed too.

- **Who:** users whose purchases show a gym membership (`findGymMembership` in `apps/api/src/lib/gym/membership.ts`: payments naming a gym, from one merchant, roughly monthly, at least twice, the last within 45 days). A membership only means the user *might* train; it never makes a day a training day.
- **When:** Sunday from 19:00 to 22:59, Budapest. `startGymSchedule` (`lib/gym/schedule.ts`) is an in-process timer like the bank refresh: every 15 minutes it checks the clock and does nothing outside that window.
- **What:** one push, "Did you get to the gym this week?", with `data: { type: "gym-week", week }` (the Monday the week starts on). A tap opens the answer sheet (`app/(app)/gym-week.tsx`): "A few times", "Once", "Not this week". The answer goes to `PUT /api/gym/week` and is stored in `gym_checkins`.
- **Limits, in order:** a membership; push turned on (a registered push token); fewer than `MAX_NUDGES_PER_DAY` (2) nudges already sent that day; and once a week per user (the push is claimed as a `gym_checkins` row first, so two ticks or two servers ask once; a week the user already answered in the app is never asked). The gym push does not count toward the nudge limit itself.
- **The cost line:** after three "Not this week" answers in a row, the sheet shows one calm line, once per user ever: "Your membership is X Ft a month and you haven't been lately. Keep it, pause it, or keep going?" No push for it, no guilt words, and no answer counts against the score.
- **Demo:** `POST /api/demo/gym { inSeconds?, primeStreak? }` (Demo controls, "Weekly gym question") asks it now, skipping the clock and the nudge limit. `primeStreak` stores two earlier "Not this week" answers so the next one shows the cost line.
- **Later, when the push logic grows:** any new push (a clock-driven nudge, a weekly summary) should share one daily budget with this one, and the gym push could then count toward it.

## Intent and constraints

**Why:** the PRD's promise is "steps in before the decision", and the MVP has no code for it. The jury should see the whole system act as one brain across devices:

> Moosa knows your day (context), decides when to speak (Clef), says it well (Mistral), and reaches you instantly on any device (dotwire).

dotwire is the team's own realtime product, so showing it carrying every Moosa message is a pitch point in its own right.

**Demo moments this must make possible:**
1. **Pause:** on the laptop, Pause at checkout and pick "Leave it". The phone next to it shows "You left the wolt.com order. Nice pause." and Today refreshes, with no pull.
2. **Nudge:** the debug menu sends `POST /api/demo/nudge { at: "<today> 17:15" }`. Within about 3 s, the phone shows a nudge quoting the user's goal words and the evidence ("4 of your last 5 long Tuesdays"). With the app in the background, it arrives as a banner.
3. **Purchase:** the presenter buys the alternative (injector or real card via bank sync). The phone shows a line recognising that it fits the goal, and the nudge's outcome is stored as `followed`.

**Success:**
- Each moment works on the deployed API with a physical iPhone.
- A user with no goals, no evidence or 2 nudges already today gets no nudge, and the demo endpoint says which rule stopped it.
- Clef or Mistral being down never breaks a Pause or a purchase. The demo endpoint has `force` as its disclosed fallback.

**Anti-goals:**
- **Nagging:** pushes for anything but nudges, more than 2 nudges a day, or a nudge with no evidence.
- **Shaming:** a purchase that repeats the pattern gets a neutral line or none, never "you ignored Moosa".
- **Diet talk.** `TONE_RULES` already applies to every Mistral call.
- **Raw data to a model:** no calendar titles, no raw bank strings, no coordinates (PRD §9.2).
- **Slowing the extension:** the reflection POST must not wait for dotwire.

**Constraints:**
- Hackathon pace. Feature freeze is Sun 08:00.
- The repo conventions in `CLAUDE.md`:
  - routes in `apps/api/src/routes/<feature>.ts`
  - tables in `packages/db/src/tables/<feature>.ts`
  - shared schemas in `packages/shared/src/<feature>.ts`
  - mobile components in `apps/mobile/components/<feature>/`
- Adding `expo-notifications` must be announced to the team.
- Base the work on `origin/main`. The local `feat/21-pause-auth` branch is 54 commits behind, and main has the bank sync, Today screen and debug helpers this builds on.
- Time zone: `Europe/Budapest`, the same as `context.ts` and the score engine.
- No new server dependency. Expo push is one `fetch`.

**Approaches considered:**
- **A. One in-API pipeline called from the triggers** *(picked)*.
- **B. React to events** (Postgres notifications or dotwire room event streams). Routes stay untouched, but it needs a long-running listener and reconnects, and adds a second moving part during the live demo.
- **C. dotwire's moderation worker with Clef as its classifier.** A clever showcase, but that worker judges messages users send, and Moosa deciding to speak isn't one.

**Push transport considered:** dotwire alone can't do it, because iOS suspends the app's socket in the background. A future dotwire feature could store device tokens and push to anyone who isn't connected. Moosa's postSend hook is the prototype for it.

## Proposed design

### Data flow

```
Pause reflection saved ─┐
Fresh purchase saved ───┼─► speak(userId, trigger, { at? })
POST /api/demo/nudge ───┤        │
GET /api/chat/token ────┘        │   (app open, 30 min cooldown)
                                 ├─ pause:    template text
                                 ├─ purchase: loop check (Clef) ─► text (Mistral or template)
                                 └─ nudge:    buildNow ─► rules ─► Clef ─► Mistral
                                 ▼
                     insert moosa_messages row
                                 ▼
          dotwire.sendAsUser(inboxRoomId(userId), "moosa", JSON)
                                 │
                   presend (existing word filter) ─► delivered live to the phone
                                 │
                   postSend: kind = nudge ─► Expo push to the user's tokens
```

### Shared contract: `packages/shared/src/moosa.ts` (re-exported from `index.ts`)

```ts
export const MOOSA_SENDER_ID = "moosa";
export const moosaMessageSchema = z.object({
  v: z.literal(1),
  id: z.uuid(),                       // moosa_messages.id
  kind: z.enum(["pause", "purchase", "nudge"]),
  body: z.string().max(300),
  goalWords: z.string().nullable(),   // the goal's original words, quoted on the card
  evidence: z.string().nullable(),    // e.g. "4 of your last 5 long Tuesdays"
  createdAt: z.iso.datetime(),
});
export type MoosaMessage = z.infer<typeof moosaMessageSchema>;
```

The inbox already carries DM notifications: `{roomId, senderId, seq}` JSON from the sender `system`, posted by `postSend` in `apps/api/src/dotwire.ts`. The phone tells them apart by `senderId === MOOSA_SENDER_ID` plus `moosaMessageSchema.safeParse`. Anything that fails to parse is ignored.

### Tables: `packages/db/src/tables/moosa.ts` (re-exported from `schema.ts`, then `pnpm db:push`)

- **`moosa_messages`**:
  - `id` uuid pk
  - `user_id` → user, cascade
  - `kind` (`pause|purchase|nudge`)
  - `trigger` jsonb: `{type:"reflection", checkId}` | `{type:"purchase", transactionId}` | `{type:"demo", at, forced}` | `{type:"open"}`
  - `decision` jsonb, nullable: the rule result, Clef's raw answers, the threshold used, and which text source was used (`mistral|template`)
  - `body` text
  - `goal_id` uuid, nullable, → goals, set null
  - `evidence` text, nullable
  - `dotwire_seq` int, nullable: null means it wasn't delivered
  - `outcome` text, nullable (`followed|ignored`, nudges only)
  - `created_at`
  - Index on `(user_id, created_at)`.
  - Unique partial index on `(trigger->>'transactionId')` where kind = purchase, so a purchase never gets two messages.
- **`push_tokens`**:
  - `token` text pk
  - `user_id` → user, cascade
  - `updated_at`
  - Re-registering the same token for another user moves it (upsert on `token`).

### Server modules: `apps/api/src/lib/moosa/`

**`now.ts`: `buildNow(userId, at = new Date()): Promise<NowContext>`**
- Loads the user's goals and the last 42 days of transactions, calendar events and workouts, plus Moosa's messages today.
- **Reuses `buildContext`** (`apps/api/src/lib/context.ts`) by passing a synthetic transaction `{ id: "now", category: null, occurredAt: at, locationType: null }`. That gives `hoursBooked`, `lastEventEnd`, `workoutToday`, `hoursSinceLastFoodPurchase`, `deadlineWithin48h`, `timeOfDay` and `weekday` with no new logic.
- Adds:
  - `goals`: `[{ id, type, words }]`
  - `spentToday`: sum of today's non-fixed purchases, as a string with currency
  - `nudgesToday`: count of today's `moosa_messages` with kind nudge
  - `similar`: `{ matched, of, outcome, label }`, the evidence:
    - "Similar days" (`of`) are the days in the 42 days before `at`'s local day with the same weekday and the same day type. The day is long when booked class hours are 5 or more.
    - `outcome` is the most common category among those days' purchases within ±90 minutes of `at`'s local time of day.
    - `matched` counts the similar days with a purchase of `outcome` in that window.
    - `label` is built in code, e.g. `4 of your last 5 long Tuesdays`.
- **Everything is read as of `at`:** only rows with time `< at`. A past `at` must not see the purchases that came after it.
- No calendar titles leave this function.

**`rules.ts`: `nudgeGate(now): { ok: true } | { ok: false, reason }`**, pure and unit-tested. Reasons, checked in order:
- `no_goals`
- `daily_limit` (`nudgesToday >= 2`)
- `no_evidence` (`similar.matched < 3 || similar.matched / similar.of < 0.6`, the PRD P1 thresholds)

PRD N4's "suppress if an aligned purchase already happened" is left out (my call). Swap goals' `prefer` is free text with no reliable category mapping, and nudges are demo-only here.

**`speak.ts`: `speak(userId, trigger, opts?: { at?: Date; force?: boolean; deps? })`**
- **pause** (`trigger.type === "reflection"`):
  - Template, using the check's site from `purchase_checks`:
    - left: `You left the ${site} order. Nice pause.`
    - continued: `Saved your reason. Enjoy it.`
  - No model call.
- **purchase** (`trigger.type === "purchase"`), with the transaction loaded:
  - If a nudge with `outcome IS NULL` was sent in the last 3 hours, ask Clef: `loop: choice { followed: "fits the nudge's goal", repeated: "the usual pattern happened", unrelated: null }`. The state holds the nudge's goal words, `similar.outcome`, and the purchase's category and clean `merchantName`.
    - `followed` with confidence ≥ 0.5: the nudge's outcome becomes `followed`. Mistral writes one short warm line quoting the goal words, with template `That fits "${goalWords}".` as the fallback.
    - `repeated`: the outcome becomes `ignored`, and the message is the plain template only. No blame.
  - Otherwise, the plain template: `${merchantName ?? "A purchase"} · ${amount}`.
- **nudge** (`trigger.type === "demo"` or `"open"`; `open` never forces and uses `at = now`):
  1. `buildNow(userId, at)`.
  2. `nudgeGate`. If it fails and `force` isn't set, return `{ sent: false, reason }`.
  3. Call `decide()` with:
     - `speak: noul`, instructions as in the probe below
     - `goal: choice` over goal ids (criteria = the goal's words), plus `none`
  4. Send when `speak.noul >= NUDGE_THRESHOLD` (0.5), or when `force` is set. Otherwise return `{ sent: false, reason: "clef_said_no", decision }`.
     - If the goal choice is `none` or below 0.5, the nudge still goes out, with `goalWords: null` and no quote (my call). The demo user types their own goal live, and it may not name food at all. The seed's goal is "spend less on delivery".
     - Otherwise the chosen goal's words are quoted.
  5. Mistral writes through `askOrNull` with `NUDGE_TASK`. The input is structured only: time of day, hours booked, workout today, hours since food, the outcome category, `similar.label` and the chosen goal's words. The output is `{ body }`. It's guarded the way insights are: at most 2 sentences and 200 characters, no numbers except those in the input.
  6. If Mistral fails, use the template: `Long day so far. Something filling before the usual ${outcome} stop? (You said: "${words}")`.
- **Delivery (every kind):**
  1. Insert the row.
  2. `dotwire.addRoomMembers(inboxRoomId(userId), [userId, MOOSA_SENDER_ID])`. It's idempotent, and covers users who never opened chat.
  3. `dotwire.sendAsUser(inbox, MOOSA_SENDER_ID, JSON.stringify(message))`.
  4. Store the returned `seq`.
  5. If dotwire throws, log `[moosa] undelivered <kind>` (no content) and leave `dotwire_seq` null.
- **Returns** `{ sent, message?, decision?, reason? }`.
- **Bot role:** none needed. The probe sent as `moosa` after only `addMembers`, with no `setUserRole`.

**`push.ts`: `pushNudge(userId, message)`**
- One `fetch` to `https://exp.host/--/api/v2/push/send` with `[{ to, title: "Moosa", body, data: { id } }]` for each of the user's tokens.
- On a ticket error `DeviceNotRegistered`, delete that token.
- Logs without content.

**`apps/api/src/dotwire.ts` postSend:**
- Keep the existing DM branch.
- Add: if `senderUserId === MOOSA_SENDER_ID`, parse the content. If its kind is `nudge`, look up the row by `id` to get `user_id`, then `pushNudge`. This is needed because the inbox room id is a hash and can't be reversed into a user id.
- The DM branch's `dms` lookup already returns early for inbox rooms.

### Triggers (call sites)

| Where | When | Call | Must not |
|---|---|---|---|
| `purchaseCheck` `POST /:id/reflection` in `apps/api/src/routes/purchase-check.ts` | after `insertReflection` returns a row, before `c.json(saved, 201)` | `void speak(userId, { type: "reflection", checkId: id }).catch(warn)` | wait for it. A 409 means no call. |
| `transactions` `POST /inject` in `apps/api/src/routes/transactions.ts` | after the insert | `void speak(me, { type: "purchase", transactionId: row.id })...` | wait for it |
| bank insert in `apps/api/src/lib/bank/store.ts` (the `tx.insert(transactions)` loop, about line 324 on main) | **after the database transaction commits**, for each inserted row with `dateOnly === false` and `occurredAt` within `JUST_NOW_MS` of now | the same purchase call | message the 89-day history import. Only "just now" purchases count, and at most 3 per sync. |
| new `POST /api/demo/nudge` in `apps/api/src/routes/demo.ts` | the body `{ at?: ISO datetime, force?: boolean }` | `await speak(me, { type: "demo", at, forced }, { at, force })` | run without a session (same check as `/reset`) |
| `chat` `GET /token` in `apps/api/src/routes/chat.ts` | after `addRoomMembers`, before returning the token | `void speak(userId, { type: "open" }).catch(warn)` when the user's last open check is more than `OPEN_COOLDOWN_MS` ago (module `Map<userId, ms>`, set before calling) | wait for it, or delay the token. A gate refusal is silent (no row, no message). |
| new `POST /api/push-token` in `apps/api/src/routes/push.ts`, mounted in `app.ts` | the body `{ token: string }`, Expo token format | upsert into `push_tokens` | accept without a session |

`/demo/nudge` replies with `speak`'s result, including `decision` (the rule result, Clef's numbers and the threshold), so the presenter can show the jury the number behind the decision.

**The demo moment, traced from the seed** (`packages/db/src/seed/persona.ts` on main):
- Tuesday is the long day (08:00–17:00, about 8 h booked), and every Tuesday has fast food at 17:20–17:29.
- The second-latest Tuesday is the exception (groceries around 18:00).
- The seed covers the 42 days before today. The hackathon demo is on Sunday, which has no classes, so `at` must be **the most recent Tuesday at 17:15**.
- With that `at`, the 5 earlier Tuesdays give fast food on 4: the label reads `4 of your last 5 long Tuesdays`, the PRD's own example. That Tuesday's own 17:2x purchase is after `at`, so it's excluded.
- `hoursSinceLastFoodPurchase` and `hoursBooked` come out as a long day with no food since morning, the state the probe scored 0.63.
- The debug button computes "last Tuesday 17:15" itself. This is persona-specific on purpose.

### Phone (second issue)

- **`apps/mobile/lib/moosa.ts`: `useMoosaInbox()`.**
  - Gets the inbox id from the existing `GET /api/chat/rooms` (`inbox`). The mobile app must call `GET /api/chat/token` first; the existing `DotwireProvider.getAccessToken` already does.
  - Runs `useRoom(inbox, { history: 5 })` and keeps the messages from `MOOSA_SENDER_ID` that parse as `moosaMessageSchema`.
  - When a newer `seq` arrives, it calls `queryClient.invalidateQueries({ queryKey: reviewKey })` and the transactions key.
  - Returns the latest message.
- **`apps/mobile/components/today/MoosaCard.tsx`**, at the top of Today's content in `apps/mobile/app/(app)/(tabs)/index.tsx`:
  - It shows "● Moosa · <relative time>", then `body`, then the quoted `goalWords` and `evidence` in caption style when present.
  - A dismiss button hides that message until a newer one arrives. Local state, reset on remount.
  - It uses the existing `Card` and `Text` from `components/ui`.
- **Push:**
  - Add `expo-notifications` (announce it).
  - After the user has goals (in the `(app)` layout, once), request permission, call `getExpoPushTokenAsync({ projectId })` and `POST /api/push-token`.
  - Set the foreground handler to show no banner (the card covers it).
  - Tapping a push opens the app. Today is the default tab.
  - Builder's call where `projectId` comes from (`expo-constants` `easConfig` / `expoConfig.extra.eas.projectId`).
- **Demo button:** `useDemoNudge()` in `apps/mobile/lib/demo.ts`, next to `useInjectNotification`. It posts `{ at: <most recent Tuesday 17:15 local> }` and shows the returned `decision` (Clef's number) in an alert. The button goes in the hidden debug menu if #17 has landed, otherwise in the same place as the existing inject and reset controls (my call).

### Failure behaviour

- **Clef down or timing out:** `decide()` returns the caller's fallback (`noul 0`, `none`).
  - Nudge: not sent, reason `clef_said_no`, decision shows `confidence 0`.
  - Purchase loop: treated as `unrelated`.
- **Mistral down:** the template text. `decision.text = "template"`.
- **dotwire down:** the row stays undelivered. The Pause, purchase and demo responses still succeed, and the phone still sees the data on its next refetch.
- **Expo push errors:** logged and dropped. The in-app card is unaffected.
- **Any error inside a fire-and-forget `speak`:** caught and logged with no content. Never thrown into the route.

### Privacy

- Clef (berget.ai) gets only:
  - the "now" pack's numbers and booleans
  - goal words
  - category names and a clean merchant name
- Mistral gets the same plus the evidence label.
- No calendar titles, raw bank strings, reasons typed at Pause, or coordinates.
- The message log is cascade-deleted with the user.

### Related doc to update

`docs/superpowers/specs/2026-12-05-pause-connection-design.md` locks "Live update on the phone: refetch, no push". Change that line to point here: refetch stays the fallback, and the live card comes from this design.

## Design validation

**Inspected (on `origin/main` unless noted):**
- `apps/api/src/lib/llm.ts`, `llm-seam.ts` (`askOrNull`), `decide.ts`, `tone.ts`, `context.ts` (`buildContext`)
- `apps/api/src/lib/notification.ts` (the only `decide` caller today)
- `apps/api/src/lib/pause/llm.ts`, `pause/store.ts` (`loadSimilarHistory`, `insertReflection` with `onConflictDoNothing`)
- `apps/api/src/lib/review/insight.ts` (the guard pattern to copy)
- `apps/api/src/routes/purchase-check.ts`, `transactions.ts` (`/inject`), `demo.ts` (`/reset` only), `chat.ts` (`/token` adds the user to the inbox)
- `apps/api/src/lib/bank/store.ts` (insert loop, `JUST_NOW_MS`), `bank/refresh.ts` (`startBankSchedule`, the only timer, every 15 min)
- `apps/api/src/server.ts`, `apps/api/src/dotwire.ts` (`postSend` DM branch, `inboxRoomId`)
- `@dotwire/host@0.7.1` types: `sendAsUser`, `sendSystemMessage` ("Presend/postSend hooks do not run for system injections"), `streamRoomEvents`, `PostSendContext`
- `@dotwire/react` README: `useRoom`, `usePresence` (no presence snapshot)
- `apps/mobile/app/(app)/_layout.tsx` (`DotwireProvider`), `(tabs)/index.tsx` (Today, `useReview`), `lib/review.ts` (`reviewKey`), `lib/demo.ts` (inject and reset hooks)
- `packages/db/src/tables/*` (no existing message, nudge or token table), `apps/mobile/package.json` (no `expo-notifications`; Expo `~58.1.1`)

**Ran:**
- **The Clef probe**, through `decide()` with the repo's `DECISION_API_KEY`, on two hand-written states using the `speak` and `goal` questions above:
  - long Tuesday 17:15, 7 h booked, trained, 9.1 h since food, evidence 4/5: `speak 0.6261`, `goal g1 0.8872`, 897 ms
  - quiet Saturday 11:00: `speak 0.0538`, `goal none 0.5753`, 1483 ms
  - **Conclusion:** the threshold is 0.5, not 0.7, and the latency fits inside the demo's roughly 3 s.
- **Seed trace** (read, not run): with `at` = the most recent Tuesday 17:15, the evidence is 4 of the last 5 long Tuesdays, which passes `no_evidence`. Details are under "The demo moment".
- `rg setInterval|cron` on the local branch found nothing. Main has `startBankSchedule`, so background bank purchases will also hit the purchase trigger (intended, and limited by "just now" + at most 3).

**postSend probe (ran):** a scratch script used the API's `dotwire` client against local dotwire 0.7.1: `room.addMembers(["probe-user","moosa"])` on a fresh room, then `sendAsUser("moosa", …)` returned seq 1 and dotwire's log showed `POST /api/dotwire/presend` 200 then `POST /api/dotwire/postsend` 200. `sendSystemMessage` returned seq 2 with no webhook call. So never-seen user ids can be added as members, and `moosa` needs no role call.

**Not verified:**
- Expo Go remote push on SDK 58
- Mistral's nudge wording quality

None of the proposed code exists yet.

## Interaction and verification handoff

| Surface / symbol | Current | Intended | Consumer updates | Check and expected result | Evidence / unverified |
|---|---|---|---|---|---|
| `moosaMessageSchema`, `MOOSA_SENDER_ID` in `packages/shared/src/moosa.ts` | none | the contract above | API `speak`, `dotwire.ts` postSend, mobile `useMoosaInbox` | shared unit test: a valid message parses; a DM notification `{roomId,senderId,seq}` fails to parse | new |
| `moosa_messages`, `push_tokens` in `packages/db/src/tables/moosa.ts` | none | the columns above, cascade on user delete | `speak`, `push.ts`, `/push-token` | `pnpm db:push` succeeds; deleting a seeded user removes their rows | new |
| `buildNow` in `lib/moosa/now.ts` | none; `buildContext` is per transaction | reuses `buildContext` with the synthetic "now" transaction, plus goals, `spentToday`, `nudgesToday`, `similar` | `speak` | unit test with fixture rows: a 4-of-5 long-Tuesday history gives `similar = {matched:4, of:5, label:"4 of your last 5 long Tuesdays"}`; no event `title` field anywhere in the output | `buildContext` inspected |
| `nudgeGate` in `lib/moosa/rules.ts` | none | ordered reasons `no_goals`, `daily_limit`, `no_evidence` | `speak`, `/demo/nudge` reply | unit test for each reason and the pass case; 3/5 passes, 2/5 and 3/6 fail | PRD P1 thresholds |
| `speak` in `lib/moosa/speak.ts` | none | three kinds; fire-and-forget safe | three triggers | tests with fake `decide`, `askOrNull`, dotwire and db deps: (a) Clef 0.63 → sent, Mistral text; (b) Clef 0.3 → `clef_said_no`; (c) Mistral null → template; (d) dotwire throws → row kept with null seq, no throw; (e) `force` skips gate and Clef | probe numbers |
| `decide()` in `lib/decide.ts` | used by `categorize` only | also nudge `speak`/`goal` and purchase `loop` | none | unchanged | probe ran OK |
| `askOrNull` + `NUDGE_TASK` | 4 seams | 5th seam; output guard like `insight.ts` | none | guard test: over 200 chars or a number not in the input → template | `insight.ts` guard inspected |
| `purchaseCheck` `POST /:id/reflection` | 201 with the saved reflection | the same response, plus a non-blocking `speak` | extension unaffected (the response shape is unchanged) | existing `apps/api/test/pause.test.ts` passes; the reflection reply time doesn't include dotwire (fake a slow dotwire, reply still immediate) | 409 path stays silent |
| `POST /api/transactions/inject` | 201 with the transaction | the same, plus a non-blocking `speak` | mobile `useInjectNotification` unchanged | manual: inject on the deployed API → card on the phone in under 2 s | |
| bank insert in `lib/bank/store.ts` | inserts, no side effects | after commit, `speak` for at most 3 "just now" rows | `syncConnection`, `refreshStaleBanks`, `startBankSchedule` | `apps/api/test/bank.test.ts` passes; a history sync of 89 days sends 0 messages | runs inside a db transaction, so the call must come after the commit |
| `dotwire.ts` postSend | DM → system notification to the recipient's inbox | plus: Moosa nudge → `pushNudge` | none | unit test: a postSend context with sender `moosa` and kind `nudge` calls push once; kind `pause` doesn't; a DM still works | **verified locally:** postSend fires for `sendAsUser` (dotwire logs show presend 200 then postsend 200); re-check once on the deployed dotwire |
| `POST /api/demo/nudge` in `routes/demo.ts` | `/reset` only | `{at?, force?}` → `speak` result with `decision` | the debug menu (#17 owner; or the phone issue adds a button) | manual after `/demo/reset`: `at` = the most recent Tuesday 17:15 → `sent: true`, evidence `4 of your last 5 long Tuesdays`, Clef ≥ 0.5; `at` = Saturday 11:00 → `no_evidence` | seed traced by reading; the Clef number on the real pack is unverified |
| `GET /api/chat/token` | adds the inbox member, mints the token | plus a non-blocking open-time nudge check with a 30 min per-user cooldown | mobile `DotwireProvider.getAccessToken` unchanged | route test with fake `speak`: two token calls within 30 min call it once; the token reply doesn't wait for a slow `speak` | |
| `POST /api/push-token` in `routes/push.ts` | none | upsert, 401 without a session | mobile push registration | route test: 401 signed out; the same token re-posted by another user moves it | |
| `useMoosaInbox`, `MoosaCard`, Today | Today refetches on focus and pull only | a live card plus invalidation on a new Moosa message | `(tabs)/index.tsx` | manual on an iPhone: Pause "Leave it" on the laptop → the card appears in under 2 s with no pull; dismiss hides it until the next one | `useRoom` README |
| Expo push registration | none | permission + token after goals exist; no foreground banner | `_layout.tsx` | manual: background the app, call `/demo/nudge` → a banner within about 5 s; foreground → card only | **unverified:** Expo Go SDK 58 remote push; physical device needed |
| pause-connection spec, "Live update" line | "refetch, no push" | points to this design | none | the doc reads consistently | |
