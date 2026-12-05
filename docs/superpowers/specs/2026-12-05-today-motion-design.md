# Today motion and haptics (#103 + #108)

- **Work:** Today gets felt and moving where something changes: a light haptic when an answer is picked and a success haptic when the day settles (#103); loaded content fades in, Moosa's card is made over and enters, leaves and swaps with the page closing around it, a purchase that arrives live grows into the timeline, and a saved answer shows as a tag on its purchase row (#108).
- **Scope:** mobile only. `apps/mobile/package.json` + `pnpm-lock.yaml` (expo-haptics), `lib/haptics.ts`, `lib/motion.ts`, a new `components/ui/Unfold.tsx`, `components/today/MoosaCard.tsx`, `components/today/Timeline.tsx`, `app/(app)/(tabs)/index.tsx`, `lib/moosa.ts` (`useMoosaInbox` also returns seq and readiness), `lib/today-copy.ts` (+ its test), `docs/DESIGN.md`. One branch `feat/103-108-today-motion`, one PR, closes both issues.
- **Locked decisions:**
  - One small "grow and fade" wrapper (`Unfold`) does every enter and leave in the middle of the page, built the way `DayCard` already closes its gap (animated height plus a negative bottom margin for the gap). Picked over Reanimated layout transitions on every sibling (wraps every Today section, flaky inside a ScrollView in Expo Go) and over `LayoutAnimation` (animates everything in the frame, fights Reanimated).
  - No API work: timeline rows already carry `contextKind` (#102).
  - Row tag order: fixed cost, then the user's own answer, then the goal. Moosa's own guess (`autoContext`) gets no tag; a note-only answer (`contextKind: null`) gets no tag.
  - Answer tag words: `planned`, `needed`, `rough day`, `treat`, `wanted it` (soft variant). "impulse" is not used: no answer gets colder words than another.
  - A new Moosa message replacing a showing card: the old card leaves, then the new one enters (option A).
  - MoosaCard makeover as agreed (header row with Spark M and an in-row dismiss icon, option as a white inset place row, words rise in for a live message, `PressScale`).
  - Nothing is cut from #108: there is time.
  - Every message kind, `purchase` included, takes over the card with the leave-then-enter swap, so an injected purchase shows the row growing in and then Moosa reacting (user's choice over in-place update or ignoring `purchase` messages).
  - Builder-check calls (mine): "live" Moosa message = seq above the room's history baseline; live timeline rows only after the first server answer since mount; the loaded-content fade covers "What shaped the score" and the review block, not the DayCard slot.
- **Open assumptions:** none that change what is built. The real-iPhone frame-rate and haptics check is the user's (see handoff).

## Intent and constraints

Today is the demo's main screen. Right now things pop in and out: placeholders snap to content, Moosa's card appears and vanishes and the cards below jump, a new purchase just appears in the list, and an answer the user gave leaves no trace on Purchases. #108 bridges each of those moments and nothing else; #103 makes the two moments the user causes physically felt. Success: injecting a purchase from the demo menu grows one row in and rolls the score, and Moosa's card then swaps to its new message about that purchase (the inject route queues a `purchase` message, `apps/api/src/routes/transactions.ts:108`); nothing else moves. This replaces #108's "nothing else moves" acceptance line, by the user's choice: the purchase lands, then Moosa reacts, and that is the demo's story; dismissing Moosa's card closes the gap smoothly; a Moosa nudge arriving reads clearly on a projector.

Constraints:
- `docs/DESIGN.md` Motion: motion answers a tap, a changed number or arrived content; nothing decorates, nothing bounces, tabs do not slide; the only loop is the loading glow. Every duration and curve comes from `lib/motion.ts`. Reduce Motion is asked through `useReduceMotion()` only, and with it on nothing travels or scales: fades only, a press dims.
- `docs/DESIGN.md` Voice: no middle dots or dot bullets; amounts as `2 400 Ft` with a non-breaking space.
- Haptics only for what the user did: `tap()` on an answer, `settled()` on the last answer. Nothing for a reveal, a live purchase, a Moosa message, a tab or a day switch.
- `react-native-worklets` stays pinned at `0.13.0` (Expo Go, #87). Reanimated `4.7.1` is the motion tool; no second animation library.
- Don't touch `apps/api/src/lib/goal-draft.ts` or the Goals tab's `components/goals/MoosaCard.tsx` (#133 runs in parallel in `../moosa`).
- No code comments in new or changed code. Commits are one line, no co-author trailer. The branch's last commit is titled exactly `we are so back`.
- Only one worktree can live-test on port 3001 at a time.

## Proposed design

### 1. Haptics (#103)

- Install with `pnpm --filter @moosa/mobile exec expo install expo-haptics`. Expo SDK 58 pins `~58.0.8` (`node_modules/expo/bundledNativeModules.json:51`); npm `latest` is `58.0.8`. It ships in Expo Go, so no native build.
- `lib/haptics.ts`: `tap()` calls `Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)`, `settled()` calls `Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)`. Both stay `(): void`, fire and forget, and swallow a rejected promise (`.catch(() => {})`). The old header comments ("empty until #103") are removed, not rewritten.
- Callers are already wired and stay as they are: `DayCard.tsx:212` (`tap()` on every answer but the last), `CheckIn.tsx:45,53` (`tap()`), `ScoreHero.tsx:198` (`settled()` when the provisional day turns final while in front).
- Announce the new dependency: a comment on #103 naming the package and version, and the same line in the PR. Then compare `pnpm-lock.yaml` with `origin/main` and the open remote branches (`git diff origin/main -- pnpm-lock.yaml`, `git log origin/<branch> -- pnpm-lock.yaml` for each open branch) and say whether anyone else added it.

### 2. Motion tokens

Add to `timing` in `lib/motion.ts` and to the Motion table in `docs/DESIGN.md`:
- `enter`: 250 ms, ease-out. Something arriving mid-page: its height opens, it fades in and rises `ENTER_RISE`.
- `leave`: 150 ms, ease-out. Something leaving mid-page: it fades while its height and the gap under it close.
- `ENTER_RISE = 8` (points).

All with `reduceMotion: ReduceMotion.Never`, like the rest of the table.

### 3. `Unfold` (`components/ui/Unfold.tsx`, exported from `components/ui/index.ts`)

```
<Unfold open={boolean} gap={number} onClosed={() => void}>{children}</Unfold>
```

- **On mount with `open`:** opens. Height goes from 0 to the measured child height over `enter`, opacity 0 to 1, the child rises from `ENTER_RISE` to 0, and the bottom margin goes from `-gap` to 0, so the gap below it opens with it and the content below slides down.
- **`open` turns false:** closes. Opacity goes to 0 and height goes to 0 over `leave`, and the bottom margin goes to `-gap`. Then it calls `onClosed` once. The owner unmounts it then.
- The child is measured by an inner view's `onLayout`, and the outer view clips (`overflow: hidden`) only while it moves. Once fully open, the height is no longer fixed, so a child that later changes size (a card whose text changes, a font size change) is never clipped.
- **Reduce Motion:** no height change, no rise, no margin. It fades in where it stands over `fade` and fades out over `fade`, then `onClosed`, and the page jumps once (the same as DayCard's end with Reduce Motion).
- If `open` flips back to true while closing, it reopens from where it is (shared values, `withTiming` picks up mid-way).
- `DayCard` keeps its own closing code. Moving it onto `Unfold` is not part of this work.

### 4. MoosaCard (`components/today/MoosaCard.tsx`): makeover and motion

Layout (highlight card, as today):

```
┌───────────────────────────────────────────┐
│ [M] Moosa, just now                    ✕  │  Logo mark (ink) 20pt, label, xmark Icon, 44pt hit area
│ Third delivery this week. You said you    │  body (RevealText)
│ wanted to cook more.                      │
│ “cook at home 4 nights”                   │  goalWords, caption
│ You ordered at 21:40 on Mon and Wed.      │  evidence, caption
│ ┌───────────────────────────────────────┐ │
│ │ Bistro Fresh                 2 400 Ft │ │  option: white inset, name + formatMoney(price)
│ │ 4 min walk                          › │ │  walkMinutes, chevron
│ └───────────────────────────────────────┘ │
└───────────────────────────────────────────┘
```

- **Header row:** `Logo variant="mark"` (ink, 20) + `Moosa, {relativeTime(createdAt)}` (label) + dismiss button (`Icon name="xmark"`, `accessibilityLabel="Dismiss"`, 44 pt target). It replaces the absolutely positioned `✕` text that sits over the card.
- **Option row** (only when `message.option` exists): a white inset inside the card with the place `name`, `formatMoney(price)` from `lib/display.ts`, `{walkMinutes} min walk`, and a chevron. `option.line` becomes its accessibility label. It is part of the card's single press (opens `/moosa`), not a second target.
- **Press:** the card surface is a `PressScale` (0.97, dims with Reduce Motion). Its target stays as it is: `/knows` for `noticed`, otherwise `/moosa`. The accessibility labels stay.
- Copy: the label already reads `Moosa, {time}` on `main` (no middle dot). The #108 checkbox is ticked with a note that it was already done.

Motion and state:
- The component keeps `shown` (the message on screen) apart from `latest` (from `useMoosaInbox`).
- **Live vs. history (builder check, my call):** a message is live when its seq is above the newest seq the room had once its history loaded. `useMoosaInbox` in `lib/moosa.ts` already tracks seq and room `status`; it now returns `{ message, live } | null`, with `live` computed against a baseline taken when `status` first becomes `"ready"` (the same way its refresh baseline is taken). So an empty inbox at demo start still gets the word reveal on the first nudge. Existing callers of `useMoosaInbox` are updated to the new return shape.
- **A message from history:** `shown = latest`, wrapped in `Unfold open` (it grows in). Its body shows plainly (no word reveal).
- **A live message with no card showing:** grows in the same way, with `RevealText reveal`.
- **A newer message arrives while a card shows** (`latest.id !== shown.id`, and `latest` is not the dismissed id): the showing card's `Unfold` closes. On `onClosed`, `shown = latest` and a new `Unfold` (keyed on the message id) opens. Its body uses `RevealText reveal` so the words rise in like Moosa's chat. If several arrive while it is closing, the newest one wins.
- **Dismiss:** `Unfold` closes, then `onClosed` renders nothing. A dismissed id never comes back while mounted (same as today).
- No haptic for any of it. With Reduce Motion on, `RevealText` already shows plain text and `Unfold` only fades.
- `Unfold gap = space.rowGap` (the Today page's gap, `Screen.tsx` body).

### 5. Timeline (`components/today/Timeline.tsx`): live rows and answer tags

- **Live rows:** `Timeline` gets a `settled` prop from `index.tsx` (`query.isFetchedAfterMount`): until the first server answer after mount, every row is plain and its id is recorded as known, so rows that came with the device cache and rows the first server answer adds on a cold start both appear without motion (builder check, my call). After that, a row whose id is not in the known set renders inside `<Unfold open gap={space.sm}>` (Section's gap between rows), so it grows in at its place (newest first, so on top) and the rows under it slide down. Then its id is added to the set, so a later refetch never replays it. Rows present at first render are plain.
- In `app/(app)/(tabs)/index.tsx`, `Timeline` gets `key={review.date}`: a day switch is a fresh first render and animates nothing.
- **Tags:** the trailing tag of a row is chosen in this order:
  1. `item.fixedCost`: soft, "fixed cost" / "not spending" (unchanged).
  2. `item.contextKind` (a kind, not null and not absent): soft, `answerTag(kind)`.
  3. goal: solid, the goal's subject / "swap" (unchanged).
  4. none.
  
  The subtitle's chip cap (`tagged ? 1 : 2`) counts the answer tag as a tag too.
- `answerTag(kind: PurchaseContextKind): string` lives in `lib/today-copy.ts` next to `COUNTED_AS`: `planned`, `needed`, `rough day`, `treat`, `wanted it`. `Tag` puts it in sentence case.
- `autoContext` (Moosa's guess) shows no tag.

### 6. Loaded content fades in (`app/(app)/(tabs)/index.tsx`)

- A ref `waited` is set when a render shows the placeholders (`query.isPending` and no `review`).
- Two places fade, each in its own `Animated.View` with `entering` = a fade over `timing.fade` when `waited` is true, otherwise no entering: the "What shaped the score" section, and the review block (insight, goals, pauses link, purchases, money in). The review block's wrapper keeps `gap: space.rowGap`, so the spacing does not change. Neither is keyed by date, so a day switch does not fade again.
- The DayCard slot is **not** wrapped (builder check, my call): a wrapper would trap DayCard's own `-rowGap` close inside it and leave an empty 6 pt gap after the card goes. DayCard already brings its content in with its own `entering`.
- A fast load from the device cache (`today-cache`) shows no placeholder, so nothing fades. The hero (`ScoreHero`) is untouched: it has its own count-up.

### 7. `docs/DESIGN.md`

- Motion table: add `enter` and `leave`.
- Motion bullets: `lib/haptics.ts` is no longer "empty until #103". Add a bullet for Moosa's card (enter, leave, swap, words rise for a live message), live purchase rows, the loaded-content fade, and `Unfold` as the part these stand on. Add `Unfold` to the component table.
- `PressScale` row: "For the chips and rows of Today's day card and Moosa's card on Today."
- Purchases: the answer tag and its order.

### Failure behaviour

- `expo-haptics` unavailable (Android emulator, simulator, haptics off in iOS settings): the promise rejects or nothing happens, and it is swallowed. Nothing visual depends on it.
- Inbox fails to load: `useMoosaInbox` returns null, so no card (as today).
- A refetch fails: the last review stays (as today), and no row animates.

## Design validation

Inspected:
- `packages/shared/src/review.ts:40-58`: `timelineItemSchema` has `contextKind` (nullable, optional) and `autoContext`. `apps/api/src/lib/review/load.ts:500-521` sets `contextKind` only for answered purchases (`null` when note-only) and `autoContext` only when there is no user answer. So no API change is needed.
- `PURCHASE_CONTEXT_KINDS` (`packages/shared/src/purchase-context.ts:15`): five kinds. `COUNTED_AS` in `lib/today-copy.ts:99` is the existing sibling map.
- `components/today/Timeline.tsx`: one trailing slot. Fixed cost is soft, goal is solid. `components/ui/Section.tsx:32`: gap `space.sm`.
- `components/today/MoosaCard.tsx` (whole file): label already `Moosa, {relativeTime}`. Dismiss is a `✕` text placed absolutely. Dismissed id is held in local state.
- `lib/moosa.ts:67-110`: `useMoosaInbox` returns the latest parsed message, and a newer seq invalidates the review and transactions queries. That is how a demo nudge and a live purchase reach Today.
- `lib/demo.ts:20`: injecting a purchase invalidates `reviewKey`, so the timeline refetches with the new row.
- `components/today/DayCard.tsx:172-200`: the height, opacity and negative-margin closing that `Unfold` generalizes, already running on this screen in Expo Go.
- `components/ui/RevealText.tsx`: `reveal` and Reduce Motion handling exist. `components/ui/PressScale.tsx`: takes Pressable props, `style` is the surface.
- `lib/motion.ts`: no 250 ms enter or 150 ms leave token exists (`swapOut` is 150 ms but means "to the left by 16"), so new names are added rather than reused.
- `node_modules/expo/bundledNativeModules.json:51`: `"expo-haptics": "~58.0.8"`. `npm view expo-haptics dist-tags`: `latest 58.0.8`.
- `docs/DESIGN.md` lines 161-188 (Motion), 203 (no dots), 102-104 (Card, ListRow, PressScale).

Not run yet (the design gate: nothing installed or built). Predictions, not observations: that `Unfold`'s measured-height approach works for a `ListRow` inside a `Section`, and that a nested dismiss `Pressable` inside `PressScale` takes its own press. Both are standard React Native behaviour and DayCard does the former.

Still unverified, and the user's: frame rate on a real iPhone while the review refetches, and the haptics felt in the same frame as the visual.

## Interaction and verification handoff

| Surface / source symbol | Current expectation | Intended behavior / contract | Consumer updates | Check and expected result | Evidence / still unverified |
| --- | --- | --- | --- | --- | --- |
| `tap()`, `settled()` in `lib/haptics.ts` | no-ops | Light impact / success notification, `(): void`, errors swallowed | none (`DayCard.tsx:212`, `CheckIn.tsx:45,53`, `ScoreHero.tsx:198` already call them) | `pnpm typecheck`; on iPhone, an answer taps and the settle buzzes | felt on device: user |
| `apps/mobile/package.json`, `pnpm-lock.yaml` | no expo-haptics | `expo-haptics ~58.0.8` | announce on #103 and in the PR | `git diff origin/main -- pnpm-lock.yaml` shows only the haptics entries | other branches' lockfiles: compare after install |
| `timing.enter`, `timing.leave`, `ENTER_RISE` in `lib/motion.ts` | absent | 250 / 150 ms ease-out, Never-reduce; 8 pt | `Unfold`, DESIGN.md table | typecheck | |
| `Unfold` (new, `components/ui`) | n/a | open on mount, close on `open=false` then `onClosed` once; no fixed height once open; fades only with Reduce Motion | MoosaCard, Timeline | MoosaCard dismiss closes the gap; a live row grows in; Reduce Motion: fades only | device feel: user |
| `MoosaCard` (Today) | text-only highlight card, absolute ✕, pops | header row with Spark M + xmark; option inset row; PressScale; Unfold enter/leave/swap; RevealText for live messages | `(tabs)/index.tsx` unchanged call site | open app: card grows in with plain text; demo nudge: old leaves, new enters with words rising; dismiss: gap closes; `noticed` opens `/knows` | goal card in `components/goals/` untouched |
| `Timeline` | all rows plain; tag = fixed cost or goal | fresh ids wrapped in Unfold; tag order fixed > answer > goal; `answerTag` words | `(tabs)/index.tsx` passes `key={review.date}` | inject a purchase from the demo menu: one row grows in, score rolls, then Moosa's card swaps (old leaves, new enters with words rising), nothing else moves; switch day: nothing animates; answer on the day card then look at Purchases: tag shows | |
| `answerTag` in `lib/today-copy.ts` | absent | `planned`/`needed`/`rough day`/`treat`/`wanted it` | Timeline | `test/today-copy.test.ts`: one assertion per kind (`pnpm --filter @moosa/mobile test`) | |
| Today review block in `(tabs)/index.tsx` | snaps from placeholders | fades in over `fade` only after placeholders showed; page gap kept | none | cold start with no cache: content fades; warm cache: no fade; day switch: no fade | |
| `docs/DESIGN.md` | haptics "empty until #103", PressScale day-card only | tokens, Unfold, MoosaCard motion, answer tag, PressScale scope | none | read through | |
| Checks before push | | | | `pnpm typecheck`, `pnpm lint`, `pnpm --filter @moosa/mobile test` pass; app opened in Expo Go on port 3001 (only this worktree live) and the demo inject exercised; screenshots or a recording for the PR | |
| Git | | one-line commits, no co-author; last commit titled exactly `we are so back`; push to `feat/103-108-today-motion`; PR closes #103 and #108; close both issues with a comment naming branch and PR | | | |
