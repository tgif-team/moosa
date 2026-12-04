# The Moosa score

How the daily money score works. This is the design for issues #9 (engine) and #10 (daily review). It replaces PRD §7.5 where they differ.

**In one line:** every morning you get a 0–100 score for yesterday, measured against your own normal, with the reasons shown, and it keeps adapting as Moosa learns you.

## Principles (and where they come from)

| Principle | Seen at |
|---|---|
| Compare you with your own baseline, never with other people | WHOOP, Oura, Garmin, Fitbit, Apple |
| A short window against a longer one (7 days vs 28, growing to 90) | Garmin HRV status, Fitbit and Apple load |
| No score until there is enough data; say so honestly | WHOOP (4 days greyed), Fitbit and Apple (7 nights), Oura (2 weeks), Garmin (3 weeks) |
| A few named contributors you can tap, so the number explains itself | Oura contributors, Garmin Training Readiness |
| One lead signal; the others matter most when they disagree with it | WHOOP (HRV leads Recovery) |
| A typical day lands in yellow; green is earned | WHOOP (member average about 58%) |
| Low scores are information with causes and one next step | WHOOP, Garmin wording |
| Judge spending against your own usual, not against income | Copilot, Pocket Clear |
| Spending less than usual is neutral, not a reward (no gaming by not spending) | Known failure mode of finance scores |
| Planned exceptions (a trip, a birthday) are not punished | Oura Rest Mode |
| Only mention events and purchases that are really in the data | Garmin's invented-event complaints |

Research notes with sources are in the session reports; none of these companies publish exact formulas, so the numbers below are our own choices.

## The score

Four contributors, each 0–100, each shown as a bar with a one-line reason.

| Contributor | Weight | What it measures | Compared with |
|---|---|---|---|
| **Goals** (lead) | 40% | Pace toward each active goal for the week or month; swaps followed; purchases inside a goal's "avoid" | The goal you set |
| **Spending rhythm** | 25% | Yesterday's flexible spending (rent and fixed bills excluded) | Your own usual for that weekday |
| **Conscious choices** | 20% | Pause reflections (leaving it, or continuing with a reason), purchases you marked as planned, late-night impulse buys | Your own recent habits |
| **Day fit** | 15% | How spending held up given the day you had (long day, deadline, training) | Your own pattern on similar days |

Rules that keep it fair:

- **Spending rhythm has a dead zone.** Within ±20% of your usual is neutral. Above it lowers the bar gradually. Below it never scores higher than "a little better than usual".
- **A contributor with no data that day is left out** and its weight is shared among the others. A day with nothing relevant scores as a typical day, not a perfect one.
- **Planned exceptions.** A calendar event that explains spending (trip, birthday, night out you planned) raises that day's expected spend.
- **A conscious choice softens an off-goal purchase.** Continuing after a Pause with a written reason costs half as much as the same purchase made on impulse. Leaving it is a clear plus.
- **Personal calibration.** The weighted result is shifted so that your own typical day over the last 28 days lands at 60. As your habits improve, your baseline moves with you, so the same day scores lower later: the score keeps asking a little more, the way strain does as you get fitter.

## Tiers

| Score | Colour | Label | Wording |
|---|---|---|---|
| 67–100 | Green | In rhythm | What went well, so it can be repeated |
| 40–66 | Yellow | Steady | A normal day; one thing that would lift it |
| 0–39 | Red | Off rhythm | The likely causes, and one small step. Information, never a verdict |

## Learning period

| Stage | When | What you see |
|---|---|---|
| Learning | Until 7 days with data and at least 10 purchases | No score. "Learning you, day 3 of 7", what Moosa has noticed so far, a 20-second daily check-in |
| Early | Day 8 to day 27 | A score marked "early", because the baseline is still forming |
| Full | From day 28 | The full score; the baseline window keeps rolling and grows to 90 days |

Missing days do not count toward the learning days. The demo persona has six weeks of history, so it is in the Full stage.

**Head start.** A user who imports their spending history (bank CSV) during onboarding does not wait: imported days count as learning days, and four weeks or more of history starts them in the Full stage. Connecting a calendar and listing regular activities gives the day context from the start.

## Daily review (issue #10)

One response for the Today screen:

1. **Score, tier and stage.**
2. **Contributors** with their reasons, each linked to the purchases behind it.
3. **Insight**: one or two sentences on what shaped the day, plus one small "try tomorrow".
4. **Goal check-in**: for each weekly or monthly goal, where you are against an even pace, and how yesterday moved it ("yesterday used 22% of this week's delivery room").
5. **Today's room**: what is left of the goal for the period divided by the days left. The morning number to act on.

## Where AI does the work

| Job | How |
|---|---|
| The numbers | Plain, tested maths. Every point can be explained, and the demo cannot hallucinate a score |
| Deciding what counts toward a goal ("junk food", "things I don't need") | AI reads the purchase and the goal's own words |
| Spotting planned exceptions from calendar titles | AI |
| The insight and the "try tomorrow" | AI, written only from the computed breakdown |
| Linking habits to the score ("on gym days you score 9 points higher") | Statistics over your history, shown only after at least 5 days with and 5 days without the habit, worded as "tends to", never as cause. Later feature |

## What check-ins do

Your daily check-in (mood, how the day was) does not move the score directly; it is context for the insight and for the habit links. The exception is marking a purchase as planned, which counts under Conscious choices.

## Needs from other lanes

- **Shared contract (`packages/shared/src/score.ts`), additive:** stage (`learning | early | full`), learning progress, tier, the four contributors with value and reason, goal check-ins, today's room. Needs Márk's OK before it changes.
- **Today screen (#13):** learning state, four contributor bars, goal check-in, today's room.
- **Seed (#3):** fixed costs marked as such; at least 28 days so the persona is past the learning period.

## Later

Monday weekly report against your 3-week averages, a slower 14-day trend label that one bad day cannot move, habit links, and a monthly review.
