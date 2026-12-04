# LLM client (issue #7) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use custom-implementation (wraps superpowers:subagent-driven-development) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `generateStructured` in `apps/api/src/lib/llm.ts`: Mistral structured output validated by zod, one retry, and a caller-supplied fallback for no key, timeout, error or invalid output.

**Architecture:** One function over plain `fetch` to `https://api.mistral.ai/v1/chat/completions`. A shared tone system prompt lives in `apps/api/src/lib/tone.ts`. One `AbortSignal.timeout(10_000)` covers both attempts. The function never throws; every non-success path logs one `console.warn` line and returns `fallback`.

**Tech Stack:** TypeScript, zod 4.6.7 (`z.toJSONSchema`, `safeParse`, `z.prettifyError`), Node `fetch` / `AbortSignal.timeout`, `node:test` + `node:assert/strict` run through `tsx --test`, biome.

**Spec:** `docs/superpowers/specs/2026-12-04-llm-client-design.md` (read it first; its "Proposed design" section is authoritative).

## Global Constraints

- No SDK. No new dependency except `"zod": "^4.6.7"` in `apps/api/package.json` (already in the lockfile via `@moosa/shared`).
- Model `"mistral-small-latest"`, `temperature: 0`, budget `10_000` ms per call shared by both attempts. No per-caller timeout option.
- `response_format`: `{ type: "json_schema", json_schema: { name: "output", schema: z.toJSONSchema(schema), strict: true } }`. Send the converted schema unchanged (verified accepted by Mistral, `$schema` key included).
- Messages: system = `TONE_RULES + "\n\n" + task`; user = `JSON.stringify(input)`.
- `generateStructured` never throws and never returns unvalidated data.
- Never log the API key or `input`.
- `process.env.MISTRAL_API_KEY` is read on every call, not at import time.
- No code comments anywhere (user rule).
- Formatting: tabs, biome. Relative imports extensionless (`from "./tone"`), as in `apps/api/src/app.ts`.
- Tests: `apps/api/test/llm.test.ts`, run from repo root with `pnpm --filter @moosa/api exec tsx --test test/llm.test.ts`. No real network in tests: stub `globalThis.fetch`.
- Git: commit locally after each task, one-line message, **no** `Co-Authored-By` or any attribution line, **never push**. Stage only the task's files (`git add <paths>`).

## Review Focus

1. The API key is set to an empty string (`MISTRAL_API_KEY=` copied from `.env.example`): must count as no key, with no network call. Pinned in Task 1.
2. A 2xx reply with no `choices`, or `content` that is not a string: must count as invalid output (retry, then fallback), never a `TypeError` escaping to the caller. Pinned in Task 2.
3. The budget runs out during the retry (first reply invalid, second `fetch` rejects with `TimeoutError`): exactly two calls, fallback with reason `timeout`. Pinned in Task 2.
4. A 4xx error body that is huge or echoes headers: the warn line must be bounded to the first 200 body characters and must never contain the key. Pinned in Task 2.
5. 429 rate limit (seen live right after plan activation): fallback after one call, no retry. Pinned in Task 2.

---

### Task 1: Wiring, tone and the happy path

**Goal and rationale:** Callers (#8 goals, #10 daily review, #15 MoosPause) get a working `generateStructured` that returns valid data from Mistral or the fallback when no key is set, so other lanes can build against it immediately.

**Files:**
- Modify: `apps/api/package.json` (add `"zod": "^4.6.7"` to `dependencies`, keep alphabetical order after `hono`), `pnpm-lock.yaml` (via `pnpm install` only, never by hand)
- Modify: `.env.example` (root): append a blank line and `MISTRAL_API_KEY=`
- Modify: `compose.prod.yaml`, service `api`, `environment`: add `MISTRAL_API_KEY: ${MISTRAL_API_KEY:-}` after `DOTWIRE_WEBHOOK_SECRET`
- Create: `apps/api/src/lib/tone.ts`, `apps/api/src/lib/llm.ts`
- Test: `apps/api/test/llm.test.ts`
- Read: `packages/shared/src/goal.ts` (`goalDraftsSchema`), `apps/api/package.json` scripts (`--env-file=../../.env`)

**Context and interactions:**
- `apps/api` cannot import `zod` today (probe: `ERR_MODULE_NOT_FOUND`); pnpm does not hoist it from `@moosa/shared`. Routes only import schemas from `@moosa/shared`.
- No consumers exist yet. `@moosa/shared` is importable from `apps/api` and tests.
- `MISTRAL_API_KEY` optional in prod on purpose: missing key means mock mode, not a failed deploy.

**Interfaces:**
- Produces (`apps/api/src/lib/tone.ts`): `export const TONE_RULES: string`
- Produces (`apps/api/src/lib/llm.ts`):
  ```ts
  export async function generateStructured<T>(opts: {
  	task: string;
  	input: Record<string, unknown>;
  	schema: ZodType<T>;
  	fallback: T;
  }): Promise<T>
  ```
  `ZodType` via `import { type ZodType, z } from "zod"`. Consumed by Task 2 and later by #8, #10, #15.

**Invariants and failure behavior:**
- Key unset or `""`: `console.warn("[llm] fallback:", "no MISTRAL_API_KEY")`, return `fallback`, zero `fetch` calls.
- Request: `POST` to `https://api.mistral.ai/v1/chat/completions`, headers `Authorization: Bearer <key>` and `Content-Type: application/json`, `signal` = the call's `AbortSignal.timeout(10_000)`.
- 2xx: read `choices[0].message.content`, `JSON.parse`, `schema.safeParse`; success returns `data`. In this task any other outcome may simply return `fallback` with a warn; Task 2 refines it.

**Implementation guidance:**
- `TONE_RULES` exact text (joined with `\n`):
  ```
  You are Moosa, a friendly money companion.
  Be warm, short and specific. Never shame, guilt or lecture.
  No diet, weight, body or health-judgement talk, even when food is involved. Do not call choices "healthy" or "unhealthy".
  The user decides. Suggest, never forbid or block.
  Use only facts present in the input. Do not invent facts about the user's past (spending, merchants, events). Suggested amounts are fine when the task asks for a suggestion, and are presented as editable suggestions.
  ```
- Constants at the top of `llm.ts`: `MODEL`, `URL`, `BUDGET_MS = 10_000`. Not exported.

**Acceptance and verification:** Coder runs the tests, `pnpm typecheck`, `pnpm biome check apps/api`. Tester (higher class) re-reads the request-shape assertions against the spec's step 4 body.

- [ ] **Step 1: Install zod and wire env**

Edit `apps/api/package.json`, `.env.example`, `compose.prod.yaml` as listed. Run (repo root): `pnpm install`
Expected: completes; `git diff pnpm-lock.yaml` shows only `zod` added under the `apps/api` importer.

- [ ] **Step 2: Write the failing tests** in `apps/api/test/llm.test.ts`

Harness: `beforeEach` sets `process.env.MISTRAL_API_KEY = "test-key"`, replaces `globalThis.fetch` with a stub that records `(url, init)` and returns queued `Response`s, and `mock.method(console, "warn", () => {})`; `afterEach` restores fetch and `mock.restoreAll()`. Helper `ok(content: string)` = `new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 })`. Local schema `answerSchema = z.object({ answer: z.string() })`, fallback `{ answer: "fallback" }`.

- `no key returns fallback without fetch`: delete the env var → result deep-equals fallback, 0 fetch calls, warn called with `("[llm] fallback:", "no MISTRAL_API_KEY")`.
- `empty key counts as no key`: env var `""` → same as above.
- `valid reply returns parsed data`: queue `ok('{"answer":"hi"}')`, `input: { a: 1 }`, `task: "Say hi"` → result `{ answer: "hi" }`; 1 call; url `https://api.mistral.ai/v1/chat/completions`; `init.method === "POST"`; header `Authorization` = `Bearer test-key`; parsed body has `model: "mistral-small-latest"`, `temperature: 0`, `response_format.type: "json_schema"`, `response_format.json_schema.strict: true`, `response_format.json_schema.name: "output"`, `response_format.json_schema.schema` deep-equals `z.toJSONSchema(answerSchema)`; `messages[0]` = `{ role: "system", content: TONE_RULES + "\n\nSay hi" }`; `messages[1]` = `{ role: "user", content: '{"a":1}' }`; `init.signal instanceof AbortSignal`; warn not called.
- `goalDraftsSchema reply validates`: queue `ok` with `{"goals":[{"type":"limit","originalWords":"spend less on delivery","subject":"delivery","cap":{"amount":"5000","currency":"HUF"},"period":"week"}]}` (real Mistral output from the spec) → result equals that object.
- `TONE_RULES carries the fixed rules`: `TONE_RULES` matches `/Never shame/`, `/"healthy" or "unhealthy"/`, `/The user decides/` and `/Do not invent facts/`.

- [ ] **Step 3: Run to verify failure**

Run: `pnpm --filter @moosa/api exec tsx --test test/llm.test.ts`
Expected: FAIL, cannot resolve `../src/lib/llm` / `../src/lib/tone`.

- [ ] **Step 4: Implement** `TONE_RULES` and `generateStructured` (happy path + no key) per the interfaces above.

- [ ] **Step 5: Verify**

Run: `pnpm --filter @moosa/api exec tsx --test test/llm.test.ts` → all pass.
Run (root): `pnpm typecheck` → no errors. `pnpm biome check apps/api` → no errors.

- [ ] **Step 6: Commit**

```bash
git add apps/api/package.json pnpm-lock.yaml .env.example compose.prod.yaml apps/api/src/lib/tone.ts apps/api/src/lib/llm.ts apps/api/test/llm.test.ts
git commit -m "add Mistral LLM client with tone rules and mock fallback"
```

---

### Task 2: Retry, failure handling and real-key check

**Goal and rationale:** Meets the issue's acceptance: invalid output never reaches the caller; timeout and errors return the fallback; one retry rescues transient failures within the 10 s budget.

**Files:**
- Modify: `apps/api/src/lib/llm.ts` (`generateStructured` internals only; signature unchanged)
- Test: `apps/api/test/llm.test.ts` (add cases, reuse Task 1 harness)

**Context and interactions:**
- Live probe (spec "Design validation"): 402 `billing_no_api_budget_configured`, 429 `rate_limited`, one call stalled past 10 s, normal calls 0.6–2 s.
- The 10 s budget cannot be waited out in tests: simulate the abort by having the `fetch` stub reject with `new DOMException("The operation was aborted due to timeout", "TimeoutError")`.

**Interfaces:**
- Consumes: Task 1's `generateStructured`, `TONE_RULES`, test harness and `ok()` helper.
- Produces: same signature; behavior per the table below.

**Invariants and failure behavior:** At most 2 `fetch` calls per `generateStructured` call, both with the same `signal` object.

| Attempt outcome | Next | Warn reason if it ends in fallback |
| --- | --- | --- |
| 2xx, content is a string, `JSON.parse` ok, `safeParse` ok | return data | n/a |
| 2xx but no `choices[0].message.content` string, or `JSON.parse` throws, or `safeParse` fails | retry once, appending `{ role: "assistant", content: <raw content or ""> }` and `{ role: "user", content: "That reply was invalid: <detail>. Reply again with JSON that matches the schema." }` | `invalid output` |
| `fetch` rejects with `name` `TimeoutError` or `AbortError` (also while reading the body) | fallback, no retry | `timeout` |
| `fetch` rejects otherwise | retry once, same messages | `network <error.message>` |
| HTTP 5xx | retry once, same messages | `http <status> <first 200 chars of body>` |
| HTTP 4xx (incl. 400, 401, 402, 429) | fallback, no retry | `http <status> <first 200 chars of body>` |
| anything unexpected thrown inside | fallback | `error <message>` |

`<detail>`: `z.prettifyError(result.error)` for a zod failure, `"not valid JSON"` for a parse failure, `"no content"` when content is missing. The reason logged is the one from the last attempt. Exactly one warn per fallback, shaped `console.warn("[llm] fallback:", reason)`.

**Implementation guidance:** A loop of at most two attempts inside one outer `try/catch` is enough. Keep messages in an array that the invalid-output branch appends to. Read error bodies with `await res.text()` inside the same try (it can also hit the abort).

**Acceptance and verification:** Coder runs the tests, typecheck and biome. The tester (higher class) additionally runs the real-key check in Step 5, which needs `MISTRAL_API_KEY` in the repo-root `.env` (Márk added it on 4 Dec).

- [ ] **Step 1: Write the failing tests** (add to `apps/api/test/llm.test.ts`)

- `invalid then valid retries with error note`: queue `ok('{"answer":5}')`, `ok('{"answer":"ok"}')` → result `{ answer: "ok" }`; 2 calls; second body's `messages` has length 4; `messages[2]` = `{ role: "assistant", content: '{"answer":5}' }`; `messages[3].role === "user"` and content starts with `"That reply was invalid: "`; both calls share the same `init.signal`.
- `invalid twice returns fallback`: queue two invalid → fallback; 2 calls; warn `("[llm] fallback:", "invalid output")`.
- `non-JSON content counts as invalid`: queue `ok("not json")`, `ok('{"answer":"ok"}')` → `{ answer: "ok" }`; second call's `messages[3].content` includes `"not valid JSON"`.
- `missing choices counts as invalid`: queue `new Response("{}", { status: 200 })` twice → fallback, 2 calls, no throw.
- `500 then valid retries`: queue `new Response("boom", { status: 500 })`, `ok('{"answer":"ok"}')` → `{ answer: "ok" }`; 2 calls; second body has 2 messages.
- `network error then valid retries`: stub rejects first with `new TypeError("fetch failed")`, then returns `ok(...)` → data; 2 calls.
- `4xx falls back without retry`: for each status `400, 401, 402, 429`: queue `new Response("x".repeat(500) + "test-key", { status })` → fallback; 1 call; warn reason starts with `` `http ${status} ` ``, has length `<= 5 + 3 + 1 + 200` (i.e. `"http " + status + " " + 200 chars`), and does not include `"test-key"`.
- `timeout falls back without retry`: stub rejects with the `TimeoutError` DOMException → fallback; 1 call; reason `"timeout"`.
- `timeout during retry`: queue `ok('{"answer":5}')`, then reject with `TimeoutError` → fallback; 2 calls; reason `"timeout"`.
- `never throws`: stub throws synchronously `new Error("kaboom")` on every call → resolves to fallback (no rejection); reason starts with `"network "` or `"error "`.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm --filter @moosa/api exec tsx --test test/llm.test.ts`
Expected: the new retry/timeout cases FAIL (Task 1 returns fallback after one call); Task 1 cases still pass.

- [ ] **Step 3: Implement** the table above inside `generateStructured`.

- [ ] **Step 4: Verify**

Run: `pnpm --filter @moosa/api exec tsx --test test/llm.test.ts` → all pass, total wall time under 2 s.
Run (root): `pnpm typecheck` and `pnpm biome check apps/api` → no errors.

- [ ] **Step 5: Real-key check (tester, not committed)**

Write a throwaway script **outside the repo** (session scratchpad), e.g. `llm-smoke.mts`, that imports `generateStructured` from the absolute path of `apps/api/src/lib/llm.ts` and `goalDraftsSchema` from `packages/shared/src/index.ts`, then calls:
1. `goalDraftsSchema`, task `"Turn the user's words into 1-3 goals. Use their words in originalWords. Suggest a sensible cap if none is given."`, input `{ text: "spend less on delivery", currency: "HUF" }`, a fallback with one obviously fake goal.
2. `z.object({ insight: z.string().min(1) })`, task `"Write a one-line friendly insight about the day."`, input `{ contributors: [{ points: -6, label: "Delivery after a long day" }, { points: 4, label: "Gym" }] }`.

Run from `apps/api`: `./node_modules/.bin/tsx --env-file=../../.env <scratchpad>/llm-smoke.mts`
Expected: both print real data (not the fallback), no `[llm] fallback` line, each under 10 s, insight free of "healthy"/diet wording. A single 429 or a stall that ends in a fallback line is acceptable evidence of the fallback path; rerun once after a few seconds for the success evidence. Record the output in the task report. Never print the key.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/lib/llm.ts apps/api/test/llm.test.ts
git commit -m "add retry, timeout and error fallback to LLM client"
```
