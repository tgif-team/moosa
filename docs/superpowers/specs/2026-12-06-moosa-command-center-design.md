# Moosa command center (#262) design

- **Work:** replace Ask Moosa's routing-and-template pipeline (`answerFor` in `apps/api/src/lib/moosa/ask.ts`) with a Mistral function-calling agent. Read tools answer any question from the user's data; write tools turn any change into the existing confirm card with undo. Every answer is written by the model; the only canned answer left is one honest error.
- **Scope:** API (`lib/llm.ts`, `lib/moosa/ask.ts`, new `lib/moosa/agent.ts` and `lib/moosa/tools/`), shared contract (`packages/shared/src/moosa.ts` answer body cap), mobile chat bubble (light markdown), `docs/CONSENT.md`, the live script `apps/mobile/scripts/ask-live.ts`. Not in scope: the empty-chat starter chips route (`routes/moosa-suggestions.ts`, #263's area), the goal chat (`goal-chat.ts`), threads (#263).
- **Locked decisions:**
  - Approach A, agent loop over our own tools (user picked). Not B (keeping `answerFor` keeps the templates the exit gate deletes) and not C (Mistral's hosted Agents API stores conversations at Mistral, a #199/consent problem, and is harder to fake in tests).
  - Model `mistral-medium-latest` at temperature 0.6 (user picked). Probe: two tool steps take ~1.2 s on medium against 3.1 to 4.4 s on large, so 3 to 4 steps fit the 8 s median. One constant (`ASK_MODEL`) switches it; the live script also runs large once for comparison.
  - The Clef topic gate is removed (user picked). The system prompt handles "no investment or product advice" and off-topic replies, written by the model.
  - Answers render light markdown, bold and bullet or numbered lists only (user picked). The body cap goes from 600 to 1200 characters.
  - "Sort my purchases" opens the #265 question deck (user picked). The route `/questions` is not on main, so the deck hook is added when #265 merges, together with the #266, #268 and #270 tools (user: build against main only).
  - Write tools never change data. They produce a `MoosaCard` with a `moosaActionSchema` action, and the existing `confirm.ts` and `actions.ts` path applies it, stamps it, refreshes every screen (`refreshLater`) and keeps Undo for 24 h. No new action types are needed for the cases in the issue (see the write tools table).
  - Money in never reaches the model (user picked, keeps CONSENT.md and Péter's call). The server matches money in; when several fit, Moosa shows today's code-written picker (`WHICH_MONEY_IN` flow), kept out of history as now. The model only learns `{ picker: true }`.
  - Card values stay grounded as today (my call, so CONSENT.md's promises hold): an amount on `purchase_add`, `budget` and `split` must be in the user's words (`stated()`, parsed on the server, including "3,5 ezer"); a merchant word must be heard (`heard.word`); a new trip name must be in the question; the purchase must be pointed at by the user's words or the open screen (`purchaseNamed`/`pick`, with the same-shop twin check). A card stores the user's chat message (first 280 characters) as the payment's words, never a model-written note; a money-in card stores no words. Goal amounts may come from `spending`, as goal cards are editable suggestions (as the goal drafter does today).
  - A words-only person label extends `rule_set` to accept `category: ""` (my call): `setLabel` already supports it for the #235 cards; today `rule_set` with `category: null` calls `removeLabel` and drops the note (`actions.ts` ~640 to 658). Schema, `applyAction` and its undo change; nothing else.
  - Tools reuse the existing privacy-shaped producers (`loadPack`, `loadReportData` with `buildReport`, `runLookup`, `packPurchase`, `maskPeople`, `loadTold`), never raw rows, so the #199 masking and the two privacy switches hold without new rules.
- **Open assumptions:**
  - The production run on Péter's real account needs Péter to log in for the script (or run it himself). The persona half runs unattended. Resolve before wave 3.
  - #263 rebuilds the empty-chat suggestions; this issue only stops attaching template chips to answers and leaves `chipsFor` and its route alone. If #263 deletes the route, `chipsFor` goes with it there.

## Intent and constraints

Péter's 6 Dec test: Moosa answers with the same template paragraph whatever is asked, can't take simple actions, and leaks topics across a thread. The #224 production check found 27 of 28 answers written by code. Root cause found while designing (see validation): `mistral-large-latest` is now a reasoning model whose `message.content` is an array of `thinking` and `text` blocks, and `readContent` in `lib/llm.ts` only accepts a string. Every Ask Moosa model call therefore fails, retries and falls back to `templateAnswer`.

Exit gate (from the issue, unchanged): a scripted 60-turn run on production, on Péter's account and on the persona. 40 questions (the 5 screenshot ones verbatim): at least 38 answered by the model (logged `by=model`), correct, median under 8 s, every number traceable to a tool result. 15 action sentences: each gives one confirm card or one sharp clarifying question, each change is undoable and shows on every screen without a manual refresh. 5 topic switches with zero leaks. `templateAnswer`, the `ASK_*` paragraphs and the after-answer template chips are deleted.

Constraints: the privacy rules in `docs/CONSENT.md` "Ask Moosa (chat)" row hold (AI switch off means nothing goes to an AI; calendar switch off means no calendar-derived facts; a person's name never reaches the model; the stored undo is never sent). PR #260's 25 s budget is the outer limit. Anti-goals: a chatty report generator (long paragraphs of numbers), invented numbers, a change made without a tap.

## Proposed design

### Turn flow (`askMoosa` keeps its signature; `answerFor` is rewritten)

1. Gates stay, as gates, not answers: rate limit (`ASK_BUSY`), too long (`ASK_TOO_LONG`), AI switch off (`ASK_AI_OFF`). They log `by=gate`. These are refusals to run, not templated answers to a question.
2. Context: `loadPack` (today, moment, month in numbers, goals, patterns, told, habits, up to 40 recent purchases, all already masked and switch-aware) plus `withViewing` (what is open on screen). Goes in as the first user message as JSON, as today.
3. History: the thread's last 10 turns, at most 4000 characters, messages within 30 minutes of each other (today 6 turns, 1200 characters, 5 minutes). Cards go as their question and title only, as `turnOf` does now. Tool results are not kept in history; the model reads again.
4. Agent loop (`runAgent` in `lib/moosa/agent.ts`): system prompt is `TONE_RULES` plus the Moosa agent rules (below). Up to 4 tool rounds with `parallel_tool_calls: true`; on round 5 `tool_choice` forces `reply`. Each tool call is validated with its zod schema; invalid arguments go back to the model as a tool error, not a crash.
5. The turn ends when the model calls `reply({ body, suggestions })`. `body` is 1 to 1200 characters, light markdown; `suggestions` are up to 3 follow-ups in the user's words.
6. Number guard: every number in `body` must appear in the pack or in a tool output of this turn (`guardWhy`, today checking `{pack, report, found}`, now checking `{pack, tools: [...outputs]}`). Read tools hand out totals, shares and counts already worked out, so the model has no reason to add up. On a violation, one retry with the offending numbers named; a second failure ends in the honest error.
7. Delivery: the answer first (`type: "answer"`, body, `reason`, suggestions), then any cards in the order the write tools made them (`type: "proposal"`, `asked: seq`). A card's own `body` is the card's line. Cards are still validated by `moosaProposalSchema` before delivery.
8. Failure: any timeout (20 s for the loop, inside the 25 s budget), Mistral error or second guard failure gives the one canned line `ASK_ERROR = "I couldn't reach my brain just now, try again."` with `reason: "unavailable"`, `by=error`.
9. Log line, no user content: `[moosa] ask <reason> by=<model|gate|error> steps=<n> tools=<names> ms=<n>`.

Agent rules (system prompt, beyond `TONE_RULES`): answer what was asked and nothing else; as short as the question needs (one sentence for "how much at Wolt", a short list for "top categories"); every number from a tool; read before you change; a change is only ever proposed through a write tool, never claimed as done; one clarifying question when a change is ambiguous; decide from the conversation whether the message continues the last topic or starts a new one, and never carry a period, shop or focus into a new topic; a payment to a person is not a purchase unless the user said so; no advice on investing, loans or financial products, and say so in your own words; off-topic gets one friendly line back to money and days; offer the obvious next step after answering; reply in the user's language (en or hu).

### `lib/llm.ts`

- `readContent` accepts `content` as a string or as an array of blocks and joins the `text` blocks, ignoring `thinking`. This also fixes every other `generateStructured` caller that ever points at a reasoning model.
- New `chatWithTools({ model, temperature, messages, tools, toolChoice, signal })` returns `{ message, toolCalls }` or throws on HTTP or timeout. No retries inside; the loop owns the budget. The API key check and `[llm]` logging match `generateStructured`.

### Tool contract (`lib/moosa/tools/types.ts`), shared by both wave-1 tool tasks

```ts
type ToolCtx = { userId: string; at: Date; today: string; lang: Lang; calendar: boolean;
  pack: AskPack; refs: AskRefs; history: HistoryTurn[]; question: string };
type ReadTool<A> = { kind: "read"; name: string; description: string; args: ZodType<A>;
  run(args: A, ctx: ToolCtx): Promise<Record<string, unknown>> };
type WriteTool<A> = { kind: "write"; name: string; description: string; args: ZodType<A>;
  card(args: A, ctx: ToolCtx): Promise<{ card: MoosaCard } | { ask: string }> };
```

Purchases, goals, patterns and money in are named by short refs (`p1`, `g2`, ...) held in `ctx.refs`, as the pack does today. Read tools add the refs they hand out; write tools resolve refs to ids and refuse unknown ones with `{ ask }` (returned to the model as the tool result, so it asks the user). A write tool's success goes back to the model as `{ shown: card.title }`. Read outputs are capped (30 rows, about 4000 characters) and say when they are cut.

### Read tools (`lib/moosa/tools/read.ts`)

| Tool | Answers | Built on |
| --- | --- | --- |
| `spending(from, to, focus?, compareFrom?, compareTo?)` | totals, per category and shop with shares, biggest, likely impulse buys with why, busiest days with what was going on, per weekday, "usual" | `loadReportData` + `buildReport` data (not `templateAnswer`) |
| `purchases(from, to, shop?, category?, min?, max?, timeOfDay?, label?, uncategorised?)` | filtered list with count and sum | `loadPurchases` + `packPurchase` + `maskPeople`, splits at your part |
| `day(date)` | one day: score and its reasons, check-in feel and tags, workouts, calendar per switch, purchases | `runLookup` `day` |
| `pauses()` | the last 10 Pauses | `runLookup` `pauses` |
| `told(query)` | what the user told Moosa, across history | `loadTold` + `toldRefsFor` |

Goals, patterns, habits, month and today stay in the pack, not tools. Balance (#270), commitments (#266) and day plans (#268) are added as read tools when each lands on main.

### Write tools (`lib/moosa/tools/write.ts`), each producing an existing action

| Tool | Action | Issue case |
| --- | --- | --- |
| `categorise(purchase, category, note?)` | `payment_set` (out) | "that 140 000 transfer was rent" |
| `categorise_shop(purchase, category, note?)` | `rule_set` (every purchase like it, remembered) | "cooltour bar is going out, categorise everything from there" |
| `label_person(purchase, words)` | `rule_set` with `category: ""` (extended, see decisions) | label a person |
| `purchase_context(purchase, kind, note?)` | `purchase_context` | "that was a treat" |
| `goal_add(goal)` / `goal_update(goalRef, goal)` / `goal_remove(goalRef)` | goal actions, `createGoalSchema`; the model picks the goal ref, no guessing | "rename my fast food goal to 12 000 a week", #252, #254, #248 |
| `purchase_add(amount, merchant, category, date)` / `purchase_remove(purchase)` | `purchase_add` / `purchase_remove` | "add a 3 500 Ft cash lunch yesterday" |
| `split(purchase, amount?, sentAmount?, sentDate?, sentWord?)` / `split_remove` | `split` / `split_remove`; the server matches money in, a picker when several fit | shared bills |
| `trip_rename(group, name)` | `group_set` | trips |
| `checkin(date, feel, tags)` | `checkin_set` | check-ins |
| `budget(amount)` | `budget_set` | budget |
| `pattern_answer(patternRef, verdict)` | `pattern_answer` | patterns |
| `money_in_set(amount?, date?, word?, category)` | `payment_set` (in); server match, picker when several fit | what money in was |
| `undo_last()` | the latest undoable result, as `change.ts` finds it today (`undoes: seq`) | "undo that" |

Goal sizing: the agent rules say to read `spending` for the goal's category before proposing a limit, so goals come from real spending (#240 builds on this). "Less" drafts a limit per the #230 decision (#248). A calendar event (#268), marking an insight done (#266) and setting the balance (#270) are added as write tools when each lands.

### Deleted

`templateAnswer`, `ownDataQuestion`, `adviceLike`, `focusIn`, `askedPeriod` and their uses (`report.ts`); `ASK_TASK`, `askSchema`, `NO_LOOKUP`, `NO_ACTION`, `ASK_FALLBACK`, `ASK_REDIRECT`, `ASK_NO_ADVICE`, `ASK_NOT_IN_DATA`, `ASK_NO_DATA`, `ASK_GOAL_CLARIFY`, `todayPending`, `suggestionsFor`, the Clef topic call, `repliesToClarify`, `repliesToGoalClarify`, `moneyInAsked`, the after-answer chips, the goal-drafter and `changeFor` routes from ask (`goal-draft.ts` stays for the goal chat; `change.ts` keeps the helpers tools reuse, its own model call goes), the `act.ts` proposal routing that the write tools replace. Tests of deleted code go with it.

### Mobile

`ChatBubble` renders `**bold**`, `- ` and `1. ` lines for Moosa's messages (a small parser in `components/moosa/`, no new dependency); anything else shows as plain text. `moosaAnswerSchema.body` max 1200. Cards, Undo, the typing indicator and the suggestions row are unchanged.

## Design validation

Inspected: `ask.ts` (`answerFor` 1158 to 1451, `askMoosa`, `loadPack`, `guardWhy`), `llm.ts`, `llm-seam.ts`, `packages/shared/src/moosa.ts` (14 action types, proposal and answer schemas), `actions.ts` and `confirm.ts` exports (`applyAction`, `confirmAction`, `undoAction`, `refreshLater` on success), `lookup.ts` (`LookupDeps`, `runLookup`), `report.ts` exports, `money/store.ts` `maskPeople`, `routes/moosa-suggestions.ts`, `dotwire.ts` (`askLater` entry), mobile `moosa.tsx` and `ChatBubble.tsx`, `ask-live.ts`, `docs/CONSENT.md` Ask Moosa row, and the #262 comments from #263, #265, #266, #268.

Ran:
- Probe 1, function calling, "how was my november what categories did i spend the most on?" with two fake tools, 3 runs each: large 3.0 to 4.4 s (reasoning blocks, tables, emoji, computed a total and a 41% share not in the tool output); medium 1.16 to 1.21 s; small 1.08 to 1.50 s. All three picked the right tool.
- Probe 2, today's JSON-schema call on `mistral-large-latest`, 3 runs: `content` was an array `thinking,text` every time (4.1 to 6.8 s). `readContent` returns undefined for that, which explains the template fallbacks. `mistral-large` is used nowhere else (`rg`).

Predictions, not yet observed: medium follows the "numbers only from tools" rule well enough to pass the guard at least 38 times in 40; Hungarian answers hold up on medium; latency with real tool outputs (larger payloads) stays under 8 s median. The live script settles all three; if medium falls short, `ASK_MODEL` goes to large and the step cap to 3.

## Interaction and verification handoff

- **`askMoosa` ← `dotwire.ts` `askLater`:** signature unchanged. Check: existing dotwire webhook tests pass.
- **`answerFor` → `deliver`:** answer message then proposal messages. Mobile `moosa.tsx` already renders both kinds in order. Check: an agent test with a fake `chatWithTools` asserts one answer plus two cards delivered in order with valid schemas.
- **Write tools → `confirm.ts`:** cards carry existing action shapes, so `confirmAction`, `doAction` and `undoAction` need no change. Check: per write tool, card built from refs passes `moosaProposalSchema`, confirming it through `confirmAction` with fake deps applies the action and the undo restores it; unknown ref returns `{ ask }`.
- **Read tools → model payload privacy:** a test builds a fixture user with a person payment named "GASPAR ANNA", an uncategorised purchase, a calendar event title and a stored undo, runs every read tool with both switches on and off, and asserts no person name, no title (switch off: no calendar facts), no uncategorised shop name and no undo payload appears in any message sent to the fake model.
- **Guard:** a reply with a number absent from tool outputs is retried once and then ends in `ASK_ERROR`; a reply quoting a tool's total passes.
- **`readContent`:** unit test with array content returns the joined text; string content unchanged.
- **Shared `moosaAnswerSchema`:** body 1200 accepted, 1201 rejected; mobile typecheck passes.
- **`ChatBubble`:** bold and both list kinds render; a stray `**` shows as text.
- **Live script (`ask-live.ts`):** 40 questions, 15 actions (confirms each card, checks the change on a REST screen endpoint, then undoes), 5 topic switches. It measures `ms` per turn itself (send to answer) and infers `by` from the body (`ASK_ERROR` and the three gate lines are known strings; anything else is the model), with no change to the answer contract. Steps and tools come from the server log: locally from the API's stdout, on production from one log command the user runs. Number tracing is enforced by the guard and proven by its test. Runs locally first (port 3001), then on production after the user deploys.
- **Grounding:** per write tool, a card whose amount, merchant or trip name is absent from the user's words is refused with `{ ask }`; "add a 3,5 ezer cash lunch yesterday" passes.
- **Money in:** two matching incomes give the code-written picker and nothing about them in the model's messages (privacy test covers it).
- **Still unverified:** whether #263's merge changes how `d.thread` reads history (its comment says no change needed); Péter's account access for the production run.
