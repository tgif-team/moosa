# moosa

**Moosa connects your spending with your everyday life, and an AI companion helps you make more conscious money decisions, guilt-free.**

Built for the AI Builders Hackathon by Startup Hungary and Myner.

Your bank app tells you what you spent. Moosa tells you why: a late-night delivery on a deadline night, a coffee run after a long day of lectures. It reads your purchases next to your calendar and workouts, gives you one daily score with the reasons behind it, speaks up before the moments you usually regret, and pauses you at checkout with one goal-aware question.

## What it does

- **Goals in your own words.** Pick a chip or type "less food delivery, 10 000 Ft a week"; Moosa drafts the goal. ([MVP.md](docs/MVP.md))
- **A daily score with reasons.** 0–100, scored against your own baseline after a short learning period, with signed line items you can tap into. Code decides the points, the AI never sets them. ([SCORE.md](docs/SCORE.md))
- **Your purchases with context.** From your bank through open banking (Enable Banking), a statement import, or the built-in Moosa Test Bank. Each purchase sits next to your day: how busy it was, whether you trained, when you last ate. ([DATA_SOURCES.md](docs/DATA_SOURCES.md))
- **Moosa speaks up.** It learns your patterns and nudges before the usual window, at most twice a day, live on Today and by push. Ask Moosa anything about your money in chat. ([NOTIFICATIONS.md](docs/NOTIFICATIONS.md))
- **Pause.** The MoosPause Chrome extension puts a breath, a goal-aware question and one sentence of "why" in front of an online checkout. It never blocks a purchase. ([apps/extension](apps/extension/README.md))

## Realtime-first

Moosa doesn't wait for you to pull to refresh. Every user has an inbox room on [dotwire](https://github.com/pasztor-mark/dotwire), our self-hosted realtime messaging service:

- Moosa's lines and nudges arrive in the room the moment the server writes them.
- Anything that changes your data (a bank sync, a statement import, a new purchase, an answered question, a recategorised shop) drops a refresh signal into the same room, and the phone refetches Today and the feed on the spot.
- Ask Moosa and the goal chat are dotwire rooms too: one room per conversation, streamed both ways.

dotwire runs in our own stack next to the API and Postgres (see [compose.yaml](compose.yaml)), so realtime traffic never goes through a third-party pub/sub service.

## EU data residency

Everything Moosa stores lives on our own server in the EU: the API, both Postgres databases and dotwire. The AI and banking services we call are European too:

| Service | What it gets | Where |
| --- | --- | --- |
| Our server (API, Postgres, dotwire) | Everything Moosa stores | EU |
| [Mistral](https://mistral.ai) | Goal text, score summaries, and purchase details only if you turn that on | France |
| [berget.ai](https://berget.ai) (Clef decision model) | Context for nudge decisions, and how demanding your day was (from your calendar, never event titles) to decide whether a hard day explains a purchase | Sweden |
| [Enable Banking](https://enablebanking.com) | The bank connection | Finland |
| [Frankfurter](https://frankfurter.dev) (ECB rates) | Currency codes only | EU |
| [OpenStreetMap Overpass](https://overpass-api.de) | A shop's coordinates, to list places near it; never your position | Germany, France as backup |
| [Expo push service](https://docs.expo.dev/push-notifications/overview/) | The text of Moosa's push notifications and your device's push token, passed on to Apple or Google | US |

Every AI call is optional: without a key, fixed rules take over. What each service receives, what we store and how account deletion works is spelled out in [CONSENT.md](docs/CONSENT.md); the legal side is in [BUSINESS.md](docs/BUSINESS.md).

## How it's built

| Part | Stack |
| --- | --- |
| [apps/mobile](apps/mobile) | Expo (React Native), Expo Router, TanStack Query, Reanimated |
| [apps/api](apps/api) | Hono on Node, Better Auth, zod |
| [apps/extension](apps/extension) | MoosPause, a Chrome extension |
| [packages/db](packages/db) | Drizzle schema for Postgres |
| [packages/shared](packages/shared) | zod schemas shared by the API, the app and the extension |
| Realtime | dotwire, with NATS and TimescaleDB |

## Run it locally

Requirements: Node 24.8.0 or newer (`.nvmrc`; the API signs with SLH-DSA keys, which older Node can't generate or load), pnpm, Docker, and Xcode or Android Studio for the app.

```sh
pnpm install
cp .env.example .env   # fill in the values; MISTRAL_API_KEY, DECISION_API_KEY and EB_* are optional
pnpm db:up             # Postgres, dotwire, NATS
pnpm db:push           # create the tables
pnpm db:seed           # the demo persona
pnpm dev               # API on :3001 and the Expo dev server
```

Checks: `pnpm test`, `pnpm typecheck`, `pnpm lint`. The extension builds with `pnpm --filter @moosa/extension build`; see [its README](apps/extension/README.md) for loading it in Chrome.

## Docs

| Doc | What's in it |
| --- | --- |
| [MVP.md](docs/MVP.md) | Scope and locked decisions |
| [PRD.md](docs/PRD.md) | Product background |
| [SCORE.md](docs/SCORE.md) | How the daily score works |
| [DESIGN.md](docs/DESIGN.md) | Visual design and components |
| [DEMO.md](docs/DEMO.md) · [PITCH.md](docs/PITCH.md) | The demo script and the pitch |
| [BUSINESS.md](docs/BUSINESS.md) | Market, business model, legal |
| [CONSENT.md](docs/CONSENT.md) | What we collect, who gets it, deletion |
| [FEATURES_LATER.md](docs/FEATURES_LATER.md) | Everything after the MVP |

Tasks live in the [MVP milestone](https://github.com/tgif-team/moosa/milestone/1).

## Team

| Who | GitHub | Good at |
| --- | --- | --- |
| **Márk Pásztor** | @pasztor-mark | Hard engineering and coding, infrastructure, React, API and connection logic; mobile, AI and real-time |
| **Máté Auer** | @auermatew | Frontend, UI, UX and product design |
| **Márton Kertai** | @kertaimarton | Business development, legal, and anything AI can do without software domain knowledge |
| **Péter Péntek** | @peterpentek | UX/UI, product decisions, business cases, viability, product-market fit |

Every issue title ends with a recommended person, for example `Goals API: ... [rec: Márk]`. It is a suggestion based on the table above; anyone can still claim any issue.
