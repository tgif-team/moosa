# LLM client design (issue #7)

- Work: one function, `generateStructured`, that every text-generating AI call in the API goes through. It asks Mistral for JSON that matches a zod schema, validates it, retries once, and otherwise returns a caller-supplied fallback. With no `MISTRAL_API_KEY` it returns the fallback without touching the network, so other lanes are never blocked.
- Scope: new `apps/api/src/lib/llm.ts`, new `apps/api/src/lib/tone.ts`, new `apps/api/test/llm.test.ts`, `zod` added to `apps/api/package.json`, `MISTRAL_API_KEY` added to `.env.example` and `compose.prod.yaml`. No routes, no shared schema changes, no mobile code.
- Locked decisions (Márk, 4 Dec):
  - Fallback is passed by each caller (`fallback: T`), so demo mocks look real and stay in the owning lane's files. A schema-generated mock would show `"string"` on screen; a central mock file would make lane B a bottleneck.
  - Return plain `T`. Fallback use is logged with `console.warn`, not returned. Mocks are disclosed in the demo script (#18), not live in the UI.
  - Caller sends `task` (instruction) + `input` (JSON object), not a free prompt, so §9.2 structured summaries are the default shape.
  - Shared tone rules are always the system message; callers cannot turn them off.
  - Mistral custom structured output (`response_format.type = "json_schema"`, `strict: true`) with the zod schema converted to JSON Schema. Zod validates every reply anyway.
  - Model `mistral-small-latest`, one hard-coded constant. Speed over prose quality; switching is a one-line change.
  - One 10 s budget per call, shared by both attempts. No per-caller timeout option.
  - Plain `fetch` to the REST API. No SDK, no Vercel AI SDK.
  - Decision models (Jev via OpenRouter) are out of scope here; they belong to #9 and similar yes/no judgements.
- Open assumptions:
  - ~~Mistral strict mode accepts `schema.toJSONSchema()` output~~ Resolved 4 Dec with Márk's key: `goalDraftsSchema` (with `$schema`, `oneOf`, `pattern`, `format`) and `dailyScoreSchema` both accepted, replies passed zod. No schema stripping needed.
  - Latency is usually 0.6–2 s, but one call stalled past 10 s right after the plan was activated. The 10 s budget + fallback covers this; whether stalls recur during the demo is unknown.
  - `temperature: 0` is not fully repeatable: the same goal text gave a `swap` once and a `limit` once. Fine for this client; #8 should not rely on identical output.

## Intent and constraints

Goal from the issue: one place every AI call goes through. Acceptance (issue #7):

- Works with a real key and with no key.
- Invalid model output never reaches the caller.
- Timeout and error return a usable fallback.

Constraints:

- MVP decision 4: Mistral is the provider, every AI call has a mock fallback so no lane is blocked.
- PRD §9.2: only minimal, structured summaries go to the model. No raw calendar titles, exact coordinates or bank names.
- PRD §5 / FEATURES_LATER L5: one friendly voice, no shame, no diet talk, the user decides.
- Hackathon rules (CLAUDE.md): smallest thing that works, touch few files, announce new dependencies.
- Márk has no Mistral key yet. Everything except the real-key step must be buildable and testable without one.

Consumers that will call it (none exist yet): #8 goals API (`goalDraftsSchema`), #10 daily review (insight text, likely part of `dailyScoreSchema` or a small object), #15 MoosPause API (checkout question).

### Approaches

1. **Plain `fetch` to `https://api.mistral.ai/v1/chat/completions` (chosen).** No new third-party dependency, about 60 lines, timeout/retry/fallback exactly as decided. Node 26 has `fetch`, `AbortSignal.timeout` and `AbortSignal.any`.
2. Official `@mistralai/mistralai` SDK. Typed and takes zod directly, but a new dependency to announce, and its own retry/timeout behavior overlaps with ours.
3. Vercel AI SDK (`ai` + `@ai-sdk/mistral`) `generateObject`. Built-in validation and retry and provider swapping, but two dependencies and an abstraction for one provider; fallback is still ours.

Márk picked 1: simplest.

## Proposed design

### `apps/api/src/lib/tone.ts`

```ts
export const TONE_RULES: string
```

One exported string, the shared system prompt. Content (wording is the builder's call, these points are fixed):

- You are Moosa, a friendly money companion.
- Warm, short, specific. Never shame, guilt or lecture.
- No diet, weight, body or health-judgement talk, even when food is involved. Do not call choices "healthy" or "unhealthy".
- The user decides. Suggest, never forbid or block.
- Use only facts present in the input. Do not invent facts about the user's past (spending, merchants, events). Suggested amounts are fine when the task asks for a suggestion (e.g. a goal cap), and are presented as editable suggestions.

Why the last rule is worded this way (Claude's call, after the builder check): #8 must turn "spend less on delivery" into a `limit` goal with a `cap` (PRD demo: delivery ≤ 10,000 Ft / week) even when the user gave no number. A flat "never invent numbers" would contradict `goalDraftsSchema`.

### `apps/api/src/lib/llm.ts`

```ts
import type { ZodType } from "zod";

export async function generateStructured<T>(opts: {
  task: string;
  input: Record<string, unknown>;
  schema: ZodType<T>;
  fallback: T;
}): Promise<T>
```

Constants in the file: `MODEL = "mistral-small-latest"`, `URL = "https://api.mistral.ai/v1/chat/completions"`, `BUDGET_MS = 10_000`.

Flow:

1. `const key = process.env.MISTRAL_API_KEY` read at call time (tests toggle it). Empty or unset: `console.warn("[llm] fallback: no MISTRAL_API_KEY")`, return `fallback`. No network call.
2. `signal = AbortSignal.timeout(BUDGET_MS)`, created once and shared by both attempts.
3. Messages: `system` = `TONE_RULES + "\n\n" + task`; `user` = `JSON.stringify(input)`.
4. Request body:
   ```json
   {
     "model": "mistral-small-latest",
     "temperature": 0,
     "messages": [...],
     "response_format": {
       "type": "json_schema",
       "json_schema": { "name": "output", "schema": <schema.toJSONSchema()>, "strict": true }
     }
   }
   ```
   Headers: `Authorization: Bearer <key>`, `Content-Type: application/json`.
5. Attempt outcomes:
   | Outcome | Next |
   | --- | --- |
   | 2xx, `choices[0].message.content` parses as JSON and `schema.safeParse` succeeds | return `data` |
   | 2xx but content missing, not JSON, or fails `safeParse` | retry once: append `{ role: "assistant", content }` and `{ role: "user", content: "That reply was invalid: <issues>. Reply again with JSON that matches the schema." }` |
   | network error (fetch throws, not abort) or HTTP 5xx | retry once with the same messages |
   | HTTP 4xx (401 bad key, 402 no credit, 400 schema rejected, 429 rate limit) | fallback, no retry |
   | abort (budget spent) | fallback |
   | second attempt not successful for any reason | fallback |
6. Every fallback logs one line: `console.warn("[llm] fallback:", reason)`, where reason is `no MISTRAL_API_KEY`, `timeout`, `http <status> <first 200 chars of body>`, `invalid output` or `network <message>`. Never log the key or the `input`.
7. Never throws to the caller. Any unexpected exception inside becomes a fallback with reason `error <message>`.

Not validated at runtime: `fallback` itself (typed as `T` by TypeScript; callers own it).

Decisions the plan must keep: caller-supplied fallback; plain `T` return; tone always on; one shared 10 s signal; no retry on 4xx or abort; no SDK.

### Wiring

- `apps/api/package.json`: add `"zod": "^4.6.7"` to `dependencies` (same range as `@moosa/shared`; already in the lockfile, so `pnpm install` only links it). Needed because pnpm does not let `apps/api` resolve `zod` through `@moosa/shared` (probe below), and `ZodType` is needed for the signature. Announce to the team per CLAUDE.md.
- `.env.example` (root): add `MISTRAL_API_KEY=` with an empty value.
- `compose.prod.yaml`, `api.environment`: add `MISTRAL_API_KEY: ${MISTRAL_API_KEY:-}`. Optional on purpose: a missing key means mock mode, not a failed deploy.
- Local dev already loads `../../.env` via `tsx --env-file` (`apps/api/package.json` scripts), so no change there.

### Tests: `apps/api/test/llm.test.ts`

Run: `pnpm --filter @moosa/api exec tsx --test test/llm.test.ts` (the `tsx --test` pattern from the #1 plan). Stub `globalThis.fetch`; set/unset `process.env.MISTRAL_API_KEY` per test. A tiny local schema (e.g. `{ answer: string }`) plus one case with `goalDraftsSchema` to confirm the real contract converts and validates. Cases:

1. No key: returns fallback, `fetch` never called.
2. Valid reply: returns parsed data; request body has `model`, `temperature: 0`, `response_format.type === "json_schema"`, system message starts with `TONE_RULES`, user message is `JSON.stringify(input)`.
3. Invalid then valid: two calls, second request contains the invalid content and the error note, returns second data.
4. Invalid twice: two calls, returns fallback.
5. Non-JSON content: treated as invalid (retry).
6. HTTP 500 then valid: retries, returns data.
7. HTTP 401: one call, returns fallback.
8. Timeout: `fetch` stub that waits for the abort signal; with a shortened budget the test would take 10 s, so the builder may export the budget for tests or use `node:test` mock timers. Builder's call, but the test must not take 10 s of wall time.

## Design validation

Inspected:

- Issue #7 body and acceptance; `docs/MVP.md` decisions and lanes (lane B owns `apps/api/src/lib/llm.ts`); PRD §9.1–9.2; FEATURES_LATER L5 and the Mistral-latency risk.
- `packages/shared/src/goal.ts`, `score.ts`, `common.ts`, `index.ts`; the #1 design (`docs/superpowers/specs/2026-12-04-contracts-design.md`) row naming #7 as `goalDraftsSchema` consumer and the `oneOf` risk.
- `apps/api/package.json` (no `zod`, scripts use `--env-file=../../.env`), `apps/api/tsconfig.json`, routes (import zod schemas from `@moosa/shared`, never `zod` directly), `.env.example`, `compose.prod.yaml`, `.github/workflows/deploy.yml`.
- Mistral docs (custom structured output, JSON mode): request shape `response_format: { type: "json_schema", json_schema: { schema, name, strict } }`, content returned as a JSON string, all current models except codestral-mamba supported. No stated limits on `oneOf`, `pattern` or `format`.

Ran:

- `tsx` probe from `apps/api` importing `zod`: failed with `ERR_MODULE_NOT_FOUND: Cannot find package 'zod'`. Hence the `zod` dependency line.
- `tsx` probe from `packages/shared`: `z.toJSONSchema(goalDraftsSchema)` gives `$schema` + `oneOf` of three objects with `additionalProperties: false`, `minItems: 1, maxItems: 3`, `pattern` on money, `format: "date"` with a long regex. `dailyScoreSchema` converts too (`anyOf` for nullable id, int bounds ±9007199254740991). Schemas also expose a `.toJSONSchema()` method (`typeof === "function"`), so `llm.ts` does not need the `z` namespace at runtime.
- Node v26.5.0 locally: `AbortSignal.timeout` and `AbortSignal.any` are functions. The production image (`apps/api/Dockerfile`) runs Node 24, which has `fetch`, `AbortSignal.timeout` and `AbortSignal.any` too. The Dockerfile installs with `--filter @moosa/api...`, so the new `zod` line reaches production.
- Builder check: `apps/api/tsconfig.json` includes only `src`, so `pnpm typecheck` does not cover `apps/api/test/`. Same as `packages/shared` today; `tsx --test` still runs it. Accepted.

- Real Mistral probe (`mistral-small-latest`, strict `json_schema`, temperature 0, tone + task system message, `JSON.stringify(input)` user message; plain `fetch`; script kept outside the repo):
  - First runs: HTTP 402 `billing_no_api_budget_configured` (no plan on the account), then HTTP 429 `rate_limited` right after activation. Both are 4xx, so the design sends them straight to fallback.
  - `goalDraftsSchema`, input `{ text: "spend less on delivery", currency: "HUF" }`: 200 in 0.6–2.0 s, one `limit` goal (delivery, 5000 HUF, week or month across runs), zod OK. Same result with and without the `$schema` key.
  - `goalDraftsSchema`, three-part text (energy drinks → water, save 200000 for a laptop by June, `today: "2026-12-05"`): once aborted at 10 s; two later runs 1.2 s and 1.4 s, two goals each, zod OK. One run returned `swap`, the other `limit` with cap 0 for the same words. One run gave `by: "2026-06-30"`, a date before `today`: date sanity is #8's job, not this client's.
  - `dailyScoreSchema` with two contributors: 200 in 0.9 s, zod OK. Insight: "Small splurge balanced by a healthy choice—you're nailing it!" ("healthy choice" is close to the health-judgement line; the tone rule wording should name it explicitly).

Not verified (predictions about code that does not exist yet): the whole of `llm.ts`, including the retry-with-error-note path against real Mistral.

## Interaction and verification handoff

| Surface / source symbol | Current expectation | Intended behavior / contract | Consumer updates | Check and expected result | Evidence / still unverified |
| --- | --- | --- | --- | --- | --- |
| `generateStructured` in `apps/api/src/lib/llm.ts` | Does not exist | `({ task, input, schema, fallback }) => Promise<T>`; never throws; returns schema-valid data or `fallback` | #8, #10, #15 import it and pass their own fallback; none exist yet | Test cases 1–8 above pass | Shape agreed with Márk; consumers unwritten |
| `TONE_RULES` in `apps/api/src/lib/tone.ts` | Does not exist | System message prefix on every call | None (internal to `llm.ts`) | Test 2 asserts system message starts with `TONE_RULES` | Wording unverified against real output |
| `goalDraftsSchema` (`packages/shared/src/goal.ts`) as `schema` | Converts to JSON Schema with `oneOf` | Sent unchanged to Mistral strict mode; reply validated by zod | #8 may flatten if Mistral struggles | Unit test with `goalDraftsSchema` validates a stubbed reply; real-key step sends "spend less on delivery" and gets 1–3 valid goals | Mistral `oneOf` support unverified |
| `MISTRAL_API_KEY` in `.env.example`, `compose.prod.yaml` | Absent | Optional; empty means mock mode | Teammates copy into `.env`; deploy host may set it | `pnpm dev` without key logs `[llm] fallback: no MISTRAL_API_KEY` on first call | None |
| `zod` in `apps/api/package.json` | Not a direct dependency | `^4.6.7`, same as shared | Team announcement | `pnpm typecheck` passes | Probe confirmed it is needed |
| Mistral REST `POST /v1/chat/completions` | n/a | Body above; 4xx → fallback, 5xx/network/invalid → one retry, abort → fallback | n/a | Real-key step: valid reply under 10 s; bad key → one warn line with `http 401` | Needs Márk's key; do this last |

Real-key step (last task, needs Márk): put the key in `.env`, run a one-off script calling `generateStructured` with `goalDraftsSchema` and input `{ text: "spend less on delivery", currency: "HUF" }`, and with a small `{ insight: string }` schema. Expected: real data, no fallback warning, under 10 s. Pass = 1–3 zod-valid goals (a suggested cap is fine; goal quality is #8's job). If Mistral returns 400 on the schema, record the error and decide then (strip `$schema`, or ask #8 to flatten).
