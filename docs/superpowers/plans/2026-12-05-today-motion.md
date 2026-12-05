# Today Motion and Haptics Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use custom-implementation (it wraps superpowers:subagent-driven-development) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Today's two user-caused moments are felt (expo-haptics), and the places where something appears or leaves on Today get a bridge: loaded content fades, Moosa's card is made over and enters, leaves and swaps, a live purchase grows into the timeline, and a saved answer shows as a tag on its purchase row.

**Architecture:** One new `Unfold` component (height + opacity + rise on Reanimated shared values, the technique `DayCard` already uses to close its gap) carries every mid-page enter and leave. The decisions that can be unit-tested live as pure functions in `lib/` (`unfoldFrame` in `motion-math.ts`, `answerTag`/`rowTag` in `today-copy.ts`, `trackRows` in `timeline-grow.ts`, `moosaCardStep` in `moosa-card.ts`); components only wire them. Mobile only, no API change.

**Tech Stack:** Expo SDK 58, React Native, Reanimated 4.7.1 (worklets pinned 0.13.0), expo-haptics ~58.0.8, TanStack Query, dotwire `useRoom`, `node:test` via `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-05-today-motion-design.md`

## Global Constraints

- All paths below are under `apps/mobile/` unless they start with `docs/`, `packages/` or the repo root.
- Every duration and curve comes from `lib/motion.ts`; no literal ms or easing in components. All `timing` entries keep `...always` (`ReduceMotion.Never`).
- Reduce Motion is read only through `useReduceMotion()` from `lib/motion.ts`. With it on: nothing travels, scales or changes height; fades only; a press dims.
- No haptic for anything that arrives by itself (reveal, live purchase, Moosa message, tab or day switch). Only the existing `tap()`/`settled()` call sites.
- Copy: no `·` or `●` anywhere; amounts via `formatMoney` (`lib/display.ts`), which uses a non-breaking space.
- `react-native-worklets` stays `0.13.0`; no new dependency besides `expo-haptics`; no second animation library.
- Do not touch `apps/api/src/lib/goal-draft.ts` or `components/goals/MoosaCard.tsx` (#133 in parallel).
- No code comments in new or changed code (remove comments you rewrite; do not add any).
- Commits: one line, imperative, no body, no `Co-Authored-By` or any trailer. Stage only the task's files (`git add <paths>`). Never `git add -A`.
- Do not push, open a PR, comment on or close issues except where a task says so; Task 7's push/PR/close steps run only after the user says "push it".
- Only one worktree may run the API/dev server on port 3001; ask the user before starting anything on 3001.
- The branch's last commit is titled exactly `we are so back`.

## Review Focus

- A purchase answered on the day card, then the review refetches: the tag appears on its row and the row does not grow in again (its id is already known). Pinned by `trackRows` "known ids never grow" test in Task 4 and `rowTag` tests in Task 2.
- A dismissed Moosa message re-delivered by a refetch or room history: it stays gone. Pinned by `moosaCardStep` "dismissed id never returns" test in Task 6.
- Two Moosa messages arrive while the card is still leaving: the newest one is what enters, once. Pinned by `moosaCardStep` "latest while leaving" and "closed takes the newest" tests in Task 6.
- Day switch (Yesterday ↔ Today) or a cold start from the device cache: no row grows in. Pinned by `trackRows` first-render and unsettled tests in Task 4.
- Reduce Motion on mid-animation: `Unfold` never clips content and never shifts the page by a negative margin. Pinned by `unfoldFrame` reduced tests in Task 3.

---

### Task 1: Haptics (#103)

**Goal and rationale:** `tap()` and `settled()` already sit at the right call sites but do nothing. Filling them makes an answer and the settled day felt on an iPhone.

**Files:**
- Modify: `apps/mobile/package.json`, `pnpm-lock.yaml` (via `expo install`)
- Modify: `lib/haptics.ts` (whole file)
- Modify: `docs/DESIGN.md:177` (the "empty until `expo-haptics` is added (#103)" phrase)

**Context and interactions:**
- Callers, unchanged: `components/today/DayCard.tsx:212` `if (!last) tap();`, `components/today/CheckIn.tsx:45,53` `tap();`, `components/today/ScoreHero.tsx:198` `settled();`. They call synchronously and ignore the return.
- `node_modules/expo/bundledNativeModules.json:51` pins `"expo-haptics": "~58.0.8"`. It ships in Expo Go: no native build.

**Interfaces:**
- Produces: `export function tap(): void`, `export function settled(): void` in `lib/haptics.ts` (signatures unchanged).

**Invariants and failure behavior:** Fire and forget. A rejected promise (simulator, Android without support, haptics off) is swallowed with `.catch(() => {})`. Never throws, never awaited.

**Acceptance and verification:** typecheck/lint pass; the lockfile diff vs `origin/main` contains only expo-haptics entries. The felt check on iPhone is the user's.

- [ ] **Step 1: Install** — from repo root: `pnpm --filter @moosa/mobile exec expo install expo-haptics`. Expected: `apps/mobile/package.json` gains `"expo-haptics": "~58.0.8"`. If it resolves to anything else, stop and report.
- [ ] **Step 2: Implement** — `lib/haptics.ts`: `import * as Haptics from "expo-haptics";` `tap()` → `Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {})`; `settled()` → `Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})`. Delete the old header and inline comments.
- [ ] **Step 3: DESIGN.md** — line 177: `lib/haptics.ts` holds `tap()` (a light impact) and `settled()` (a success notification), from `expo-haptics` (#103). Drop "empty until…".
- [ ] **Step 4: Verify** — repo root: `pnpm typecheck` and `pnpm lint` pass. `git diff origin/main -- pnpm-lock.yaml` shows only expo-haptics additions (record the output summary in the task report).
- [ ] **Step 5: Compare open branches** — `git fetch --all --prune`; for each `origin/feat/*` branch not merged into `origin/main`: `git diff origin/main origin/<branch> -- pnpm-lock.yaml | rg -c haptics`. Report any branch that also adds it (expected: none).
- [ ] **Step 6: Announce** — `gh issue comment 103 --body "New mobile dependency on feat/103-108-today-motion: expo-haptics ~58.0.8 (Expo SDK 58 pin, ships in Expo Go, no native build). On a pnpm-lock.yaml conflict take theirs and rerun pnpm install."`
- [ ] **Step 7: Commit** — `git add apps/mobile/package.json pnpm-lock.yaml apps/mobile/lib/haptics.ts docs/DESIGN.md && git commit -m "add expo-haptics and fill tap and settled"`

---

### Task 2: Answer tags on Purchases

**Goal and rationale:** A saved answer leaves a trace on its purchase row ("Planned", "Rough day"). The row has one trailing tag slot, so the order is decided once in a pure function.

**Files:**
- Modify: `lib/today-copy.ts` (add next to `COUNTED_AS`, line ~99)
- Modify: `components/today/Timeline.tsx` (trailing tag and subtitle cap, lines ~49-85)
- Test: `test/today-copy.test.ts`

**Context and interactions:**
- `TimelineItem` (`packages/shared/src/review.ts:40-60`): `fixedCost: boolean`, `category`, `contextKind?: PurchaseContextKind | null` (absent: no answer; null: note only), `autoContext?` (Moosa's guess).
- Today `Timeline` picks: fixed cost → `Tag variant="soft"` "fixed cost" / "not spending" (`category === "transfer"`); else goal → `Tag` (solid) with `goalTags` label; subtitle chip cap `tagged ? 1 : 2`.
- `Tag` sentence-cases its label (`docs/DESIGN.md` Tag row).

**Interfaces:**
- Produces: `export function answerTag(kind: PurchaseContextKind): string` and `export function rowTag(item: Pick<TimelineItem, "fixedCost" | "category" | "contextKind">, goal: string | undefined): { label: string; variant: "soft" | "solid" } | null` in `lib/today-copy.ts`.
- Consumed by: `Timeline.tsx` (this task).

**Invariants and failure behavior:** Order: fixed cost > answer kind > goal > null. `contextKind` null or undefined is no answer tag. `autoContext` is ignored entirely.

**Acceptance and verification:** Unit tests below; on device, answering a purchase then opening Purchases shows its tag.

- [ ] **Step 1: Write the failing tests** in `test/today-copy.test.ts`:

```ts
test("answerTag gives a short word for every kind", () => {
	assert.deepEqual(
		PURCHASE_CONTEXT_KINDS.map(answerTag),
		["planned", "needed", "rough day", "treat", "wanted it"],
	);
});

test("rowTag puts fixed cost first, then the answer, then the goal", () => {
	assert.deepEqual(rowTag({ fixedCost: true, category: "transfer", contextKind: "planned" }, "delivery"), { label: "not spending", variant: "soft" });
	assert.deepEqual(rowTag({ fixedCost: true, category: "bills", contextKind: "planned" }, undefined), { label: "fixed cost", variant: "soft" });
	assert.deepEqual(rowTag({ fixedCost: false, category: "food", contextKind: "impulse" }, "delivery"), { label: "wanted it", variant: "soft" });
	assert.deepEqual(rowTag({ fixedCost: false, category: "food", contextKind: null }, "delivery"), { label: "delivery", variant: "solid" });
	assert.equal(rowTag({ fixedCost: false, category: "food", contextKind: undefined }, undefined), null);
});
```

  `PURCHASE_CONTEXT_KINDS` order is `planned, needed, rough_day, treat, impulse` (`packages/shared/src/purchase-context.ts:15`). Use a valid `category` value from the shared category enum if `"bills"`/`"food"` don't typecheck (check `transactionSchema`).
- [ ] **Step 2: Run** — `pnpm --filter @moosa/mobile test`. Expected: FAIL, `answerTag`/`rowTag` not exported.
- [ ] **Step 3: Implement** `answerTag` (a `Record<PurchaseContextKind, string>`) and `rowTag` in `lib/today-copy.ts`.
- [ ] **Step 4: Wire Timeline** — in the row map: `const tag = rowTag(item, tags.get(item.id));` subtitle `subtitle(item, tag ? 1 : 2)`; `trailing={tag ? <Tag label={tag.label} variant={tag.variant} /> : undefined}`. Remove the old inline fixed-cost/goal branch and its comment.
- [ ] **Step 5: Verify** — `pnpm --filter @moosa/mobile test` PASS; repo root `pnpm typecheck` and `pnpm lint` pass.
- [ ] **Step 6: Commit** — `git add apps/mobile/lib/today-copy.ts apps/mobile/components/today/Timeline.tsx apps/mobile/test/today-copy.test.ts && git commit -m "show saved answers as tags on purchases"`

---

### Task 3: Motion tokens and `Unfold`

**Goal and rationale:** One component that opens and closes a mid-page item with the page following it, so MoosaCard (Task 6) and live rows (Task 4) share one tested behaviour.

**Files:**
- Modify: `lib/motion.ts` (add to `timing`, add `ENTER_RISE`, add `fadeIn`)
- Modify: `lib/motion-math.ts` (add `unfoldFrame`)
- Create: `components/ui/Unfold.tsx`; Modify: `components/ui/index.ts` (export)
- Test: `test/motion-math.test.ts`
- Read: `components/today/DayCard.tsx:172-200` (the closing pattern: `open` shared value, `full` measured height, `height: full * at`, `marginBottom: -ROW_GAP * (1 - at)`, `overflow: hidden` while moving, `setTimeout` for the end instead of a worklet callback).

**Interfaces:**
- Produces in `lib/motion.ts`: `timing.enter` `{ duration: 250, easing: EASE_OUT, ...always }`, `timing.leave` `{ duration: 150, easing: EASE_OUT, ...always }`, `export const ENTER_RISE = 8;`, `export const fadeIn` = a Reanimated `Keyframe` 0→1 opacity over `timing.fade` with `.reduceMotion(ReduceMotion.Never)` (same shape as `FADE_IN` in `DayCard.tsx:88`; DayCard keeps its own).
- Produces in `lib/motion-math.ts`: `export function unfoldFrame(at: number, full: number, gap: number, rise: number, reduced: boolean): { opacity: number; height: number; marginBottom: number; translateY: number }` (a worklet: first statement `"worklet";`).
- Produces in `components/ui/Unfold.tsx`: `export function Unfold(props: { open: boolean; gap: number; onClosed?: () => void; children: ReactNode }): JSX.Element`.
- Consumed by: Task 4 (`Unfold`, gap `space.sm`), Task 5 (`fadeIn`), Task 6 (`Unfold`, gap `space.rowGap`).

**Invariants and failure behavior:**
- `unfoldFrame`, not reduced: `opacity = at`, `height = full * at`, `marginBottom = -gap * (1 - at)`, `translateY = rise * (1 - at)`. Reduced: `opacity = at`, `height = full`, `marginBottom = 0`, `translateY = 0`. `at` is clamped to 0..1.
- `Unfold` on mount with `open`: starts at `at = 0`, waits for the first inner `onLayout` (sets `full`), then `at → 1` over `timing.enter` (Reduce Motion: `timing.fade`), with `rise = ENTER_RISE`.
- `open` → false: `at → 0` over `timing.leave` (Reduce Motion: `timing.fade`) with `rise = 0`; after that duration `onClosed` is called exactly once (setTimeout, cleared on unmount or if `open` flips back).
- `open` back to true mid-close: `at → 1` from where it is; `onClosed` is not called.
- While not moving (fully open and settled), the outer view applies no `height`, no `overflow`, no margin, no transform: a child that later changes size is never clipped. Track "moving" in React state, set true at each start and false when the open finishes (setTimeout of the duration).
- The inner view's `onLayout` always updates `full`, so a close starts from the current height.

**Acceptance and verification:** unit tests below; Tasks 4 and 6 exercise it visually.

- [ ] **Step 1: Write the failing tests** in `test/motion-math.test.ts`:

```ts
test("unfoldFrame opens height, gap and rise together", () => {
	assert.deepEqual(unfoldFrame(0, 100, 6, 8, false), { opacity: 0, height: 0, marginBottom: -6, translateY: 8 });
	assert.deepEqual(unfoldFrame(0.5, 100, 6, 8, false), { opacity: 0.5, height: 50, marginBottom: -3, translateY: 4 });
	assert.deepEqual(unfoldFrame(1, 100, 6, 8, false), { opacity: 1, height: 100, marginBottom: 0, translateY: 0 });
});

test("unfoldFrame with Reduce Motion only fades", () => {
	assert.deepEqual(unfoldFrame(0.5, 100, 6, 8, true), { opacity: 0.5, height: 100, marginBottom: 0, translateY: 0 });
});

test("unfoldFrame clamps at", () => {
	assert.deepEqual(unfoldFrame(1.2, 100, 6, 0, false), { opacity: 1, height: 100, marginBottom: 0, translateY: 0 });
});
```

  Watch `-0` vs `0` in `deepEqual` (strict): `-6 * (1 - 1)` is `-0`; normalise (e.g. `+ 0`) so the tests hold.
- [ ] **Step 2: Run** — `pnpm --filter @moosa/mobile test`. Expected: FAIL, `unfoldFrame` not exported.
- [ ] **Step 3: Implement** `unfoldFrame`, the tokens, `fadeIn`, and `Unfold` (useAnimatedStyle calls `unfoldFrame`; applies its values only while moving).
- [ ] **Step 4: Verify** — tests PASS; `pnpm typecheck`, `pnpm lint` pass.
- [ ] **Step 5: Commit** — `git add apps/mobile/lib/motion.ts apps/mobile/lib/motion-math.ts apps/mobile/components/ui/Unfold.tsx apps/mobile/components/ui/index.ts apps/mobile/test/motion-math.test.ts && git commit -m "add Unfold and enter and leave timings"`

---

### Task 4: A live purchase grows into the timeline

**Goal and rationale:** Injecting a purchase (or one arriving while Today is open) grows one row in at the top of Purchases and the rows under it slide down. Rows that were there when the screen opened, came from the device cache, or came with the first server answer, never animate.

**Files:**
- Create: `lib/timeline-grow.ts`; Test: `test/timeline-grow.test.ts`
- Modify: `components/today/Timeline.tsx` (new `settled` prop, wrap grown rows)
- Modify: `app/(app)/(tabs)/index.tsx` (compute `settled`, pass it, `key={review.date}` on `Timeline`, around line 160)

**Context and interactions:**
- `useReviewToday()` (`lib/review.ts`) is a TanStack query with `initialData` from the device cache (`lib/review.ts:31`). A new purchase reaches it via `invalidateQueries({ queryKey: reviewKey })` from `lib/demo.ts:20` (inject) and `lib/moosa.ts:91,106` (Moosa messages / refresh).
- `Timeline` renders newest first (`[...timeline].reverse()`), inside `Section` whose row gap is `space.sm` (`components/ui/Section.tsx:32`).

**Interfaces:**
- Consumes: `Unfold` (Task 3), `rowTag` (Task 2, already in Timeline).
- Produces: `export type RowTrack = { known: ReadonlySet<string>; grown: ReadonlySet<string> }` and `export function trackRows(prev: RowTrack | null, ids: readonly string[], settled: boolean): RowTrack` in `lib/timeline-grow.ts`. `Timeline` props gain `settled: boolean`.

**Invariants and failure behavior:**
- `prev === null` (first render): `known = ids`, `grown = ∅`, whatever `settled` is.
- `settled === false`: all ids join `known`; `grown` unchanged.
- `settled === true`: ids not in `known` join both `known` and `grown`.
- `grown` only grows: a grown row stays wrapped in its `Unfold` (keyed by id, `open` always true) for the life of the Timeline, so the wrapper never unmounts mid-animation. Calling with the same inputs twice gives the same result (StrictMode double render).
- `settled` in `index.tsx`: hold `firstAnswer = useRef<number | null>(null)`; when `query.isFetchedAfterMount && firstAnswer.current === null`, set it to `query.dataUpdatedAt`; `settled = firstAnswer.current !== null && query.dataUpdatedAt > firstAnswer.current`. So the first server answer after mount is still "unsettled".
- `key={review.date}`: a day switch remounts Timeline, a fresh first render.

**Acceptance and verification:** tests below; on device: inject a purchase from the demo menu → one row grows in at the top, the score rolls; switch day → nothing grows; cold start → nothing grows.

- [ ] **Step 1: Write the failing tests** in `test/timeline-grow.test.ts`:

```ts
test("first render knows every row and grows none", () => {
	const t = trackRows(null, ["a", "b"], true);
	assert.deepEqual([...t.known].sort(), ["a", "b"]);
	assert.equal(t.grown.size, 0);
});

test("rows that arrive before the screen settles do not grow", () => {
	const t = trackRows(trackRows(null, ["a"], false), ["a", "b"], false);
	assert.deepEqual([...t.known].sort(), ["a", "b"]);
	assert.equal(t.grown.size, 0);
});

test("a new row after settling grows, and stays grown", () => {
	const once = trackRows(trackRows(null, ["a"], false), ["a", "b"], true);
	assert.deepEqual([...once.grown], ["b"]);
	const again = trackRows(once, ["a", "b"], true);
	assert.deepEqual([...again.grown], ["b"]);
});

test("known ids never grow", () => {
	const t = trackRows(trackRows(null, ["a", "b"], false), ["a", "b"], true);
	assert.equal(t.grown.size, 0);
});
```
- [ ] **Step 2: Run** — `pnpm --filter @moosa/mobile test`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `trackRows`; in `Timeline` hold the track in a `useRef<RowTrack | null>(null)`, update it during render with the current ids and `settled`, and wrap rows whose id is in `grown` in `<Unfold key={id} open gap={space.sm}>`. Wire `settled` and `key` in `index.tsx`.
- [ ] **Step 4: Verify** — tests PASS; `pnpm typecheck`, `pnpm lint` pass.
- [ ] **Step 5: Commit** — `git add apps/mobile/lib/timeline-grow.ts apps/mobile/test/timeline-grow.test.ts apps/mobile/components/today/Timeline.tsx "apps/mobile/app/(app)/(tabs)/index.tsx" && git commit -m "grow a live purchase into the timeline"`

---

### Task 5: Loaded content fades in

**Goal and rationale:** When Today showed grey placeholders, the content that replaces them fades in over `fade` instead of snapping.

**Files:**
- Modify: `app/(app)/(tabs)/index.tsx` (the "What shaped the score" section and the `review ? <>…</>` block)

**Context and interactions:** Placeholders render when `query.isPending` (DayCard slot `placeholderTall`, two `placeholderShort`). `Screen` lays children out with `gap: space.rowGap` (`components/ui/Screen.tsx:127`).

**Interfaces:** Consumes `fadeIn` (Task 3).

**Invariants and failure behavior:**
- `waited = useRef(false)`; set true in a render where `query.isPending && !review`.
- The "What shaped the score" `Section` and the review block's children each sit in an `Animated.View` with `entering={waited.current ? fadeIn : undefined}`. The review block's wrapper has `gap: space.rowGap` so spacing is unchanged. Neither wrapper is keyed by date (a day switch doesn't refade).
- The DayCard slot is not wrapped (it would trap DayCard's own `-rowGap` close). The hero is not touched.
- Warm cache (no placeholder ever shown): no fade.

**Acceptance and verification:** `pnpm typecheck`, `pnpm lint` pass; on device with cache cleared (sign out/in or fresh install): content fades in; with cache: no fade; switching day: no fade; spacing between the cards identical before and after (screenshot compare).

- [ ] **Step 1: Implement** as above.
- [ ] **Step 2: Verify** — `pnpm typecheck`, `pnpm lint` pass.
- [ ] **Step 3: Commit** — `git add "apps/mobile/app/(app)/(tabs)/index.tsx" && git commit -m "fade in Today's content after placeholders"`

---

### Task 6: Moosa's card: makeover, enter, leave and swap

**Goal and rationale:** Moosa's card on Today reads as Moosa speaking and moves only when something happens: it grows in, a newer message (any kind, `purchase` included, user's choice) makes the old one leave and the new one enter with its words rising, and a dismiss closes the gap.

**Files:**
- Modify: `lib/moosa.ts` (`useMoosaInbox`, lines 67-110)
- Create: `lib/moosa-card.ts`; Test: `test/moosa-card.test.ts`
- Modify: `components/today/MoosaCard.tsx` (whole file)
- Read: `components/ui/RevealText.tsx` (`RevealText({ text, reveal, tone })`, already plain under Reduce Motion), `components/ui/PressScale.tsx`, `components/ui/Logo.tsx` (`variant="mark"`, ink by default, `size`), `lib/display.ts:64` `formatMoney`.

**Context and interactions:**
- `useMoosaInbox(inbox)` today returns `MoosaMessage | null` (latest by seq from `useRoom(inbox, { history: 50 })`); its only caller is `components/today/MoosaCard.tsx:10`. It also invalidates review/transactions on a newer seq and keeps a refresh baseline set when `status === "ready"` (lines 96-109); keep both effects as they are.
- `MoosaMessage` (`packages/shared/src/moosa.ts:27`): `id`, `kind`, `body`, `goalWords | null`, `evidence | null`, `option?: { placeId, name, price: Money, walkMinutes, line } | null`, `createdAt`.
- Current card: highlight `Card`, `Moosa, {relativeTime}` label (already no middle dot), absolute `✕`, press → `/knows` for `noticed`, else `/moosa`, with the existing accessibility labels.

**Interfaces:**
- Produces in `lib/moosa.ts`: `useMoosaInbox(inbox: string): { message: MoosaMessage; live: boolean } | null`. `live` is true when the message's seq is above the newest Moosa seq the room had when `status` first became `"ready"` (0 if none); false before ready.
- Produces in `lib/moosa-card.ts`:
  - `export type Shown = { message: MoosaMessage; live: boolean };`
  - `export type CardState = { shown: Shown | null; open: boolean; dismissed: ReadonlySet<string> };`
  - `export type CardEvent = { type: "latest"; latest: Shown | null } | { type: "dismiss" } | { type: "closed"; latest: Shown | null };`
  - `export const NEW_CARD: CardState` (`shown: null, open: true, dismissed: ∅`)
  - `export function moosaCardStep(state: CardState, event: CardEvent): CardState`
- Consumes: `Unfold` (Task 3) with `gap={space.rowGap}`.

**Invariants and failure behavior (`moosaCardStep`):**
- `latest`: ignored while closing (`open === false`). With nothing shown: show `latest` if it is non-null and not dismissed. With a card shown: a non-null `latest` with a different id that is not dismissed, or a null `latest` (inbox cleared), sets `open = false`. Same id → state unchanged (same object).
- `dismiss`: adds `shown.message.id` to `dismissed`, `open = false`.
- `closed`: `open = true`; `shown` = `latest` if non-null and not dismissed, else null.
- A dismissed id never shows again while mounted.

**Implementation guidance (component):** `useReducer(moosaCardStep, NEW_CARD)`; an effect dispatches `latest` when the inbox's latest id (or null) changes; keep the latest in a ref so `onClosed={() => dispatch({ type: "closed", latest: ref.current })}` takes the newest. Render `shown` inside `<Unfold key={shown.message.id} open={state.open} gap={space.rowGap} onClosed=…>`. Layout per spec section 4:
- Header row: `Logo variant="mark" size={20}`, `Text variant="label"` `Moosa, {relativeTime(createdAt)}` (flex 1), dismiss `Pressable` with `Icon name="xmark"`, `accessibilityRole="button"`, `accessibilityLabel="Dismiss"`, hit area ≥ 44 pt (hitSlop).
- Body: `RevealText text={body} reveal={shown.live}`. Then `goalWords` as caption in curly quotes, `evidence` as caption.
- Option (when present): white inset (`colors.surface`, `radius.sm`, padding `space.md`) row: `name` and `formatMoney(price)` on one line, `{walkMinutes} min walk` caption and `Icon name="chevron.right"` on the next; `accessibilityLabel={option.line}`; not its own press target.
- The card surface is a `PressScale` (style = the `Card variant="highlight"`), press target and accessibility labels unchanged.
- No haptic.

**Acceptance and verification:** tests below; on device: open Today with an existing message → card grows in with plain text; send a demo nudge or inject a purchase → old card leaves, new one enters with words rising; dismiss → gap closes and it stays gone; `noticed` opens `/knows`; Reduce Motion → fades only; nothing overlaps the ✕ with a long label.

- [ ] **Step 1: Write the failing tests** in `test/moosa-card.test.ts` (build messages with a helper `msg(id)` returning a full `MoosaMessage`: `v: 1, kind: "nudge", body: "x", goalWords: null, evidence: null, createdAt: "2026-12-05T10:00:00.000Z"`, and `s(id, live = false)` → `{ message: msg(id), live }`):

```ts
test("the first message shows", () => {
	const st = moosaCardStep(NEW_CARD, { type: "latest", latest: s("m1") });
	assert.equal(st.shown?.message.id, "m1");
	assert.equal(st.open, true);
});

test("a newer message closes the shown card first", () => {
	const one = moosaCardStep(NEW_CARD, { type: "latest", latest: s("m1") });
	const two = moosaCardStep(one, { type: "latest", latest: s("m2", true) });
	assert.equal(two.shown?.message.id, "m1");
	assert.equal(two.open, false);
});

test("latest while leaving is ignored, closed takes the newest", () => {
	const leaving = moosaCardStep(moosaCardStep(NEW_CARD, { type: "latest", latest: s("m1") }), { type: "latest", latest: s("m2", true) });
	assert.equal(moosaCardStep(leaving, { type: "latest", latest: s("m3", true) }), leaving);
	const next = moosaCardStep(leaving, { type: "closed", latest: s("m3", true) });
	assert.equal(next.shown?.message.id, "m3");
	assert.equal(next.shown?.live, true);
	assert.equal(next.open, true);
});

test("dismissed id never returns", () => {
	const shown = moosaCardStep(NEW_CARD, { type: "latest", latest: s("m1") });
	const gone = moosaCardStep(moosaCardStep(shown, { type: "dismiss" }), { type: "closed", latest: s("m1") });
	assert.equal(gone.shown, null);
	assert.equal(moosaCardStep(gone, { type: "latest", latest: s("m1") }).shown, null);
});

test("same id changes nothing", () => {
	const shown = moosaCardStep(NEW_CARD, { type: "latest", latest: s("m1") });
	assert.equal(moosaCardStep(shown, { type: "latest", latest: s("m1") }), shown);
});

test("a cleared inbox closes the card", () => {
	const shown = moosaCardStep(NEW_CARD, { type: "latest", latest: s("m1") });
	const closing = moosaCardStep(shown, { type: "latest", latest: null });
	assert.equal(closing.open, false);
	assert.equal(moosaCardStep(closing, { type: "closed", latest: null }).shown, null);
});
```
- [ ] **Step 2: Run** — `pnpm --filter @moosa/mobile test`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `moosaCardStep` and `NEW_CARD`.
- [ ] **Step 4: Run** — tests PASS.
- [ ] **Step 5: Implement** the `useMoosaInbox` return change (baseline like the existing refresh baseline) and the new `MoosaCard`.
- [ ] **Step 6: Verify** — `pnpm --filter @moosa/mobile test`, `pnpm typecheck`, `pnpm lint` pass; `rg -n "·|●" apps/mobile/components/today/MoosaCard.tsx` finds nothing.
- [ ] **Step 7: Commit** — `git add apps/mobile/lib/moosa.ts apps/mobile/lib/moosa-card.ts apps/mobile/test/moosa-card.test.ts apps/mobile/components/today/MoosaCard.tsx && git commit -m "make over Moosa's card and move it in and out"`

---

### Task 7: DESIGN.md, live check, and finishing

**Goal and rationale:** The design system records what was built, the whole branch is exercised in the running app, and the branch ends as the team expects.

**Files:**
- Modify: `docs/DESIGN.md` (Motion table ~line 165-175, Motion bullets ~177-182, component table: `PressScale` row line 104, add an `Unfold` row; Purchases tag order where Today's Purchases is described, or as a Motion/Today bullet if there is no such place)

**Content (exact facts):**
- Motion table rows: `enter` | 250 ms, ease-out | Something arriving mid-page: its height opens, it fades in and rises 8 pt (`ENTER_RISE`). `leave` | 150 ms, ease-out | Something leaving mid-page: it fades while its height and the gap under it close.
- `Unfold` row: opens on mount and closes on `open={false}` with the page following (height, gap, 8 pt rise in); fades only with Reduce Motion; no fixed height once open. Used by Moosa's card and live purchase rows.
- `PressScale`: "For the chips and rows of Today's day card and Moosa's card on Today."
- Motion bullet: Moosa's card on Today grows in; a newer message (any kind, a purchase's too) makes the old card leave and the new one enter with its words rising (`RevealText`), only for a message that arrived after the inbox history loaded; a dismiss closes the gap. A purchase that arrives while Today is open grows into Purchases; rows already there, from the device cache or from the first answer, do not. Content that replaces Today's placeholders fades in over `fade`. No haptic for any of these.
- Purchases: a row's one tag is, in order, fixed cost / not spending, the saved answer (`planned`, `needed`, `rough day`, `treat`, `wanted it`), the goal. Moosa's own guess has no tag.

- [ ] **Step 1: Edit DESIGN.md** as above; `rg -n "·|●" docs/DESIGN.md` shows no new hits from this change.
- [ ] **Step 2: Full checks** — repo root: `pnpm typecheck`, `pnpm lint`, `pnpm --filter @moosa/mobile test` all pass. Record output tails.
- [ ] **Step 3: Live run (testing role)** — ask the user to confirm no other worktree is on port 3001, then start the API and Expo per the repo README. In Expo Go (simulator if available, `xcrun simctl io booted screenshot <path>` for screenshots): cold start (content fades), demo inject (one row grows, score rolls, then Moosa's card swaps), dismiss (gap closes), day switch (nothing grows), answer a purchase then check its tag, Reduce Motion on (fades only). Save screenshots to the scratchpad for the PR. Stop the servers afterwards. Record what could not be checked (haptics, real-device frame rate: the user's).
- [ ] **Step 4: Commit** — `git add docs/DESIGN.md && git commit -m "we are so back"` (exactly this title, the branch's last commit; if a later fix is needed, make it before this commit).
- [ ] **Step 5: Hand back** — report the branch's commits, checks and screenshots to the user. **Stop here until the user says "push it".**
- [ ] **Step 6 (only after "push it")** — `git pull --rebase` then `git push -u origin feat/103-108-today-motion`; `gh pr create --base main` with: what is in it, what was verified, the new dependency, that #108's acceptance now includes Moosa's card swapping after an inject (user's choice), the iPhone check left to the user, screenshots, and `Closes #103` `Closes #108`, ending with the attribution line. Then `gh issue close 103` and `gh issue close 108`, each with a comment naming the branch and the PR; on #108 note that the "Moosa, 2 min ago" copy was already on `main`. Open a new issue for anything found and not fixed.
