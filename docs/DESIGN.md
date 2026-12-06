# Moosa design system

Status: approved by Máté, 4 Dec. Issue: #19. Applies to: `apps/mobile`, MoosPause styling

## Why

Moosa's pitch is "money that fits your day, no guilt". The look has to feel calm and premium, not like a banking dashboard or a red-alert budget app. Judges see the Today screen first, so the score has to be the hero moment and still read well on a projector. Everything else should be light and easy to scan.

## Decisions

- **Layout D, "night hero + light body".** Each main screen opens with a dark indigo hero: radial violet and indigo glows, a hint of peach, and grain. The hero is drawn in code, not baked: overlapping gradients on an ink-to-night base with a repeating grain tile, so it has no seams and keeps its shape at any height. Each glow is its own layer, and the layers slide over each other as the phone tilts (see Motion), so the gradient is never a still picture. The hero holds one dominant number. Below it, a light grey page with white rounded cards. At the bottom, a dock (#236, `docs/NAVIGATION.md`): the black pill tab bar and, to its right, the round Moosa button. The dock sits under the page, never over it.
- **Logo: Spark M.** A sharp, uneven zigzag M, half lightning bolt and half spending chart, drawn from Máté's sketch. It's white on dark and ink on light. The app icon is a white Spark M on a violet-to-ink gradient. The wordmark is the Spark M followed by calm geometric "oosa".
- **Score display.** The score is a big bold number with the unit in grey ("72 /100"), with a gradient bar under it (`ScoreBar`). The fill runs deep violet to lilac. It is an indicator, so there is no slider thumb. No ring and no dot rows.
- **Styling: plain React Native `StyleSheet`.** No NativeWind and no Tamagui. Styles come from one shared place, and each screen's own styling stays minimal (see Architecture).
- **Font: the system font** (SF Pro on iOS). No custom font, so no new dependency.

## Colours

| Token | Hex | Use |
|---|---|---|
| `ink` | `#070A18` | Hero base, splash background |
| `night` | `#15133F` | Where the hero's base gradient ends: ink lifted toward violet |
| `violet` | `#6E5BFF` | Hero glow, accents and action icons on light screens, active dots. Kept off the dark glass (#90) |
| `violetDeep` | `#3A2FB0` | Icon gradient, Android icon background |
| `indigo` | `#2F45E0` | Hero lower glow, the glass glow, and a switch turned on over dark glass |
| `lilac` | `#C9BDFF` | Highlight cards, avatar, the start of the spark (below) |
| `peach` | `#FFD2B8` | Warm glow, highlight card end, the end of the spark |
| `ice` | `#A8E9F4` | Rare cool accent |
| `bg` | `#F3F2F7` | Page background below the hero |
| `surface` | `#FFFFFF` | Cards, list rows |
| `surfaceAlt` | `#E9E7F0` | Wide or secondary cards |
| `line` | `#DAD6E6` | Dividers, empty bars and dots |
| `text` | `#0B0A1A` | Main text, primary button |
| `textMuted` | `#5F5B75` | Labels, secondary text. 6.5:1 on white, 5.3:1 on `surfaceAlt` |
| `textFaint` | `#767287` | Units ("Ft", "/100"), decimals. 4.6:1 on white, so it can carry a fact |
| `onDark` / `onDarkMuted` | `#FFFFFF` / `rgba(255,255,255,0.85)` | Text on the hero. Muted is 4.5:1 at the brightest point the glows can reach and about 5.5:1 over the violet at rest, where labels sit |

**Score tiers** (the team decided these in #12): 67–100 good, 40–66 okay, 0–39 low. Each tier has **its own gradient in the violet family** (Máté's call, 5 Dec), not traffic-light green, amber and red, and never pastel. The words carry the meaning; the gradient is a subtle second cue.

| Tier | Label | Gradient (left → right) | White-text contrast |
|---|---|---|---|
| good | "In rhythm" | `#3D3BD4` → `#1F7F99` (indigo → deep teal) | 7.6 / 4.6 |
| okay | "Steady" | `#6633D1` → `#9E3494` (violet → plum) | 7.1 / 6.2 |
| low | "Off rhythm" | `#8A2A66` → `#B8432C` (berry → rust) | 8.1 / 5.4 |
| (none) | learning progress | `#5B47F0` → `#C9BDFF` (brand violet → lilac) | bar only, no text |

The gradients fill tier `Tag`s (white text) and the `ScoreBar` fill. They're baked PNGs from `assets/source/bar-*.svg`. The words are the API's (`SCORE_TIERS` in `@moosa/shared`, the same as `docs/SCORE.md`), and `tierLabel()` in `lib/display.ts` reads them from there, so a tier is named the same everywhere. Goal and purchase chips use the gradients with their own words (below), never a tier word.

| Token | Hex | Use |
|---|---|---|
| `danger` | `#C03A26` | Form errors only. The one colour outside the brand family. On the hero an error line is white text with a small coral (`dangerOnDark`) `exclamationmark.circle.fill` icon before it (`HeroError`) |
| `onDarkFaint` / `onDarkTrack` / `onDarkLine` / `onLightTrack` | white at 60% / 12% / 25% / 70% | Faint units on the hero (large text only: 3.1:1 at the brightest point), slider and tab tracks |

**Contrast sets the glow, not the other way round.** The hero's glows are capped: violet 0.65, lilac 0.08, peach 0.34, indigo 0.85. Measured over the whole hero at every tilt and scroll position, white text is never below 5.6:1, `onDarkMuted` never below 4.5:1 and `onDarkFaint` never below 3.1:1. That matters because tilt and scroll each carry a glow about a quarter of the way across the hero, so any glow can end up under any text, and two can meet. Over the violet at rest, where most text sits, white is about 6.9:1. Indigo is darker than the text needs, so the richness comes from it. Raising violet, lilac or peach means measuring again.

**The dark glass keeps to the hero's palette, without violet** (#90: violet plus indigo read as too purple). Night (90%) settling into ink (94 to 96%), an indigo glow at 0.5 across the top, peach at 0.06 in the corner. Measured with a white screen behind and the blur ignored, the worst case: white text never below 9.2:1, `onDarkMuted` 7.1:1, `onDarkFaint` 4.4:1, and inside a `Group` or chip (12% white over the glass) white stays above 6.6:1 and muted above 5.3:1. The old violet glass fell to 3.4:1 at the panel's top in the same test. **The spark.** A few small things on the glass carry the highlight card's colours instead: `SPARK` in `components/ui/glass.ts`, lilac to peach from top left to bottom right, always with ink on it (11.4:1 at the lilac end, 14.1:1 at the peach end; white would be 1.7:1, so never white). It marks only your own chat messages, the send button when there is something to send, a live connection's icon tile and the sparkles on the "Change goals with Moosa" card. Against the glass it stands out at 3.9:1 or better, even inside a `Group`. Anything more and it stops being special. A switch turned on stays indigo, because a switch's track takes one colour. The "Change goals with Moosa" card on the Goals tab is a small piece of the hero too: ink to night, indigo glowing in from the bottom right, a hint of peach at the top right (white text above 8:1, muted above 6.2:1).

## Type

All type uses the system font. Sizes are in points, and letter spacing is in points because React Native doesn't take `em`.

| Style | Size / weight | Letter spacing | Use |
|---|---|---|---|
| `displayLarge` | 38 / 600, line height 44 | −1.1 | The title on sign-in and sign-up (`AuthFrame`), a step above `display` |
| `display` | 34 / 600, line height 40 | −1 | The one headline on a full-screen hero: each onboarding step, the welcome promise |
| `hero` | 76 / 600 | −3 | The one big number (bold, Máté's call 5 Dec) |
| `heroUnit` | 26 / 500, `textFaint` | −0.5 | "/100", "Ft" next to the hero number |
| `figure` | 28 / 600 | −0.8 | A card's one big number (a goal's "13 500 Ft") |
| `stat` | 19 / 600 | −0.4 | Sub-stats on the hero and in cards ("7 450 Ft") |
| `title` | 18 / 600 | −0.2 | Screen titles |
| `body` | 14 / 400 | 0 | Insight sentence, card copy |
| `amount` | 15 / 500 | 0 | List-row amounts |
| `label` | 12 / 500, `textMuted` | 0 | Card labels, row subtitles |
| `caption` | 11 / 600, uppercase | 0.6 | Section labels only. Content is never uppercase |
| `tag` | 11 / 600 | 0.2 | The words in a `Tag`, in sentence case |

`hero`, `figure` and `stat` use tabular numerals, so a number keeps its width as it changes.

## Spacing and shape

- Spacing scale: 4, 8, 12, 16, 20, 24, 32, 48. Screen side padding is 18; the gap between list rows is 6.
- Radii: `sm` 10, `md` 18 (cards, rows), `lg` 30 (bottom of the hero), `pill` 999 (buttons, tabs, tags).
- No shadows on cards; separation comes from white on `bg`. Only the tab bar and the Moosa button get a soft shadow.

## Architecture: shared styles, minimal per-screen styling

1. **`apps/mobile/lib/theme.ts`** exports the tokens (`colors`, `space`, `radius`, `type`). It also exports `base`, a `StyleSheet.create` with the shared styles: `screen`, `card`, `row`, `pill`, and one entry per type style.
2. **`apps/mobile/components/ui/`** builds every component from `theme.ts`. A screen uses these first.
3. **Inheritance through `Text`.** One `<Text variant="body" tone="muted">` component wraps React Native's `Text` and applies the type styles. Nested `Text` inherits from its parent, so `<Text variant="hero">72<Text variant="heroUnit">/100</Text></Text>` works without extra styles.
4. **A screen's own `StyleSheet` only holds layout** that's unique to that screen, such as positions, gaps and flex. Never colours, font sizes or radii: those come from `theme.ts`. Compose styles as `style={[base.card, styles.local]}`.
5. **`lib/styles.ts` stays** under the same export names so the existing login and register screens keep working. Its values are switched to theme tokens.

### Components (v1)

| Component | What it is |
|---|---|
| `Screen` | Safe-area page on `bg`, optional hero on top, scroll, tab-bar padding |
| `Hero` | Gradients drawn with React Native's `backgroundImage` (no library) plus the `grain.png` tile, rounded bottom (`fill` makes it the whole screen with square corners), `onDark` text. `scene` (0 to 3, default 0, the Today sky) moves the glows to another composition of the same sky, one per onboarding step. Only position and drift change, never a glow's colour, strength or size. In scenes 1 to 3 no two glow centres can meet anywhere in the tilt's full range; the contrast figures above were measured on scene 0 only |
| `StepScreen` | The onboarding frame (`components/onboarding/StepScreen.tsx`; `AuthFrame` for sign-in matches it): `Hero fill` with `OnDark` edge to edge, a top bar with the round 44pt `BackButton` then the wordmark on the left and "Skip" on the right, the question in `display` with one `body` line under it, the progress dots centred above the white primary and the ghost secondary. Default: the question sits `xxxl` under the bar with the answers right below; `centered`: an optional icon in an 88pt round tile (or any `visual`) above the question, all centred in the space above the footer. While typing, the question, icon, dots, notice and secondary fold away and only the primary stays above the keyboard (see Motion, the keyboard fold) |
| `LoadingStep` | An in-between loading screen (`components/onboarding/LoadingStep.tsx`): `Hero fill`, the usual top bar and the pulsing mark centred, no text. The label is only the screen reader's, and a changed label is announced once |
| `ChipInput` | Preset chips plus your own words (`components/onboarding/ChipInput.tsx`), made for the dark hero: a field with a round plus button, where the plus (or Return) turns the words into a picked chip at the end of the list and tapping that chip removes it. Return on an empty field closes the keyboard. The shared add rule is in `lib/onboarding/chip-input.ts` |
| `Fold` | The clipping room the keyboard fold uses (`components/onboarding/Fold.tsx`): the parts that fold away stay mounted in it, and it closes and opens with the keyboard so they are clipped instead of drawn over anything |
| `BigNumber` | Value plus faint unit (`72` `/100`, `26 550` `Ft`). Sizes: `hero`, `figure` (cards), `stat` |
| `RollingNumber` | The hero size of `BigNumber` for a whole number that moves: it counts up when it first appears (`countFrom`) and rolls to each new value, with the unit already in its final place (see Motion). A number that gets shorter (100 to 96) fades instead of rolling. It cannot shrink to fit as `BigNumber` does, so the phone's text size setting enlarges it by a quarter at most. With `unfinished` the digits are drawn at 85% (on the hero that is `onDarkMuted`, bright enough for a projector; the "for now" tag carries most of the difference) and come up to full strength over `finish` when it turns off |
| `Stat` | A small label over its number. Stats sit in a row with equal shares; `onDark` for the hero, `align="right"` for the second of a pair under a two-sided bar |
| `ScoreBar` | Gradient bar: an 8pt track, fill up to `value` (0–1) in the tier gradient (`tone`), or brand violet to lilac without one. A read-only indicator with no thumb, so it never looks draggable. Used for the score (`scoreFraction`) and the learning period (`learningFraction`, day *n* of 7). With `lead`, the first part of the fill is ink and only the rest is gradient: a goal's spending so far, with the reviewed day's part in colour (the gradient always keeps a visible sliver). With `rest`, the part after the fill is ink too, so the bar is full and split in two: one side of a choice against the other. With `animated` (off by default) the fill, the lead and the rest move to a new value instead of jumping, and `countFrom` fills the bar up when it first appears, in step with a `RollingNumber` beside it |
| `ScoreColumn` | The upright sibling of `ScoreBar`: a 12pt-wide track (64pt tall by default) in `line`, filled from the bottom to `value` (0–1) in the tier gradient, turned so its deep start sits at the bottom. `value` 0 draws the empty track. Decorative: the button around it carries the words |
| `Card` | White, radius `md`; `variant="alt"` for `surfaceAlt`, `variant="highlight"` for the lilac-to-peach image |
| `ListRow` | Label, amount with faint "Ft", and a trailing `Tag` or chevron |
| `PressScale` | A `Pressable` whose whole surface sinks to 0.97 under a finger and comes back on release; with Reduce Motion on it dims instead. For the chips and rows of Today's day card and Moosa's card on Today. `style` is the surface that sinks, `containerStyle` its place in the layout. Everything else keeps the opacity press |
| `Unfold` | Opens on mount and closes on `open={false}`, with the page following (height, gap, 8 pt rise in: `enter` and `leave`). Fades only with Reduce Motion on. No fixed height once open, so text wrapping later is not clipped. Used by Moosa's card and live purchase rows |
| `GlassSheet` | Layers over the screen you came from, which stays in sight behind, blurred (`expo-blur`). Layers stack, each blurring the one below. Opened as a `transparentModal` route; springs up, closes on a pull or flick down on its top part (Reanimated + Gesture Handler), and only fades with Reduce Motion on. Two variants. `panel`: a dark glass panel floating `sm` above the bottom, radius `lg`, for short pop-ups (each connection, Your usual month, What you do); a tap on the blur closes it. `Sheet` (`components/connections/Sheet.tsx`) is its icon, title and status header plus a line on what it does. `full`: the whole screen turns to dark glass in the Today hero's colours: night settling into ink, with the hero's indigo glowing in across the top and the faintest peach in the top right corner (`components/ui/glass.ts`; the panel uses the same glass), with a round 44pt glass close button top left and an optional centred title (Settings, Connections, Your goals, Moosa). Inside either variant (`OnDark` context) text, `Group`, `Section`, chips, option rows, fields and the states draw white on translucent white, a primary button turns white, and errors use `dangerOnDark`; a `Card` stays white with ink text, so drafted goals stand out. An optional footer (the chat composer) stays pinned above the keyboard |
| `Tag` | Pill, in sentence case whatever it is given. `tone` gives a tier gradient with white text; without a tone it's `solid` (white on ink, the default) or `soft` (ink on light grey) |
| `Button` | `primary` black pill, `secondary` white pill with a 1pt `line` edge (so it still reads as a button on a white card), `ghost` text. On dark (`OnDark`) the primary turns white and a ghost's words turn white |
| `PillTabs` | Segmented Today / Week / Month switcher |
| `TabBar` | The dock under every tab, passed to expo-router `Tabs` (`tabBar` prop): a black pill with an icon and a short label per tab (the active one white with ink), and the `MoosaButton` to its right |
| `MoosaButton` | Round 64pt button in the lilac to peach spark with ink sparkles, bottom right on every tab and opened screen. Opens Moosa about what is on screen (`lib/moosa-context`). `Dock` is the same strip on an opened screen, with only this button; `Screen` adds it when `tabBar={false}` |
| `BackButton` | Round 44pt chevron, top left of an opened screen, drawn like the glass layers' close button |
| `TextField` | White field, radius `md`, label above |
| `Loading`, `Empty`, `ErrorState` | One line of friendly copy plus an optional action. `Loading` shows `LoadingMark` over its line, only after `delay` (by default `LOADING_WAIT`); with `quiet` (onboarding's in-between loading screens) it draws only the mark and keeps the line as its accessibilityLabel |
| `LoadingMark` | The loading moment (#174): the still Spark M with a soft indigo glow breathing behind it (see Motion). `size="small"` (32) for in-page loads, `"large"` (96, the splash's size) for app start; white logo on dark (`onDark`, or the `OnDark` context), ink logo and a fainter glow on a light page. `LaunchFrame` is the full-screen ink frame shown at app start while the session loads |
| `ListScreen` | `Screen` for a long list (#267): the same hero and dock padding over a virtualised list, with sticky rows (the feed's bar), more loading near the end, and the hero's glows still following the scroll |
| `CategoryIcon` | A category's SF Symbol on a soft wash of its colour (see Categories) |
| `MerchantMark` | Who is on the other side of a payment: the shop's logo (served by our API) when Moosa knows the shop, else initials on the category's wash (people on a neutral one); money in gets a small green arrow |
| `Logo` | Spark M image, `variant="mark" \| "wordmark"`, `onDark` for the white version |
| `SwipeCard` | A card you throw (#265), Reanimated + Gesture Handler on the UI thread. Dragged sideways it follows the finger and leans (up to about 18° at full width); past 30% of the width (`SWIPE_THRESHOLD`), or flicked faster than 800 pt/s, it flies off that side on a critically damped spring that keeps the flick's speed, and `onSwipe` says which side. Short of it, it springs back (damping 0.72). Crossing the threshold gives a light haptic. A stamp fades in on the side it is heading to (`leftLabel` "Later", `rightLabel` "Yes, Software"). `canRight={false}` makes the right side resist (it follows at a quarter), springs back and calls `onBlocked`. `fling(side)` on its ref throws it from code (a chip picked, a button). `enterFrom` brings it back in from a side (Undo). Vertical drags and taps pass through to what is inside. With Reduce Motion on it fades instead of flying |
| `Deck` | A stack of `SwipeCard`s (#265): the first item on top takes the gestures, two more peek out under it (5% smaller, scaled from the bottom edge, and 10 pt lower each) and rise with the top card's drag, so when it flies off the next is already in place: no remount, no jump, no refetch flash. The deck owns no order; `onSwipe(item, side)` tells the parent, which answers the item or sends it to the back. An item thrown off starts a new "round", so when it comes back (to the back of the ring, or on top after an Undo, from the side it left by) it is a fresh card. The question deck (`app/(app)/questions.tsx`, logic in `lib/deck.ts`) is its first use |

## Images (baked, no SVG)

React Native can't draw the zigzag without a library, so these are PNGs rendered from the HTML mockups. (The hero's glows are the exception: React Native draws gradients itself, so the hero is code.) Each lives in `apps/mobile/assets/images/` at @2x and @3x:

- `grain.png`: a small film-grain tile, repeated over the hero (written by `assets/source/grain.py`).
- `card-highlight.png`: the lilac-to-peach card fill.
- `logo-mark.png` / `logo-mark-ink.png`, `logo-wordmark.png` / `logo-wordmark-ink.png`, `bar-gradient.png`.
- Replacements for `icon.png` (1024²), `splash-icon.png` and the three `android-icon-*.png` files.

In `app.json`: the splash `backgroundColor` and Android adaptive icon `backgroundColor` become `#070A18` and `#3A2FB0`. `userInterfaceStyle` becomes `"light"`, since there's no dark theme yet.

## The morning flow (#315)

The first open of each calendar day plays a short flow over Today (`app/(app)/start.tsx`, rules in `lib/daily-start.ts`), one thing per screen, in the onboarding frame (`StepScreen`: night sky, progress dots, Skip top right, one white primary):

1. **Your Saturday** (yesterday): the score counts up (this is the day's reveal; Today's hero doesn't count up again), the tier tag, the bar, the one sentence, then **What moved it**: up to three rows, each a part of the score led by its biggest purchase, with its signed points against the typical day (`MovedList`: "−14  Wolt, 22:40  6 220 Ft"). Points are each part's share of the gap from 60 and add up to it. Warm peach for what pulled it down, cool ice for what lifted it; never red or green.
2. **Fill in yesterday**: the purchases still waiting (at most 3, one at a time, the deck's `QuestionCard`, a tap on an answer saves it), a "Yesterday 35 → 38" pill when an answer moves the score, then **How did the day feel?**: five round taps, one tap saves, "+ Add a word or a line" opens the tags and the line. Left out when there is nothing to fill in.
3. **Your Sunday** (today): Moosa's step card ("I'll try it" / "Not for me") and two figures, safe to spend today and the goal's room today. **Start my day** closes it.

Once opened, it waits for tomorrow, however it ends (the date is kept on the phone, `lib/daily-start-store.ts`; the demo reset clears it). A skipped or abandoned flow leaves one slim row on Today, "2 things left for yesterday", that opens it on step 2.

## The score sheet (#266, #315)

Opened from the big number. The number and tier, then how far the day is from your typical one ("22 below your typical day"). **Pulled it down** and **Lifted it**: the same signed rows as the flow, each opening its purchase; under them, in one sparkle line, what would have helped most (the engine's own maths). **Move today's score**: at most two rows (Moosa's step, the goal's room today or what is safe to spend). Parts that didn't count are one quiet line ("Didn't count this time: day fit."). A day where nothing counted says so ("Nothing moved it: 60 is your typical day.") and offers **Make today count** (a first goal, the purchases to sort). Ask Moosa last, as a secondary button.

## Today (#237, calmer in #315)

A 20-second daily ritual, not a dashboard. Top to bottom, and nothing else:

1. **The score** (hero): tier word, the number, the bar. How the day went.
2. **One sentence on why** (hero, under the bar): what moved the day, naming a real purchase or goal ("Unplanned food delivery against a goal, at Wolt."). Written by the server; no figures row under it.
3. **One task row**: the one thing that teaches Moosa most right now, in a fixed order: on Yesterday, "N things left for yesterday" when the morning flow was skipped (#315; the check-in card no longer lives on Today); on Today, the question row; then "Your week is ready", then "Did you train today?" (Today only). Answered, the next one comes; never two at once. The question row (#265) is one slim row, "2 quick ones before your score settles", only for purchases that still move today's or yesterday's score; it opens the question deck on just those. Every other question ("Who's this?", older purchases) lives in the deck, reached from Money ("Moosa has 7 questions") and from Moosa, never on Today.
4. **Moosa's line**: a fresh message from Moosa (under 36 hours), else the day's step ("For today: if Wolt is on your mind, decide before 22:00."). It names something real of this user or it isn't there.
5. **Three quiet rows**: What moved it (the two biggest movers with their points; opens the score sheet), Your goals (the goal needing most attention, with a small bar; opens Goals), the day's money (purchases and the month's budget; opens the money history).

Moved off Today: the week strip and the purchase and money-in lists (to the money history, #238), Your pauses (Settings), Ask Moosa (the Moosa button on every screen, #236). Cut: the hero's Spent / Room today / Days left figures.



A goal's check-in is built from parts, never from sentences (`checkInCard` in `lib/display.ts`): a title with a status `Tag`, one `figure`, a bar, and a row of `Stat`s. Each kind of goal has its own shape, so two goals are told apart at a glance. No screen shows the whole card now: Today's "Your goals" row takes the lead goal's figure and bar from it.

The status `Tag` is ink (`solid`), or `soft` when there is nothing to judge yet. It never takes the tier gradient here: on a card the bar carries the gradient, and one gradient per card is enough.

| Goal | Leads with | Bar | Stats |
|---|---|---|---|
| Limit | What was spent, "of 10 000 Ft this week" | Earlier days in ink, the reviewed day in the status gradient | Room today, days left, the reviewed day's spending |
| Swap | How often the better choice won, "3 of 4" | Two-sided and always full: the preferred choice in the gradient, the other in ink | One count for each side, each under its own end of the bar |
| Save toward | The target, "by 1 March 2027" | None: progress is not tracked yet, so the card states the plan | What a day needs, days left |

Status words are calm and short: "Room to spare", "On pace", "Going fast", "Over the limit"; "On track", "Mixed", "No data yet"; "Saving".

## Money (#267, #270)

What came in, what's left, where it went, and what to do about it, in one screen. Top to bottom, and nothing else:

1. **Hero.** The big title "Money" (`display`), then the live balance as the one dominant number with where it comes from under it ("From your bank, 10:42" or "Counted from what you told Moosa, 4 Dec"; a tap opens the balance sheet). Without a balance, one line and "Add your balance". Under it the period: ‹ title › (a tap on the title shows Day / Week / Month / Custom), with the pay cycle as the default once Moosa knows a payday. Then two `Stat`s, In and Out, and a slim strip of the period's days (`HeroBars`, peach for today; a bar opens that day).
2. **The one insight** (highlight card): one sentence and one real action. "Set a limit" drafts the limit in the card and one tap saves it; "See the 3 purchases" filters the feed; otherwise it opens a panel.
3. **Three panels** in a row: Where it went (the top three category icons and what went out), Money in, With friends (the net). Each opens a full glass sheet (`money-panel`) with depth: category tiles, a category's six-period trend and its purchases; sources and payments in; each friend's sent, back and net. The sheet's sparkle button opens Moosa about that panel.
4. **The feed**: every transaction in one thread, newest first, on `ListScreen` so a year scrolls smoothly. A sticky bar holds the search field, a filter toggle (Unplanned, Biggest, Money in, Friends, Bills) and the month tabs. Each day has a header (its name and net on the left, the balance it ended on, faint, on the right) and a white card of rows: `MerchantMark`, name, "22:36, Food delivery", amount (money in green with a plus, a real minus otherwise). Holding a row shows the balance right after it in an ink pill at the top (`BalanceHold`), wherever the thread is scrolled.

Removed: the separate Unplanned and Biggest lists (now filters and insight inputs), "Everything, day by day" (the feed), the "Moosa" row (the Moosa button does that), and every sentence that restated a number on screen.

**Transaction detail** adds the balance after it, the category (change it for just this one or always for this shop) and "That day". Money in opens a simpler version of the same screen.

**Goals** leads with safe to spend per day: the balance minus bills still due before payday and what saving goals set aside, over the days left. A tap shows how Moosa got it.

### Categories (D12, decided by Péter 6 Dec)

Categories are the one place outside the violet family: twelve soft hues at about the same lightness, each with an SF Symbol, used **only** for category icons and tiles (`CategoryIcon`, the initials in `MerchantMark`). Each sits on a 14% wash of itself. Bills share one slate, "Not spending" and "Other" a grey. Money in is a calm green (`IN_GREEN` `#1F8A5B`, 4.6:1 on white). The values live in `lib/categories.ts`.

| Category | Hex | Icon |
|---|---|---|
| Groceries | `#2E9E6E` | cart.fill |
| Eating out | `#E0644F` | fork.knife |
| Fast food | `#E5862D` | takeoutbag.and.cup.and.straw.fill |
| Food delivery | `#D64B8C` | bicycle |
| Coffee | `#A0704A` | cup.and.saucer.fill |
| Canteen | `#C2962A` | fork.knife.circle.fill |
| Bars | `#8B5CD6` | wineglass.fill |
| Transport | `#2B8FD0` | tram.fill |
| Shopping | `#4A63DB` | bag.fill |
| Entertainment | `#B04FC4` | ticket.fill |
| Fitness | `#1F9C96` | figure.run |
| Health | `#DB4F63` | cross.case.fill |
| Subscriptions | `#6E5BFF` | repeat |
| Rent, utilities, phone, insurance | `#6F6A8C` | house, bolt, iphone, shield |

## The question deck (#265)

Every question Moosa has, in one swipeable stack over dark glass (`app/(app)/questions.tsx`, order and words in `lib/deck.ts`). Benchmarks for feel: a Tinder-style swipe, Revolut's categorisation sheet, Copilot Money's review queue.

- **Order.** What still moves a score (yesterday's purchases, then today's), then "Who's this?" about payments from those two days, then the rest of "Who's this?" (biggest first), then older purchases from the last 90 days (pattern matches first, then the biggest).
- **Gestures.** Swipe right accepts Moosa's guess (shown on the card with its reason). Swipe left is "later": the card goes to the back and the deck cycles freely; nothing is snoozed, so the count stays honest. A tap opens the answers in place: picking one throws the card right. A card with no guess resists a right swipe and opens its answers. Two round buttons under the deck do the same for anyone who prefers to tap.
- **Progress.** "2 of 7" over a thin lilac bar of what has been sorted this visit. From Today the deck also shows the day's score, which moves with each answer.
- **Optimistic.** A card is gone the moment it flies; the save runs behind it. The receipt ("Filed as Software. Undo") stays 4 s at the bottom; Undo brings the card back on top from the right. A failed save brings it back with a line saying so. Nothing refetches in front of the user: the deck keeps its own order on the phone and only adds new questions at the end.
- **Merged cards** list every payment inside (date, time, amount), three and "and 2 more".
- **Older purchases** (#258) can be answered at any age. The answer counts everywhere (Money's unplanned view, patterns, Ask Moosa, future guesses) except a settled day's score, which stays as it was; the receipt says so.
- **Haptics.** A light tap when a drag crosses the threshold and on each answer; the success haptic when the last question is answered.

## Your week

Today has no week card now. The week strip moved off Today (see Today above). The week lives in the weekly check-in, which a "Your week is ready" task card opens.

### Weekly check-in

A `full` glass layer over Today, titled "Your week" (`app/(app)/week.tsx`). Under the title, the dates ("30 Nov to 6 Dec, so far"; on the Monday after, the week is finished and reads "30 Nov to 6 Dec", "Held", "Your week averaged"); then the average and best day as white `Stat`s and Moosa's two sentences, the first of which carries the trend against the last three weeks (no separate trend line, which only repeated it). A learning week has no stats, only one calm line. Each goal is a white `Card` on the glass (`components/week/WeekGoalCard.tsx`), drawn like the goal cards on Today: title and an ink status `Tag` (solid for held or slipped, soft for no data), the headline figure, the `ScoreBar` (brand gradient, the low tier only when slipped, a swap's other side in ink), and one plain line. Under it a row of three equal buttons: Keep (primary), Adjust (secondary), Drop (ghost). With one goal left Drop is disabled and a line says Moosa keeps at least one goal. An answered goal folds to one line, its title and "Kept", "Adjusted" or "Dropped", with a ghost "Change" that brings the buttons back; a dropped goal has no Change. The figures are the ones the layer first loaded, so changing a goal mid-check-in moves nothing; a closing muted line says changes count from now on.

## Your days (was the Patterns tab, #239)

The context layer, visible: your days and your money side by side. The route stays `app/(app)/(tabs)/patterns.tsx`; the tab is called "Your days" (#236).

- **Hero** (`components/days/DaysHero.tsx`): the chosen day's name ("Today", "Yesterday", "Tue 1 Dec"), two stats (Booked, Spent) and one quiet line of what is true of the day (`dayLine()`: booked until, a deadline, you trained, heavier than your usual). Under it the strip: one column per day for the last 14 days, oldest on the left. Time booked rises above a hairline in `lilac`, money spent hangs below it in `peach`, each scaled across the 14 days (hours against at least 8). The chosen day is full colour with its date in a white disc; the others are at 45%. A small key names the two colours, so neither is colour alone. Without a calendar the strip shows only the money side.
- **Timeline** (`components/days/DayTimeline.tsx`): a white card. All-day items and deadlines are one line each on top ("All day", "Due 14:00"). Below, hours every two on the left; calendar events as `violet` 12% blocks with a 3pt violet edge, overlapping ones in lanes; recorded workouts in `ice`. Purchases sit in the right column: an ink dot at their minute and the shop, amount and time beside it, pushed down so labels never overlap (`placePurchases()`). Purchases the bank only dated sit under a hairline: "Sometime this day. Your bank gives the date, not the time." Every purchase opens its detail.
- **What your days do to your money**: comparisons first (`Comparison.tsx`: the sentence in the title style, two bars on one scale, the days it rests on), then each pattern as its own card (`LifePattern.tsx`): kind, name, the rule's sentence, `OccasionBar`, what it was found with ("Found with your calendar and your purchases"), the evidence days, then **Yes, help me** and **Fine for me** as pills and **Not me** as a quiet link. A pattern the chosen day counts toward comes first, with a violet outline and a "This day" tag.
- `OccasionBar` is as before (#204): one segment per occasion in date order, gradient where it happened, plain `ScoreBar` past 12.

## Motion

Reanimated is the motion tool. Anything that moves because the user did something, or because a number changed, runs on the UI thread through it: React renders when a value changes and never once per frame. The names below live in `apps/mobile/lib/motion.ts`; screens take their timing from there and never write a duration or a curve of their own.

| Token | Value | Used for |
|---|---|---|
| ease out | `Easing.bezier(0.23, 1, 0.32, 1)` | Content entering and leaving |
| count | `Easing.out(Easing.cubic)`, 600 ms | The score's count-up, once per reviewed day |
| roll | 300 ms | The score changing while it is watched |
| finish | 250 ms | The unfinished number turning white |
| swap out, swap in | 150 ms, 200 ms, 16 pt | The day card's content |
| press | scale 0.97, 120 ms | Chips and rows in the day card and Moosa's card |
| enter | 250 ms, ease-out | Something arriving mid-page: its height opens, it fades in and rises 8 pt (`ENTER_RISE`) |
| leave | 150 ms, ease-out | Something leaving mid-page: it fades while its height and the gap under it close |
| fade | 200 ms | Loaded content, and everything under Reduce Motion |
| breathe | `Easing.inOut(Easing.sin)`, 1600 ms each way, opacity 0.55 to 1 (`BREATHE`) | The loading glow behind the Spark M, swelling and settling while content is on its way |
| loading wait, loading hold | 400 ms, 600 ms (`LOADING_WAIT`, `LOADING_HOLD`) | The loading moment shows only after the wait, and once its glow has shown at app start it stays at least the hold |

- **The parts.** `RollingNumber` and `ScoreBar` with `animated` both stand on `useMoving`, so a number and the bar under it start together and take the same time. A change that arrives mid-move carries on from where the number is. `PressScale` is the press feedback. `lib/haptics.ts` holds `tap()` (a light impact) and `settled()` (a success notification), from `expo-haptics` (#103).
- **What moves and what does not.** Motion answers something: a tap, a score that changed, content that arrived. Nothing moves on its own to decorate, nothing bounces, and tabs do not slide. A count-up plays once per reviewed day, not every time the screen opens.
- **The one loop: content is on its way** (#174). While something loads, the soft indigo glow behind the still Spark M breathes in opacity over `breathe` (`LoadingMark`); it is the answer to "content is on its way", not decoration, and it is the only thing that moves on its own. It shows only after `LOADING_WAIT`, so a fast load never shows it; at app start (`LaunchFrame`) the ink frame with the logo at the splash's size stands in for the blank frame, the glow joins after the wait, and once it has the frame stays at least `LOADING_HOLD` before it fades out over `fade` onto the app. With Reduce Motion on the glow fades in and stays still.
- **The score on Today** (`ScoreHero`). The score counts up from 0, with the bar filling beside it, once for each reviewed day: the first time that day is seen on the Yesterday view while Today is in front. The date is kept on the phone (`lib/reveal.ts`, `lib/reveal-store.ts`), so reopening the app does not play it again; Demo controls' reset forgets it. A change to the same day's score rolls. While a day is "for now" the number is drawn unfinished; when the last answer lands it comes up to white, "for now" fades where it stands (its place is kept, so nothing in the hero moves) and `settled()` fires once. Going between the days never plays a day twice: the hero is keyed on the reviewed date, so a day already revealed is simply there. A reveal owed while another screen covers Today waits at 0 and counts when Today is back in front. The tier label and the stats never wait for the count.
- **The day card on Today** (`DayCard`, logic in `lib/day-card.ts`). It sits first under the hero and asks about one purchase at a time. A tap selects the chip and the card's content (never the card) swaps: the question leaves 16 pt to the left as the answer side arrives from 16 pt to the right, started together. The answer side stays 1.6 s, or until a tap, and never leaves before the save is back; then the next purchase arrives the same way. The save's answer carries the day's score, which is written over the cached day at once, so the hero rolls with the tap. After the day's last answer the content crossfades where it stands to "Yesterday is settled." and today's room; `tap()` goes with every answer but that last one, whose haptic is the hero's `settled()`. The card keeps the height of its tallest content for the whole run, and the note field takes the place of "Add a few words", so nothing under the card moves. A failed save fades the question back with the line saying so. The end does not stay: after 4 s, or a tap, the card fades while its height and the gap under it close over 200 ms, so "What shaped the score", which comes next on the page, moves up under the hero and nothing jumps afterwards (with Reduce Motion on the card fades where it stands). With nothing to ask there is no card, and "What shaped the score" is the first thing under the hero.
- **Moosa's card and new purchases on Today.** Moosa's card grows in (`Unfold`); a newer message (any kind, a purchase's too) makes the old card leave and the new one enter with its words rising (`RevealText`), only for a message that arrived after the inbox history loaded; a dismiss closes the gap. A purchase that arrives while Today is open grows into the timeline; rows already there, from the device cache or from the first answer, do not. Content that replaces Today's placeholders fades in over `fade`. No haptic for any of these.
- **Purchase tags on Today.** A timeline row carries one tag, in order: fixed cost (or, for a transfer, not spending), then the saved answer (`planned`, `needed`, `rough day`, `treat`, `wanted it`), then the goal. Moosa's own guess has no tag.
- **Reduce Motion.** One question, `useReduceMotion()` in `lib/motion.ts`: right from the first render and current after a change in Settings (Reanimated's own hook only knows what was set when the app started). With it on, nothing travels or scales: a new value is simply there and fades in over 200 ms, and a press dims.
- **The hero follows the phone.** `lib/tilt.ts` reads the accelerometer 30 times a second while a screen with a hero is in front, and writes two values (−1 to 1) that the glow layers follow, each by its own distance and direction (up to about a quarter of the hero's width and height: less than that is a change of a percent or two per pixel, which nobody sees). The maths is `tiltStep` in `lib/display.ts`: the way the phone is first held is neutral, a tilt of about 20° moves the glow all the way, and a new posture becomes neutral again in about ten seconds. A hand's tremor moves nothing (a small quiet zone), and each reading closes a tenth of the gap, so a jolt or a footstep barely shows.
- When it stops (another screen, the background, Reduce Motion) the glow returns to centre, so it is never left off to one side.
- **The hero follows the scroll.** `Screen` hands its scroll offset to the hero (`HeroScroll`), and the same glow layers slide by it: scrolling the hero away by its own height moves a glow up to about 30% of the hero's height and 16% of its width, on top of the tilt. Pulling down runs it backwards. A hero outside `Screen` (onboarding, sign-in) follows the tilt only.
- A short fade to ink over the hero's top edge keeps that edge ink wherever the glows are, so it meets the ink above it on pull to refresh.
- The tilt and the scroll are the two things that still run on React Native's own `Animated` with the native driver. React never re-renders for them either, and they stay as they are.
- Tilt is off with Reduce Motion, when the app is in the background, and on a screen that is not in front. Scroll is off with Reduce Motion.
- It reads the accelerometer through `expo-sensors` (part of Expo Go, so no new build is needed). On a simulator there are no readings, and the hero is simply still.
- **The keyboard fold** (`StepScreen`, `AuthFrame`; `useKeyboardFold` in `components/onboarding/keyboard.ts`, numbers and rules in `lib/keyboard-fold.ts`). The frame's bottom rides on the keyboard, on the keyboard's own curve (480 ms up, 496 ms down, as Reanimated measured it; the rise starts a frame in, because the event reaches JavaScript a frame late). The parts that fold (the question, the dots, the notice, the secondary) stay mounted in a room that closes and opens with the keyboard and clips them, so the answers move only as far as the room does and nothing is drawn over anything. Keyboard up: they fade out over 120 ms as their room closes. Keyboard down: they fade in while their room opens, without sliding, and are fully there the moment the keyboard has landed (379 ms in, 99.5% of its slide, `KEYBOARD_LANDED_MS`), so nothing appears after the motion has stopped. The fold runs only when the keyboard comes or goes; a height change while it is up (the QuickType bar, another field's keyboard) only moves the bottom. Reanimated drives all of it, never LayoutAnimation, which on the new architecture would replay the same views' changes against it. With Reduce Motion on nothing slides: the frame's bottom and the room jump to their new place, the parts go at once and come back over `fade`.
- Outside Today's loop, press feedback is still a change of opacity and screens use the native stack push.

## States

- **Learning period** (no score yet): the hero shows "Learning you" with the day ("day 2 of 7"), and `ScoreBar` shows the learning progress, with one small task for today under it. Never a fake number.
- **Neutral day:** the "Steady" label and a calm insight. It must not look bad.
- **Loading:** the hero keeps its glow while the number area shows a soft placeholder. No spinners on the hero.

## Voice

- English, short sentences, second person. Say "you could", never "you should".
- No guilt words: avoid fail, bad, overspent, warning. Say "Off rhythm", "Going fast", "Room to spare", "late night".
- Amounts are formatted as `4 200 Ft`, with a non-breaking space for thousands and the unit after.
- **Never use middle dots** (`·`) or dot bullets (`●`) as separators or markers. Use a comma, a line break or layout: "Bistro Fresh, after gym".
- The insight is one line, then the reason: "Calm day. You picked a proper meal after the gym."

## MoosPause (Chrome extension)

MoosPause reuses the hex values above (copied, not imported): the ink overlay, a white card with radius 18, the black pill primary button and the Spark M mark. It uses the same voice rules.

## Non-goals

Dark mode, custom fonts, SVG, NativeWind and Tamagui. Any of these needs a dependency announced to the team first. Reanimated and Gesture Handler are installed and are the motion tools (see Motion); a second animation library (Lottie, Moti, Skia) is a non-goal too. Pixel-matching the reference apps is also out of scope: they're inspiration only.

## Approaches considered

- **A: Plain `StyleSheet` with tokens, components and baked images (chosen).** No new dependencies and no Babel or Metro changes. Teammates' code keeps working.
- **B: A + `react-native-svg` and `expo-linear-gradient`.** Vector logo and live gradients, but two new dependencies and a native rebuild mid-hackathon. Revisit after the demo.
- **C: NativeWind.** v4 changes Babel for every JSX file and can clash with the Reanimated/worklets plugin. v5 avoids that but is a pre-release. Neither lists Expo SDK 58 as supported. Rejected by Máté.

## Left to the builder

- Exact dot sizes and the hero height per screen (about 330–345 pt).
- Press and opacity feedback on buttons and rows.
- How `Screen` handles the keyboard on forms.

## Issue updates once approved

- **#11:** tokens point to `lib/theme.ts` and this doc. The tab bar is the floating black pill.
- **#12:** the learning state uses `ScoreBar` for day *n* of 7.
- **#13:** "score ring" becomes `BigNumber` with `ScoreBar`.
- **#19:** tick off the decided parts (logo, colours, type, voice). Remaining: the component build and assets.
