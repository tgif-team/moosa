# Moosa design system

Status: approved by Máté, 4 Dec. Issue: #19. Applies to: `apps/mobile`, MoosPause styling

## Why

Moosa's pitch is "money that fits your day, no guilt". The look has to feel calm and premium, not like a banking dashboard or a red-alert budget app. Judges see the Today screen first, so the score has to be the hero moment and still read well on a projector. Everything else should be light and easy to scan.

## Decisions

- **Layout D, "night hero + light body".** Each main screen opens with a dark indigo hero: radial violet and indigo glows, a hint of peach, and grain. The hero is drawn in code, not baked: overlapping gradients on an ink-to-night base with a repeating grain tile, so it has no seams and keeps its shape at any height. The hero holds one dominant number. Below it, a light grey page with white rounded cards. A black pill tab bar floats at the bottom.
- **Logo: Spark M.** A sharp, uneven zigzag M, half lightning bolt and half spending chart, drawn from Máté's sketch. It's white on dark and ink on light. The app icon is a white Spark M on a violet-to-ink gradient. The wordmark is the Spark M followed by calm geometric "oosa".
- **Score display.** The score is a big bold number with the unit in grey ("72 /100"), with a gradient bar under it (`ScoreBar`). The fill runs deep violet to lilac. It is an indicator, so there is no slider thumb. No ring and no dot rows.
- **Styling: plain React Native `StyleSheet`.** No NativeWind and no Tamagui. Styles come from one shared place, and each screen's own styling stays minimal (see Architecture).
- **Font: the system font** (SF Pro on iOS). No custom font, so no new dependency.

## Colours

| Token | Hex | Use |
|---|---|---|
| `ink` | `#070A18` | Hero base, splash background |
| `night` | `#15133F` | Where the hero's base gradient ends: ink lifted toward violet |
| `violet` | `#6E5BFF` | Hero glow, accents, active dots |
| `violetDeep` | `#3A2FB0` | Icon gradient, Android icon background |
| `indigo` | `#2F45E0` | Hero lower glow |
| `lilac` | `#C9BDFF` | Highlight cards, avatar |
| `peach` | `#FFD2B8` | Warm glow, highlight card end |
| `ice` | `#A8E9F4` | Rare cool accent |
| `bg` | `#F3F2F7` | Page background below the hero |
| `surface` | `#FFFFFF` | Cards, list rows |
| `surfaceAlt` | `#E9E7F0` | Wide or secondary cards |
| `line` | `#DAD6E6` | Dividers, empty bars and dots |
| `text` | `#0B0A1A` | Main text, primary button |
| `textMuted` | `#6B6780` | Labels, secondary text |
| `textFaint` | `#A6A3B3` | Units ("Ft", "/100"), decimals |
| `onDark` / `onDarkMuted` | `#FFFFFF` / `rgba(255,255,255,0.6)` | Text on the hero |

**Score tiers** (the team decided these in #12): 67–100 good, 40–66 okay, 0–39 low. Each tier has **its own gradient in the violet family** (Máté's call, 5 Dec), not traffic-light green, amber and red, and never pastel. The words carry the meaning; the gradient is a subtle second cue.

| Tier | Label | Gradient (left → right) | White-text contrast |
|---|---|---|---|
| good | "on track", "good choice" | `#3D3BD4` → `#1F7F99` (indigo → deep teal) | 7.6 / 4.6 |
| okay | "mindful" | `#6633D1` → `#9E3494` (violet → plum) | 7.1 / 6.2 |
| low | "heavier day" | `#8A2A66` → `#B8432C` (berry → rust) | 8.1 / 5.4 |
| (none) | learning progress | `#5B47F0` → `#C9BDFF` (brand violet → lilac) | bar only, no text |

The gradients fill tier `Tag`s (white text) and the `ScoreBar` fill. They're baked PNGs from `assets/source/bar-*.svg`, and `tierLabel()` in `lib/display.ts` gives the words.

| Token | Hex | Use |
|---|---|---|
| `danger` | `#C03A26` | Form errors only. The one colour outside the brand family |
| `onDarkFaint` / `onDarkTrack` / `onDarkLine` / `onLightTrack` | white at 45% / 12% / 25% / 70% | Faint units on the hero, slider and tab tracks |

## Type

All type uses the system font. Sizes are in points, and letter spacing is in points because React Native doesn't take `em`.

| Style | Size / weight | Letter spacing | Use |
|---|---|---|---|
| `hero` | 76 / 600 | −3 | The one big number (bold, Máté's call 5 Dec) |
| `heroUnit` | 26 / 500, `textFaint` | −0.5 | "/100", "Ft" next to the hero number |
| `stat` | 19 / 600 | −0.4 | Hero sub-stats ("7 450 Ft") |
| `title` | 18 / 600 | −0.2 | Screen titles |
| `body` | 14 / 400 | 0 | Insight sentence, card copy |
| `amount` | 15 / 500 | 0 | List-row amounts |
| `label` | 11 / 500, `textMuted` | 0 | Card labels, row subtitles |
| `caption` | 10 / 600, uppercase | 0.6 | Tags, tiny meta |

## Spacing and shape

- Spacing scale: 4, 8, 12, 16, 20, 24, 32, 48. Screen side padding is 18; the gap between list rows is 6.
- Radii: `sm` 10, `md` 18 (cards, rows), `lg` 30 (bottom of the hero), `pill` 999 (buttons, tabs, tags).
- No shadows on cards; separation comes from white on `bg`. Only the floating tab bar gets a soft shadow.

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
| `Hero` | Gradients drawn with React Native's `backgroundImage` (no library) plus the `grain.png` tile, rounded bottom, `onDark` text |
| `BigNumber` | Value plus faint unit (`72` `/100`, `26 550` `Ft`) |
| `ScoreBar` | Gradient bar: an 8pt track, fill up to `value` (0–1) in the tier gradient (`tone`), or brand violet to lilac without one. A read-only indicator with no thumb, so it never looks draggable. Used for the score (`scoreFraction`) and the learning period (`learningFraction`, day *n* of 7) |
| `Card` | White, radius `md`; `variant="alt"` for `surfaceAlt`, `variant="highlight"` for the lilac-to-peach image |
| `ListRow` | Label, amount with faint "Ft", and a trailing `Tag` or chevron |
| `Tag` | Pill. `tone` gives a tier gradient with white text; without a tone it's `solid` (white on ink, the default) or `soft` (ink on light grey) |
| `Button` | `primary` black pill, `secondary` white pill, `ghost` text |
| `PillTabs` | Segmented Today / Week / Month switcher |
| `TabBar` | Floating black pill passed to expo-router `Tabs` (`tabBar` prop); the active tab is a white pill with ink text |
| `TextField` | White field, radius `md`, label above |
| `Loading`, `Empty`, `ErrorState` | One line of friendly copy plus an optional action |
| `Logo` | Spark M image, `variant="mark" \| "wordmark"`, `onDark` for the white version |

## Images (baked, no SVG)

React Native can't draw the zigzag without a library, so these are PNGs rendered from the HTML mockups. (The hero's glows are the exception: React Native draws gradients itself, so the hero is code.) Each lives in `apps/mobile/assets/images/` at @2x and @3x:

- `grain.png`: a small film-grain tile, repeated over the hero (written by `assets/source/grain.py`).
- `card-highlight.png`: the lilac-to-peach card fill.
- `logo-mark.png` / `logo-mark-ink.png`, `logo-wordmark.png` / `logo-wordmark-ink.png`, `bar-gradient.png`.
- Replacements for `icon.png` (1024²), `splash-icon.png` and the three `android-icon-*.png` files.

In `app.json`: the splash `backgroundColor` and Android adaptive icon `backgroundColor` become `#070A18` and `#3A2FB0`. `userInterfaceStyle` becomes `"light"`, since there's no dark theme yet.

## States

- **Learning period** (no score yet): the hero shows "Learning you" with the day ("day 2 of 7"), and `ScoreBar` shows the learning progress, with one small task for today under it. Never a fake number.
- **Neutral day:** the "mindful" label and a calm insight. It must not look bad.
- **Loading:** the hero keeps its glow while the number area shows a soft placeholder. No spinners on the hero.

## Voice

- English, short sentences, second person. Say "you could", never "you should".
- No guilt words: avoid fail, bad, overspent, warning. Say "mindful", "heavier day", "late order".
- Amounts are formatted as `4 200 Ft`, with a non-breaking space for thousands and the unit after.
- **Never use middle dots** (`·`) or dot bullets (`●`) as separators or markers. Use a comma, a line break or layout: "Bistro Fresh, after gym".
- The insight is one line, then the reason: "Calm day. You picked a proper meal after the gym."

## MoosPause (Chrome extension)

MoosPause reuses the hex values above (copied, not imported): the ink overlay, a white card with radius 18, the black pill primary button and the Spark M mark. It uses the same voice rules.

## Non-goals

Dark mode, custom fonts, SVG, animation libraries, NativeWind and Tamagui. Any of these needs a dependency announced to the team first. Pixel-matching the reference apps is also out of scope: they're inspiration only.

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
