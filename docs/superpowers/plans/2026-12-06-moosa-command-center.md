# Moosa command center (#262) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use custom-implementation (it wraps superpowers:subagent-driven-development) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ask Moosa becomes a Mistral function-calling agent: read tools answer from the user's data, write tools turn changes into the existing confirm cards, every answer is model-written, and the template pipeline is deleted.

**Architecture:** `answerFor` in `apps/api/src/lib/moosa/ask.ts` keeps its gates and context loading, then hands the turn to `runAgent` (`lib/moosa/agent.ts`), which loops `chatWithTools` (`lib/llm.ts`) over the tools in `lib/moosa/tools/`. Write tools reuse the card builders that already hold today's grounding (`change.ts`, `act.ts`), so `confirm.ts` and `actions.ts` apply, refresh and undo unchanged.

**Tech Stack:** TypeScript, Hono API, Drizzle/Postgres, zod v4 (`z.toJSONSchema`), Mistral chat completions with `tools`, node:test via tsx, Expo / React Native, Biome.

**Spec:** `docs/superpowers/specs/2026-12-06-moosa-command-center-design.md` (approved 6 Dec). Read it before any task; its Locked decisions are binding.

## Global Constraints

- No code comments in any new or changed line (user rule, overrides everything). Existing comments may stay.
- `ASK_MODEL = "mistral-medium-latest"`, temperature `0.6`, at most 4 tool rounds, round 5 forces `reply`, loop budget `20_000` ms inside `ASK_BUDGET_MS = 25_000`.
- The one canned answer: `ASK_ERROR = "I couldn't reach my brain just now, try again."`. Gate lines `ASK_BUSY`, `ASK_TOO_LONG`, `ASK_AI_OFF` stay as they are.
- Answer body 1 to 1200 characters (`MAX_ANSWER_CHARS = 1200`, `moosaAnswerSchema.body.max(1200)`); up to 3 suggestions.
- History: `HISTORY_MAX_TURNS = 10`, `HISTORY_MAX_CHARS = 4000`, `HISTORY_GAP_MS = 30 * 60_000`.
- Money in never reaches the model; a person's name never reaches the model; calendar facts only with the calendar switch on; the stored undo is never sent (spec, Locked decisions).
- Card values grounded as today: amounts in the user's words (`stated`), merchant word heard, new trip name in the question, purchase pointed at by words or the open screen; a card stores the user's message (first 280 chars) as words, never a model note.
- Log line, no user content: `[moosa] ask <reason> by=<model|gate|error|code> steps=<n> tools=<comma names> ms=<n>`.
- No new dependencies. Build against `main` only; no merging of unmerged teammate branches mid-run.
- Commands run from the repo root: one test file `pnpm --filter @moosa/api exec tsx --test test/moosa/<file>.test.ts` (mobile: `pnpm --filter @moosa/mobile exec tsx --test test/<file>.test.ts`); `pnpm typecheck`; `pnpm lint`; full `pnpm test` with `pnpm db:up` first.
- Commits: one line, imperative, no trailers, no Co-Authored-By. Implementers do not stage or commit; the controller commits each task by its file list after the wave's checks. No push until the user says so.

## Review Focus

1. A Hungarian question gets a Hungarian answer and the Hungarian banned words still refuse it (Task 1 test `hungarian answer passes guard and banned word refuses`).
2. A numbered list ("1. Groceries 61 200 Ft") must not trip the number guard on its list markers (Task 1 test `list markers are not numbers`).
3. The model answers with plain `content` and no `reply` call: that content is the body, still guarded (Task 1 test `plain content without reply is the answer`).
4. A tool that throws (database down) becomes a tool error the model can work around, never a crashed turn (Task 1 test `tool error goes back to the model`).
5. "Change this one to groceries" while a purchase is open on screen points at that purchase (Task 3 test `viewing purchase is pointed at`).

## Waves

| Wave | Tasks (parallel inside a wave, disjoint files) | Effort |
| --- | --- | --- |
| 0 | Controller writes `apps/api/src/lib/moosa/tools/types.ts` verbatim from Task 0 | none |
| 1 | Task 1 agent core, Task 2 read tools, Task 3 write tools, Task 4 mobile markdown and body cap | T1 xhigh, others high |
| 2 | Task 5 wire `answerFor` to the agent, Task 6 privacy test and CONSENT.md, Task 7 live script | T5 xhigh, others high |
| 3 | Task 8 delete dead code, Task 9 deck hook and teach tool (only if PR #282 is merged) | high |
| 4 | Live runs (local, then production after the user deploys), follow-up issue, screenshots, final branch review | controller |

One review per wave (xhigh), acting on Important and Critical findings only; fixes fold into the next wave without a scoped re-review unless a finding was Critical. A whole-branch review closes the run.

---

### Task 0: Tool contract (controller, before wave 1)

Create `apps/api/src/lib/moosa/tools/types.ts` exactly as below. Tasks 1, 2 and 3 import it.

```ts
import type { MoosaCard } from "@moosa/shared";
import type { ZodType } from "zod";
import type { AskPack, AskRefs, HistoryTurn } from "../ask";
import type { Lang } from "../period";

export type ToolCtx = {
	userId: string;
	at: Date;
	today: string;
	lang: Lang;
	calendar: boolean;
	question: string;
	history: HistoryTurn[];
	pack: AskPack;
	refs: AskRefs;
};

export type ToolOutput = Record<string, unknown>;

export type ReadTool<A = unknown> = {
	kind: "read";
	name: string;
	description: string;
	args: ZodType<A>;
	run(args: A, ctx: ToolCtx): Promise<ToolOutput>;
};

export type WriteResult =
	| { card: MoosaCard }
	| { ask: string }
	| { picker: string };

export type WriteTool<A = unknown> = {
	kind: "write";
	name: string;
	description: string;
	args: ZodType<A>;
	card(args: A, ctx: ToolCtx): Promise<WriteResult>;
};

export type AnyTool = ReadTool<any> | WriteTool<any>;
```

`{ ask }` is a clarifying line the model may see and rephrase. `{ picker }` is a code-written line holding money-in amounts: the agent delivers it as the answer as is and ends the turn, and the model never sees it. Commit: `add moosa tool contract`.

---

### Task 1: LLM tool calling and the agent loop (wave 1, xhigh)

**Goal and rationale:** The model decides what to read and change. Today `readContent` drops reasoning-model replies (`content` is an array of `thinking` and `text` blocks), which sent every Ask Moosa call to the template; the loop must read both shapes and own its budget.

**Files:**
- Modify: `apps/api/src/lib/llm.ts` (`readContent`, new `chatWithTools`)
- Create: `apps/api/src/lib/moosa/agent.ts`
- Test: `apps/api/test/llm-content.test.ts`, `apps/api/test/moosa/agent.test.ts`
- Read: `apps/api/src/lib/moosa/ask.ts` (`guardWhy` 487 to 516, `shortAmounts`, `HU_BANNED`, `asksUser`), `apps/api/src/lib/tone.ts`, `apps/api/src/lib/review/insight.ts` `numbersIn`

**Context and interactions:**
- `generateStructured` keeps its behaviour; only `readContent` learns the array shape.
- `guardWhy(body, allowedFacts)` stays in `ask.ts` and is imported by `agent.ts`; Task 5 changes its length cap. The agent passes `{ pack, tools: outputs }` as allowed facts.
- The probe on 6 Dec: medium answered a two-step tool call in about 1.2 s and picked the right tool; it writes markdown lists.

**Interfaces:**
- Consumes: `ToolCtx`, `AnyTool`, `WriteResult` (Task 0); `guardWhy`, `asksUser` from `ask.ts`; `TONE_RULES`.
- Produces:
  - `chatWithTools(opts: { model: string; temperature: number; messages: ChatMessage[]; tools: ToolSpec[]; toolChoice: "auto" | "any" | { type: "function"; function: { name: string } }; signal: AbortSignal }): Promise<{ content: string; toolCalls: { id: string; name: string; arguments: string }[] }>` in `llm.ts`, exported with `type ChatMessage` and `type ToolSpec`. Throws `Error("no MISTRAL_API_KEY")`, on non-2xx (`http <status>`) and on abort.
  - `runAgent(input: { ctx: ToolCtx; tools: AnyTool[]; context: Record<string, unknown> }, deps?: { chat?: typeof chatWithTools; now?: () => number }): Promise<AgentOutcome>` in `agent.ts`, with `type AgentOutcome = { by: "model"; body: string; suggestions: string[]; cards: MoosaCard[]; steps: number; tools: string[] } | { by: "code"; body: string; steps: number; tools: string[] } | { by: "error"; why: string; steps: number; tools: string[] }`.
  - `AGENT_RULES: string` (the system prompt text after `TONE_RULES`), `ASK_MODEL`, `AGENT_MAX_ROUNDS = 4`, `AGENT_BUDGET_MS = 20_000`.

**Invariants and failure behavior:**
- Messages: `system` = `TONE_RULES` + `\n\n` + `AGENT_RULES`; then history turns as `user` / `assistant`; then one `user` message `JSON.stringify({ question, ...context })`.
- Tools sent: every `AnyTool` as `{ type: "function", function: { name, description, parameters: z.toJSONSchema(args) } }` plus `reply` with parameters `{ body: string, suggestions: string[] (max 3) }`. `parallel_tool_calls: true`.
- Rounds 1 to 4 use `toolChoice: "any"` (the model must call a tool, including `reply`); round 5 forces `{ type: "function", function: { name: "reply" } }`.
- Each tool call: parse JSON arguments, `safeParse` with the tool's `args`; invalid gives the tool message `{ error: "invalid arguments: <prettified>" }`. A read tool's output, or `{ error: "could not read" }` when it throws, goes back as the tool message (serialised, cut to 4000 chars with `"cut": true`). A write tool: `{ card }` is collected (dedupe by `JSON.stringify(card.action)`) and the model gets `{ shown: card.title }`; `{ ask }` goes back as `{ ask }`; `{ picker }` ends the turn at once with `{ by: "code", body: picker }`.
- `reply` ends the turn. If the model returns `content` and no tool calls, that content is the body with no suggestions.
- Guard: `guardWhy(body, { pack: ctx.pack, tools: outputs })` with list markers removed first (`/^\s*\d+[.)]\s/gm` → `"- "`), and `asksUser(body)` refused. On a refusal, one more round with a `user` message `Your reply was refused: <why>. Use only numbers written in the tool results, exactly as written.`; a second refusal gives `{ by: "error", why }`.
- Budget: one `AbortSignal.timeout(AGENT_BUDGET_MS)` for the whole loop; abort or any throw from `chat` gives `{ by: "error", why: <name or message> }`. Never throws.
- `AGENT_RULES` carries the spec's agent rules (spec, "Agent rules") in plain imperative lines, plus: dates in tool arguments as YYYY-MM-DD resolved against `today` in the context; light markdown only (bold, `- ` and `1. ` lists), no tables, headings or emoji.

**Acceptance and verification:** all tests below pass with a fake `chat` that returns scripted rounds; no network.

- [ ] **Step 1: Write the failing tests.** `llm-content.test.ts`: `readContent` returns `"hi"` for string content, `"a b"` for `[{type:"thinking",thinking:[...]},{type:"text",text:"a b"}]`, undefined for neither (export `readContent` for the test). `agent.test.ts`:
  - `reads then replies`: round 1 calls `spending`, round 2 calls `reply` with a body quoting the tool's `"61200"` → `by: "model"`, `steps: 2`, `tools: ["spending"]`.
  - `invented number is retried then error`: two replies with `999` absent from tools → `by: "error"`; a retry that drops the number → `by: "model"`.
  - `write tool cards are collected once`: two identical write calls → one card; model saw `{ shown: title }`.
  - `picker ends the turn`: a write tool returning `{ picker: "Which one: 5 000 Ft on 3 Dec or 5 000 Ft on 4 Dec?" }` → `by: "code"`, that body, no further `chat` call, and no message sent to `chat` contains `"5 000"`.
  - `round five forces reply`: four rounds of read calls → the fifth `chat` call has `toolChoice` naming `reply`.
  - Review Focus 1 to 4 as named above (`hungarian answer passes guard and banned word refuses`, `list markers are not numbers`, `plain content without reply is the answer`, `tool error goes back to the model`).
  - `timeout is an error`: `chat` that never resolves with `now` past the budget → `by: "error"`.
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/llm-content.test.ts test/moosa/agent.test.ts`. Expected: FAIL, missing exports.
- [ ] **Step 3: Implement** `readContent`, `chatWithTools`, then `runAgent` per the invariants.
- [ ] **Step 4: Verify** the same command passes; `pnpm typecheck` clean for `@moosa/api`.
- [ ] **Step 5: Live smoke (coder, if `MISTRAL_API_KEY` is in `.env`):** a throwaway script in the session scratchpad runs `runAgent` with one fake read tool returning `{ total: "204024", purchases: 66 }` for "how was my november" three times; report latency and bodies in the task report. Not committed.
- [ ] **Step 6: Commit** (controller): `add mistral tool calling and the moosa agent loop`.

---

### Task 2: Read tools (wave 1, high)

**Goal and rationale:** Every question can be answered from data the model asks for, through producers that already apply masking and the two switches.

**Files:**
- Create: `apps/api/src/lib/moosa/tools/read.ts`
- Modify: `apps/api/src/lib/moosa/lookup.ts` (own its lookup type)
- Test: `apps/api/test/moosa/tools-read.test.ts`
- Read: `report.ts` `buildReport` and `Report`, `report-load.ts` `loadReportData`, `purchases.ts` `loadPurchases`, `packPurchase`, `money/store.ts` `maskPeople`, `hiddenKeys`, `money/splits.ts` `yourPart`, `lookup.ts` `runLookup` and its `day`, `pauses`, `told` branches, `told.ts`, `ask.ts` `lookupPeriod` 1134 to 1156 and `dataRange` 1120 to 1129

**Context and interactions:**
- `runLookup(userId, lookup, at, refs, deps)` takes `AskReply["lookup"]` from `ask.ts`; Task 8 deletes `askSchema`. Define `export type LookupAsk = { what: "none" | "purchases" | "day" | "pauses" | "told"; from: string | null; to: string | null; merchant: string | null; category: string | null; told: string[] | null }` and `NO_LOOKUP` in `lookup.ts`, use it in `runLookup`, and leave `ask.ts` alone (it still type-checks: same shape).
- `buildReport(asked: AskedPeriod, data, { today, lang, refFor, focus, calendar })` builds the period's facts; the spending tool uses its data and never `templateAnswer`. Copy `lookupPeriod` and `dataRange` into `read.ts` (Task 8 removes the `ask.ts` copies).
- Refs: tools add the purchase refs they hand out to `ctx.refs.purchases` as `r1`, `r2`, ... (never reusing `p` or `c` refs), with `{ id, title }`, so write tools can point at them.

**Interfaces:**
- Consumes: Task 0 types.
- Produces: `readTools(deps?: Partial<ReadDeps>): ReadTool<any>[]` returning, in this order, `spending`, `purchases`, `day`, `pauses`, `told`, with `type ReadDeps = { reportData: typeof loadReportData; purchases: typeof loadPurchases; lookup: typeof runLookup; hidden: (userId: string) => Promise<ReadonlyMap<string, string | null>> }`. Args:
  - `spending`: `{ from: string; to: string; category?: string; shop?: string; label?: string; compareFrom?: string; compareTo?: string }`
  - `purchases`: `{ from: string; to: string; shop?: string; category?: string; min?: number; max?: number; timeOfDay?: "morning" | "afternoon" | "evening" | "night"; label?: string; uncategorised?: boolean }`
  - `day`: `{ date: string }`; `pauses`: `{}`; `told`: `{ query: string }`

**Invariants and failure behavior:**
- Dates are clamped by the existing `clampRange` rules (`LOOKUP_BACK_DAYS`, `LOOKUP_MAX_DAYS` for `purchases`; any stored period for `spending`). A from after to is swapped.
- `purchases` returns at most 30 rows (`{ ref, day, time, merchant, category, amount, currency, said }` from `packPurchase` after `maskPeople`), plus `count`, `sum`, and `cut: true` when more matched. Payments categorised `transfer` are left out unless `category: "transfer"` is asked.
- `spending` returns the report data with totals, per-category and per-shop amounts with `share` as whole percent strings, so the model never adds up.
- With `ctx.calendar` false, no calendar-derived field appears (pass `calendar` through every producer).
- Unknown category or shop: an empty result with `count: 0`, never an error.

**Acceptance and verification:**
- [ ] **Step 1: Write the failing tests** in `tools-read.test.ts` with fake deps: `spending gives shares` (two categories 61200 and 38400 → shares `"61"` and `"39"`); `purchases filters and refs` (shop filter keeps 2 of 5 rows, refs `r1`, `r2` land in `ctx.refs.purchases` with the right ids); `purchases caps at 30 with cut`; `transfers are left out unless asked`; `person payment is masked` (a bank row "GASPAR ANNA" uncategorised never shows the name in the output JSON); `calendar off hides calendar facts` (`day` output has no `hoursBooked`, `longDay` or `reasons` with calendar text); `bad dates are clamped or swapped`.
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/tools-read.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `readTools` and the `LookupAsk` move.
- [ ] **Step 4: Verify** the test file plus `test/moosa/lookup.test.ts test/moosa/lookup-exact.test.ts` pass; `pnpm typecheck` clean.
- [ ] **Step 5: Commit** (controller): `add moosa read tools`.

---

### Task 3: Write tools (wave 1, high)

**Goal and rationale:** Every change in the issue becomes one confirm card through the builders that already enforce grounding, so nothing changes without a tap and undo works.

**Files:**
- Create: `apps/api/src/lib/moosa/tools/write.ts`
- Modify: `apps/api/src/lib/moosa/change.ts` (extract `cardsForChanges`), `apps/api/src/lib/moosa/act.ts` (extract per-kind builders), `apps/api/src/lib/moosa/actions.ts` (`rule_set` words-only)
- Test: `apps/api/test/moosa/tools-write.test.ts`, add cases to `apps/api/test/moosa/actions.test.ts`
- Read: `change.ts` `changeFor` 342 to 705 (the `cardFor` switch, `heardIn`, `stated`, `pick`, `groupOf`, money-in branch), `act.ts` `proposalsFor`, `goalCards`, `goalLine`, `targetFor`, `actions.ts` `rule_set` 635 to 680, `money/store.ts` `setLabel`, `packages/shared/src/goal.ts` `createGoalSchema`

**Context and interactions:**
- `changeFor` asks the model for `Change[]` and then `cardFor` grounds each one. Extract that grounding into `export async function cardsForChanges(ctx: { userId; question; history; pack; refs; at }, changes: Change[], deps?: Partial<ChangeDeps>): Promise<Acted>` and `export type Change`; `changeFor` keeps working by calling the model and then `cardsForChanges` (Task 8 deletes it). Its existing tests must still pass.
- `cardsForChanges` must treat a ref from `ctx.refs.purchases` that a read tool handed out (`r…`) as a candidate too: build it with `packPurchase` from the row and apply the same `points` check (user words, history or open screen) and twin check. A ref neither in candidates nor in refs gives the `which` line.
- The money-in branch's several-match line (`WHICH_MONEY_IN …`) must come out as a picker, not a line: return it as `{ line, reason: "clarify", picker: true }` in `Acted` (widen the `line` variant with `picker?: true`) so `write.ts` maps it to `{ picker }`. `MONEY_IN_NONE` stays an `{ ask }`.
- `act.ts`: extract `purchaseContextCard(ref, kind, ctx: ActContext): Acted`, `goalRemoveCard(ref, ctx): Acted`, `patternCard(ref, verdict, ctx): Acted` from `proposalsFor` (which then calls them).
- Goals: `goal_update(goal: string, draft)` builds the update card for exactly that ref (no `targetFor`), keeping the target's `originalWords`; `goal_add(draft)` builds the add card, refusing with `ASK_GOALS_FULL` at `MAX_GOALS`. Both validate `draft` with `createGoalSchema` and reuse `goalLine` for the title and the "replaces:" detail. This removes the #252 hijack, where `targetFor` picks the only saving goal.
- `actions.ts` `rule_set`: `category: ""` is a words-only label: call `setLabel` with category `""` and the note, skip the `OUT_CATEGORIES` check for `""`, undo restores the previous label as today.

**Interfaces:**
- Consumes: Task 0 types; `cardsForChanges`, the `act.ts` builders.
- Produces: `writeTools(deps?: Partial<ChangeDeps>): WriteTool<any>[]` with these names and args (`purchase`, `goal`, `pattern`, `trip` are refs):

| Tool | Args | Maps to |
| --- | --- | --- |
| `categorise` | `{ purchase, category }` | `Change` `payment` |
| `categorise_shop` | `{ purchase, category }` | `Change` `everything_at` |
| `label_person` | `{ purchase, words }` | `rule_set` card, `category: ""`, `note` = the user's message (280) |
| `file_under_trip` | `{ purchase, trip }` | `Change` `payment` with `group` |
| `purchase_context` | `{ purchase, kind }` | `purchaseContextCard` |
| `goal_add` | `{ draft }` | add card |
| `goal_update` | `{ goal, draft }` | update card |
| `goal_remove` | `{ goal }` | `goalRemoveCard` |
| `purchase_add` | `{ amount, merchant, category?, date? }` | `Change` `add` |
| `split` | `{ purchase, mine?, amount? }` | `Change` `split` |
| `money_in_set` | `{ category, amount?, date? }` | `Change` `money_in` |
| `trip_rename` | `{ trip, name }` | `Change` `group_rename` |
| `checkin` | `{ date?, feel, tags? }` | `Change` `checkin` |
| `budget` | `{ amount }` | `Change` `budget` |
| `pattern_answer` | `{ pattern, verdict }` | `patternCard` |
| `undo_last` | `{}` | `Change` `undo` |

`label_person` also needs the `purchase` to be pointed at (same `points` rule) and to be a person-side payment.

**Invariants and failure behavior:**
- `Acted` `{ cards }` → first card as `{ card }` (a tool makes one card); `{ line }` → `{ ask: line }`; `{ line, picker: true }` → `{ picker: line }`.
- Category keys only from `OUT_CATEGORIES` / `IN_CATEGORIES`; anything else → `{ ask }` naming nothing invented.
- No tool reads or writes the database except through the existing builders and their deps.

**Acceptance and verification:**
- [ ] **Step 1: Write the failing tests** (`tools-write.test.ts`, fake `ChangeDeps`):
  - `categorise_shop makes a rule card` for "cooltour bar is going out, categorise everything from there as one" with Cooltour Bar as a candidate → `rule_set` card, category `going_out` key from `OUT_CATEGORIES`.
  - `amount not in words is refused`: `purchase_add` with amount 3500 for "add a cash lunch yesterday" → `{ ask }`; with "add a 3,5 ezer cash lunch yesterday" → card with `amount: "3500.00"`.
  - `goal_update targets the named goal` with two saving goals → the update card's `goalId` is the named one (#252).
  - `money in several matches is a picker` and `no match is an ask`.
  - `read tool ref is a candidate when named`: an `r1` ref for "that 140 000 transfer was rent" → `payment_set` card.
  - `viewing purchase is pointed at` (Review Focus 5).
  - `label_person makes a words-only rule`. In `actions.test.ts`: `rule_set with empty category keeps the words` and its undo restores the earlier label.
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/tools-write.test.ts test/moosa/actions.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the extraction, `writeTools` and the `rule_set` change.
- [ ] **Step 4: Verify** those files plus `test/moosa/change.test.ts test/moosa/act.test.ts test/moosa/confirm.test.ts` pass; `pnpm typecheck` clean.
- [ ] **Step 5: Commit** (controller): `add moosa write tools over the existing card builders`.

---

### Task 4: Light markdown in the chat and the longer answer (wave 1, high)

**Goal and rationale:** Model answers use short lists and bold; the bubble shows them readably instead of raw asterisks, and lists need room beyond 600 characters.

**Files:**
- Modify: `packages/shared/src/moosa.ts` (`moosaAnswerSchema.body` max 1200), `apps/mobile/components/moosa/ChatBubble.tsx`
- Create: `apps/mobile/components/moosa/light.ts` (parser), `apps/mobile/components/moosa/LightText.tsx`
- Test: `apps/mobile/test/light-markdown.test.ts`, add a body-length case to `packages/shared/test/moosa.test.ts`
- Read: `apps/mobile/components/ui/RevealText.tsx`, `apps/mobile/components/ui` `Text` variants, `apps/mobile/app/(app)/moosa.tsx` (how bubbles get `text` and `reveal`)

**Interfaces:**
- Produces: `parseLight(text: string): LightBlock[]` with `type LightBlock = { kind: "para"; spans: Span[] } | { kind: "bullet"; spans: Span[] } | { kind: "number"; n: number; spans: Span[] }` and `type Span = { text: string; bold: boolean }`.

**Invariants and failure behavior:**
- Only `**bold**`, lines starting `- ` or `* `, and lines starting `<n>. `. An unmatched `**` stays as text. Headings, tables and links are shown as plain text.
- Moosa bubbles use `LightText`; the user's own bubbles stay plain. `reveal` still animates plain paragraphs as now; for a message with list blocks, reveal by block or not at all (coder's choice, no jank on long lists).
- The accessibility label stays the plain text without asterisks.

**Acceptance and verification:**
- [ ] **Step 1: Write the failing tests:** `bold spans`, `bullets and numbers`, `stray stars stay text`, `plain text is one paragraph`; shared `body of 1200 passes, 1201 fails`.
- [ ] **Step 2: Run** `pnpm --filter @moosa/mobile exec tsx --test test/light-markdown.test.ts` and `pnpm --filter @moosa/shared exec tsx --test test/moosa.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** parser, `LightText`, the bubble switch and the schema cap.
- [ ] **Step 4: Verify** tests pass, `pnpm typecheck` clean; the controller opens the Moosa sheet in the simulator once in wave 4 for the screenshots.
- [ ] **Step 5: Commit** (controller): `render light markdown in moosa answers`.

---

### Task 5: Wire `answerFor` to the agent (wave 2, xhigh)

**Goal and rationale:** The turn runs through the agent; the routing, the Clef topic call, the template fallbacks and the code-driven topic carry-over leave the live path.

**Files:**
- Modify: `apps/api/src/lib/moosa/ask.ts` (`answerFor`, `askMoosa`, `AskDeps`, `recentHistory` constants, `guardWhy` cap, new `ASK_ERROR`)
- Test: `apps/api/test/moosa/ask.test.ts` (rewrite the parts for the new path)
- Read: Tasks 1 to 3 Interfaces; `dotwire.ts` `askLater`; `apps/api/src/lib/moosa/confirm.ts` (unchanged consumer of cards)

**Context and interactions:**
- New `answerFor`: gates as today → `loadPack` → `withViewing` → `recentHistory` with the new constants → `runAgent({ ctx, tools: [...readTools(), ...writeTools()], context: { language, ...pack } })` → outcome. `AskDeps` becomes `{ thread, aiOn, loadPack, deliver, findPurchase, tools: () => AnyTool[], chat?: typeof chatWithTools }`.
- `askMoosa` delivers `{ type: "answer", body, reason: "answered", suggestions }` (or `reason: "clarify"` when the body ends with `?`), then each card as `{ type: "proposal", asked: seq, ...card }`, in order; `by: "code"` delivers the picker as an answer with `reason: "clarify"`; `by: "error"` delivers `ASK_ERROR` with `reason: "unavailable"`. Card schema check stays.
- The log line from Global Constraints replaces `[moosa] ask <reason> <by>`.
- `turnOf` keeps leaving out `WHICH_MONEY_IN` answers; the user's reply to a picker goes to the agent with history, and the model passes the date it hears to `money_in_set`.
- Remove from `answerFor`'s path (definitions are deleted in Task 8): the Clef `decide` call, `own`, `askedPeriod`, `focusOf`, `buildReport` here, `chipsFor`, `fromReport`, `templateAnswer`, `d.ask`, `d.lookup`, `d.draft`, `changeIt`, `moneyInAsked`, `repliesToClarify`, `repliesToGoalClarify`.

**Invariants and failure behavior:** a throw anywhere gives `ASK_ERROR` (as `askMoosa` does today with its catch). The AI-off gate runs before any model call.

**Acceptance and verification:**
- [ ] **Step 1: Write the failing tests** (fake `chat` and tools): `answer then cards in order`; `picker is delivered as clarify`; `error delivers ASK_ERROR`; gates `busy`, `too long`, `ai off` unchanged and no `chat` call; `topic switch carries nothing`: history about November, question "what about my gym goal" → the context sent to `chat` holds no period or focus from the earlier turn (only the raw history turns); `history keeps 10 turns within 30 minutes`.
- [ ] **Step 2: Run** `pnpm --filter @moosa/api exec tsx --test test/moosa/ask.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**; delete the tests of removed behaviour in `ask.test.ts` (template answers, Clef routing, carry-over), keep gate, history, `guardWhy`, `withViewing`, `loadPack` tests.
- [ ] **Step 4: Verify** `ask.test.ts`, `agent.test.ts`, `confirm.test.ts` pass; `pnpm typecheck`; then run locally against the real model (port 3001, `pnpm dev`) and ask the 5 screenshot questions from the issue through the app or `ask-live.ts`; paste answers and log lines in the report.
- [ ] **Step 5: Commit** (controller): `answer moosa questions with the tool agent`.

---

### Task 6: Privacy test and consent wording (wave 2, high)

**Goal and rationale:** The #199 mask and the consent promises are proven for every tool payload, and `docs/CONSENT.md` says what the agent sends.

**Files:**
- Create: `apps/api/test/moosa/agent-privacy.test.ts`
- Modify: `docs/CONSENT.md` (the "Ask Moosa (chat)" row)

**Interfaces:** Consumes `runAgent`, `readTools`, `writeTools` with fake deps.

**Acceptance and verification:**
- [ ] **Step 1: Write the test:** a fixture user with a bank payment to "GASPAR ANNA" (uncategorised), an uncategorised shop "KISBOLT 0042", a calendar event titled "Dentist Dr Kovacs", two money-in rows of 5000, and a stored result with an undo. A scripted fake `chat` calls every read tool and the write tools `money_in_set`, `undo_last`, `categorise`; the test collects every message passed to `chat` and asserts none contains `GASPAR`, `ANNA`, `KISBOLT`, `Dentist`, `Kovacs`, `5 000`, `5000`, or the undo's JSON. Run twice: calendar switch on (no title still) and off (no `hoursBooked`, `longDay`, calendar reasons).
- [ ] **Step 2: Run** it. Expected: PASS once Tasks 1 to 3 are in; a FAIL is a privacy bug for the wave review, not something to loosen.
- [ ] **Step 3: Rewrite the CONSENT.md row:** same data classes as now, sent only when the model asks for them through a tool (list the tools in plain words); money in never sent and picked on our server; the model is Mistral Medium; the Clef topic call is gone (Clef no longer gets Ask Moosa questions); everything about cards, undo, Clear and storage unchanged.
- [ ] **Step 4: Commit** (controller): `prove moosa tool payloads stay masked and update consent`.

---

### Task 7: The 60-turn live script (wave 2, high)

**Goal and rationale:** The exit gate is a scripted run; the script must report against it by itself.

**Files:**
- Modify: `apps/mobile/scripts/ask-live.ts`
- Read: its current account setup, persona and teardown; `confirmMessage`, `undoMessage` helpers in `packages/shared/src/moosa.ts`; REST endpoints the app uses to show purchases, goals and categories

**Invariants:**
- Three blocks: 40 questions (the 5 screenshot questions from the issue verbatim, then the existing `LIVE_QUESTIONS` fitted to the persona), 15 action sentences (the issue's examples except "add a gym session tomorrow 7am", replaced by "my food delivery limit should be 9 000 a week" until #268 lands), 5 topic switches (pairs whose second question names a different period or shop than the first).
- Per turn print: index, question, `ms` (send to first Moosa message), `by` (`error` if the body is `ASK_ERROR`, `gate` for the three gate lines, else `model`), `reason`, and the body. For actions: the card title, then confirm, check the change on the REST endpoint, then undo and check it is gone; print `ok` or what failed.
- Totals at the end: model answers out of 40, median ms, actions ok out of 15, switches ok out of 5 (a switch fails when the answer names the earlier period or shop).
- `ACCOUNT_TOKEN` env var: when set, the script uses that session instead of creating a test account (for Péter's account); it then skips the teardown.

**Acceptance and verification:**
- [ ] **Step 1:** `pnpm typecheck` clean.
- [ ] **Step 2:** run against local (`API_URL=http://localhost:3001 DOTWIRE_URL=<local>`) after Task 5 is in; the totals print. Results go to the wave 4 record.
- [ ] **Step 3: Commit** (controller): `extend the ask moosa live script to the 60-turn gate`.

---

### Task 8: Delete the template pipeline (wave 3, high)

**Files:**
- Modify: `apps/api/src/lib/moosa/ask.ts`, `report.ts`, `change.ts`, `act.ts`
- Delete: `apps/api/test/moosa/benchmark.test.ts`, `apps/api/test/moosa/benchmark.ts`, `apps/api/scripts/ask-benchmark.ts` (the live script is the benchmark now)
- Modify tests: `ask.test.ts`, `period-report.test.ts`, `change.test.ts`, `act.test.ts`

**Remove:** `templateAnswer`, `ownDataQuestion`, `adviceLike`, `focusIn`, `askedPeriod` (keep `buildReport` and what the spending tool and `moosa-suggestions.ts` `chipsFor` use); `ASK_TASK`, `askSchema`, `AskReply`, `NO_LOOKUP`, `NO_ACTION`, `ASK_FALLBACK`, `ASK_REDIRECT`, `ASK_NO_ADVICE`, `ASK_NOT_IN_DATA`, `ASK_NO_DATA`, `ASK_GOAL_CLARIFY`, `todayPending`, `suggestionsFor`, `repliesToClarify`, `repliesToGoalClarify`, `moneyInAsked`, `lookupPeriod`, `dataRange`, `TOPIC_CONFIDENCE`, `topicFallback`; `changeFor`, `CHANGE_TASK`, `changeSchema` (keep `Change`, `cardsForChanges`, `candidatesFor`); `proposalsFor` (keep the extracted builders, `goalCards` only if still used). Then remove any import that is now unused.

**Acceptance and verification:**
- [ ] **Step 1:** `rg -n 'templateAnswer|ASK_FALLBACK|askedPeriod|ownDataQuestion|CHANGE_TASK|proposalsFor\(' apps packages --glob '!**/node_modules/**'` prints nothing.
- [ ] **Step 2:** `pnpm typecheck`, `pnpm lint`, `pnpm test` (with `pnpm db:up`) pass.
- [ ] **Step 3: Commit** (controller): `delete the ask moosa template pipeline`.

---

### Task 9: Deck hook and teach-question tool (wave 3, high, only if PR #282 is merged)

Skip and record it in the follow-up issue if `gh pr view 282 --json state` is not `MERGED` when wave 3 starts.

**Files:** `packages/shared/src/moosa.ts` (optional `open?: "questions"` on `moosaAnswerSchema`), `apps/api/src/lib/moosa/tools/write.ts` (`open_deck` returns no card; the agent puts `open: "questions"` on the answer), `apps/api/src/lib/moosa/agent.ts` (carry it), `apps/mobile/app/(app)/moosa.tsx` (a button under the answer: `router.push({ pathname: "/questions", params: { scope: "all" } })`, label with `useDeckItems("all").items.length` from `@/lib/deck-data`), plus a teach-answer write tool over the action #265 uses for an answered question.

**Acceptance:** "help me sort my purchases" gives an answer with the button; tapping it opens the deck; a test asserts the answer carries `open: "questions"`. Commit: `open the question deck from moosa`.

---

### Wave 4: Live runs and finish (controller)

- [ ] Local run of `ask-live.ts` on the persona (port 3001); then once with `ASK_MODEL = "mistral-large-latest"` locally for comparison (not committed). Record totals.
- [ ] Ask the user to deploy; give the server commands, do not SSH. Run the script on production on the persona, then with `ACCOUNT_TOKEN` on Péter's account (the user or Péter supplies it). Get the log line totals via one command the user runs on the server.
- [ ] Screenshots of the chat, light and dark, with agent-browser or the simulator.
- [ ] Open one follow-up issue (title ends `[rec: <name>]` per README Team table): the read and write tools for #266 (commitments, mark done), #268 (day plans, calendar event, the gym sentence back in the script), #270 (balance), and Task 9 if skipped.
- [ ] Whole-branch review (most capable model), then fix Important and Critical findings.
- [ ] Push and PR only when the user says so; the PR pastes the script output and screenshots and says `Closes #262`.
