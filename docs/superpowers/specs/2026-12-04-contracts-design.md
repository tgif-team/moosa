# Contracts design (issue #1)

- Work: zod schemas and inferred types for transaction, context snapshot, goal, daily score and purchase check in `@moosa/shared`, so every lane builds against the same shapes tonight.
- Scope: new files in `packages/shared/src/` plus re-export lines in `index.ts`. No API, DB, mobile or extension code. `chat.ts` and `post.ts` stay untouched.
- Locked decisions (team-agreed via Márk):
  - Schemas describe **wire shapes** (JSON-safe), not DB rows. DB/API convert at the edge.
  - Money is `{ amount, currency }`; `amount` is a decimal string, never an integer or float. Multi-currency; conversion via Frankfurter in the API.
  - IDs are GUID-shaped strings (`z.guid()`). Times are ISO UTC; dates are `YYYY-MM-DD`.
  - Goals and scoring are **free text**, judged by a light decision model (Clef Flash) instead of fixed rules. Goals keep three types.
  - Category is a free string, normalized, with exported presets as guidance.
  - Approach A: one file per feature, plain zod, goal as a discriminated union, full + `create*` variants.
- Open assumptions:
  - Clef Flash adds a second LLM provider next to Mistral (MVP.md decision 4). Team must agree; does not change these shapes.
  - Score `date` is the user's local day (Europe/Budapest for the persona). Who computes the local day is left to #9/#10.

## Intent and constraints

Lane 0 blocks every other lane (MVP.md). Success: schemas exported from `@moosa/shared`, `pnpm typecheck` passes, all four teammates have reviewed the shapes on #1. Constraints: zod 4.6.7 (already a dependency, no new deps), follow the repo's naming (`createPostSchema` / `CreatePost`), one file per feature (CLAUDE.md). Schemas that an LLM fills in must stay convertible with `z.toJSONSchema` (no `.transform`).

Approaches considered:

| Approach | Trade-off | Decision |
| --- | --- | --- |
| A. One file per feature, plain zod | Six small files; each lane touches only its own, merges stay clean | **Chosen** |
| B. Single `contracts.ts` | Easy to read at once; breaks the repo's one-file-per-feature rule and every tweak conflicts | Rejected |
| C. OpenAPI-first (`@hono/zod-openapi`) | Typed client for the extension; new dependency and rewrites route declarations | Rejected for tonight |

## Proposed design

Naming: each entity has `xSchema` + type `X` (full, with `id`) and, where something is created, `createXSchema` + `CreateX` (no `id`). Every file imports helpers from `common.ts`.

### `common.ts`

| Export | Definition |
| --- | --- |
| `idSchema` | `z.guid()` |
| `dateTimeSchema` | `z.iso.datetime()`, UTC with `Z` only (offsets are rejected) |
| `dateSchema` | `z.iso.date()` (`YYYY-MM-DD`) |
| `currencySchema` | `z.string().regex(/^[A-Z]{3}$/)` (ISO 4217) |
| `decimalSchema` | `z.string().regex(/^\d+(\.\d+)?$/)`, non-negative decimal string, e.g. `"3490.00"` |
| `moneySchema` / `Money` | `{ amount: decimalSchema, currency: currencySchema }` |

### `transaction.ts`

- `CATEGORY_PRESETS` (`as const`): `fast_food, delivery, restaurant, groceries, coffee, bars, transport, shopping, entertainment, fitness, other`.
- `Category` type: `(typeof CATEGORY_PRESETS)[number] | (string & {})` (autocompletes presets, accepts any string).
- `categorySchema`: `z.string().trim().toLowerCase().overwrite(s => s.replace(/\s+/g, "_")).min(1)`. `.overwrite` keeps it JSON-schema representable.
- `transactionSourceSchema`: `"seed" | "injected" | "notification" | "manual"`.
- `transactionSchema`:

| Field | Type |
| --- | --- |
| `id` | `idSchema` |
| `money` | `moneySchema` (original amount and currency, never converted) |
| `merchantRaw` | string, min 1 (bank string, e.g. `"BK 0423 BUDAPEST"`) |
| `merchantName` | string, nullable (null until cleanup) |
| `category` | `categorySchema`, nullable (null until cleanup) |
| `occurredAt` | `dateTimeSchema` |
| `source` | `transactionSourceSchema` |

- `createTransactionSchema` = `transactionSchema.omit({ id: true })`.

### `context.ts`

- `contextSnapshotSchema` (one per transaction):

| Field | Type |
| --- | --- |
| `transactionId` | `idSchema` |
| `hoursBooked` | number, ≥ 0 (calendar hours that day) |
| `lastEventEnd` | `dateTimeSchema`, nullable (no events that day) |
| `workoutToday` | boolean |
| `hoursSinceLastFoodPurchase` | number ≥ 0, nullable (none yet) |
| `deadlineWithin48h` | boolean (added beyond the issue; demo pattern 2 and the "deadline night" score line need it) |
| `timeOfDay` | `"morning" \| "afternoon" \| "evening" \| "night"` |
| `weekday` | `"mon" \| "tue" \| "wed" \| "thu" \| "fri" \| "sat" \| "sun"` |
| `locationType` | `"campus" \| "home" \| "gym" \| "other"` |

Hour boundaries for `timeOfDay` are left to #5.

### `goal.ts`

Shared: `type` discriminator and `originalWords` (string, min 1). All other fields are free text the decision model reads.

| Type | Fields |
| --- | --- |
| `limit` | `subject` (string, e.g. "fast food"), `cap` (`moneySchema`), `period` (`"day" \| "week" \| "month"`) |
| `swap` | `situation`, `avoid`, `prefer` (strings) |
| `save_toward` | `target` (`moneySchema`), `by` (`dateSchema`) |

- `createGoalSchema` = `z.discriminatedUnion("type", [limit, swap, saveToward])` without `id`.
- `goalSchema` = same union with each variant `.extend({ id: idSchema })`.
- `goalInputSchema` = `{ text: string, min 1, max 1000 }` (what the user typed, for #8).
- `goalDraftsSchema` = `{ goals: createGoalSchema[] }`, 1–3 items (LLM output for #7/#8).

### `score.ts`

- `scoreContributorSchema`: `points` (int, signed), `label` (string), `transactionId` (`idSchema`, nullable). Nullable rather than optional because the decision model fills it.
- `dailyScoreSchema`: `date` (`dateSchema`, user's local day), `score` (int 0–100), `contributors` (array), `insight` (string).

Score and points stay integers: they are points, not money.

### `purchase-check.ts`

- `purchaseCheckRequestSchema`: `site` (string, hostname), `pageTitle` (string), `items` (array of `{ name: string, price: moneySchema nullable }`, min 1), `total` (`moneySchema`, nullable).
- `purchaseCheckResponseSchema`: `checkId` (`idSchema`, added beyond the issue so a reflection can point at its check), `alignment` (`"aligned" | "neutral" | "off_goal"`), `question` (string), `goalWords` (string, nullable).
- `reflectionSchema`: `checkId` (`idSchema`), `reason` (string, min 1, max 500), `decision` (`"continued" | "left"`).

### `index.ts`

Add `export * from "./common"`, `"./transaction"`, `"./context"`, `"./goal"`, `"./score"`, `"./purchase-check"`.

## Design validation

Inspected: `packages/shared/src/{index,chat,post}.ts`, `packages/shared/package.json` (zod `^4.6.7`, installed 4.6.7), `apps/api/src/routes/posts.ts` (request validation via `zValidator("json", schema)`), `apps/api/src/app.ts` (`AppType`), `apps/mobile/lib/api.ts` (mobile gets response types from `hc<AppType>`, not from shared), issue #1 and #2 bodies, `docs/MVP.md`, `docs/PRD.md`. `apps/extension` does not exist yet.

Ran in `packages/shared` with zod 4.6.7 (observed):

- `z.guid()` accepts `00000000-0000-0000-0000-000000000001`; `z.uuid()` rejects it.
- `z.iso.datetime()` accepts `2026-12-04T20:00:00Z` and `...00.123Z`, rejects `+01:00` offsets.
- `z.iso.date()` accepts `2026-12-04`, rejects `2026-13-04`.
- The category chain turns `"  Fast Food "` into `"fast_food"` and `z.toJSONSchema` succeeds; a `.transform` version throws "Transforms cannot be represented in JSON Schema".
- A discriminated union converts to JSON Schema `oneOf`; a union of `.extend({ id })` variants parses correctly.
- Baseline `pnpm typecheck` passes on `main` before any change.

Not verified: how well Clef Flash or Mistral fill a `oneOf` goal schema; the proposed files themselves (they don't exist yet).

## Interaction and verification handoff

| Surface / source symbol | Current expectation | Intended behavior / contract | Consumer updates | Check and expected result | Evidence / still unverified |
| --- | --- | --- | --- | --- | --- |
| `packages/shared/src/index.ts` | Re-exports `chat`, `post` | Also re-exports the six new files | None; existing imports (`createPostSchema`, `createDmSchema`, `LOBBY_ROOM_ID`) unchanged | `pnpm typecheck` passes | Baseline passes |
| `transactionSchema`, `createTransactionSchema` → #2 DB, #3 seed, #4 API | No transaction shape exists | DB columns mirror field names (`money` → `amount` numeric + `currency`); API returns wire shape | #4 returns values typed as `Transaction` (e.g. `satisfies Transaction[]`) so `hc<AppType>` gives mobile the same shape; DB `Date` → `toISOString()` | Parse a seed row: `"3490.00"`/`"HUF"` ok, `3490` (number) rejected, `"huf"` rejected | DB numeric precision/scale left to #2 |
| `categorySchema`, `CATEGORY_PRESETS` → seed, merchant cleanup prompt, mobile chips | n/a | Any non-empty string; normalized to lowercase snake case | Prompt lists the presets; mobile maps presets to icons with a generic fallback | `"Fast Food"` → `"fast_food"`; `""` rejected; `z.toJSONSchema(categorySchema)` succeeds | Observed in probe |
| `contextSnapshotSchema` → #5 builder, #14 detail chips | n/a | One snapshot per transaction, nullable where unknown | #5 fills `deadlineWithin48h` and chooses `timeOfDay` hours | Parse snapshot with `lastEventEnd: null` ok; with `"+01:00"` time rejected | |
| `createGoalSchema`, `goalDraftsSchema`, `goalInputSchema` → #7 LLM client, #8 goals API, #12 onboarding | n/a | LLM returns 1–3 drafts; API adds `id`; edits send a full `Goal` | #7 passes `z.toJSONSchema(goalDraftsSchema)` as output schema; may flatten internally if a model struggles with `oneOf` | 0 or 4 goals rejected; `limit` without `cap` rejected; JSON schema conversion succeeds | Model reliability on `oneOf` unverified |
| `dailyScoreSchema` → #9 engine, #10 review API, #13 Today screen | n/a | `score` int 0–100, signed integer points, nullable `transactionId` | #9/#10 decide local-day computation | `score: 101` rejected; `points: -8` ok; `transactionId: null` ok | |
| `purchaseCheck*Schema`, `reflectionSchema` → #15 API, #16 extension | n/a | Request validated with `zValidator`; response carries `checkId`; reflection references it | Extension imports types from `@moosa/shared` (no Hono RPC there) | Request with empty `items` rejected; reflection with unknown `decision` rejected | Extension package not created yet |
| `chat.ts`, `post.ts` | Used by `routes/chat.ts`, `routes/posts.ts`, mobile `index.tsx` | Unchanged | None | Typecheck passes | |
