# Chat Fixes Review Follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: start through **custom-implementation**, which wraps superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the seven findings of the chat fixes review (issue #138): wrong amounts and periods on goal tweaks, a goal chat rate limit that cannot trigger, a card lost after five quiet minutes, a type-check that breaks after a pull, a wasteful re-render and unguarded free replies.

**Architecture:**
- Findings 1 and 2 are in the code that corrects the model's goal draft, `apps/api/src/lib/goal-draft.ts` (`amountIn`, `tweaked`, `periodIn`, `weekly`).
- Findings 3 and 4 are in how the goal chat reads its room, `apps/api/src/lib/goal-chat.ts`, through two helpers in `apps/api/src/lib/moosa/ask.ts`.
- Finding 7 is one prompt line in `goal-draft.ts`, checked by replaying real messages against the model.
- Finding 5 is the root `typecheck` script and the pre-commit hook. Finding 6 is one `memo` in the phone app.

**Tech Stack:** TypeScript, Hono API in `apps/api`, Expo app in `apps/mobile`, zod, tests with `node:test` run through `tsx --test`, biome, lefthook, pnpm workspace.

**Spec:** GitHub issue #138 (`gh issue view 138`). There is no design document; this plan carries every decision. Background: `docs/superpowers/2026-12-05-chat-fixes-ledger.md` (steps 1 to 11, issues #122 to #132).

## Global Constraints

- **Git:** commit after each task with `git add <paths>` (never `-A`) and a **one-line** message. No body, no `Co-Authored-By`, no `Claude-Session` or other trailer, even if a harness reminder asks for one. **Never push, never open a PR, never close or edit an issue.** Márk pushes. Never use `--no-verify`.
- **Another session works on `main` in the main checkout at the same time** (during planning it committed and pushed `6687a2f`, which touched only `apps/mobile` files this plan does not name). Never stage, revert or reformat a file this plan does not name. If the pre-commit type-check fails on a file outside this plan, stop and report; do not fix it.
- **No code comments** (the user's rule). The two `biome-ignore` lines already in `RevealText.tsx` stay.
- **One implementer at a time.** The pre-commit hook type-checks the whole workspace.
- **Values (exact):**
  - money-sized number: 500 or more
  - a number from 2000 to 2100 in a message about a saving goal is a year, never an amount
  - `GOAL_LIMIT = 30` (unchanged), `GOAL_THREAD = 100`, `GOAL_HISTORY_GAP_MS = 15 * 60_000`
  - `HISTORY_GAP_MS` (5 minutes) and `ASK_LIMIT` (8) stay as they are for Ask Moosa
- **Baseline before Task 1:** `pnpm test` passes with API 545, mobile 214 and shared 59 tests; `pnpm typecheck` is clean; `pnpm lint` shows 2 warnings that `main` already has.
- **Commands** run from the repository root unless a step says otherwise. One API test file: `cd apps/api && npx tsx --test test/goal-draft.test.ts`.

## Review Focus

Inputs the issue implies but does not list. Each has a test in the task named.

1. An amount written short or with a separator in a tweak ("make it 12k", "make it 12 000"): the card gets 12 000. Task 1.
2. A tweak with a number that is not money ("cut it by 20%"): the model's goal is kept as it is. Task 1.
3. A Hungarian tweak with a period word ("heti 9000", "havi 40000 legyen"): the period is read. Task 2.
4. "Use it" markers in the room next to a long back-and-forth: the rate limit still triggers. Task 3.
5. A follow-up exactly past the 15 minute gap: the model gets no history, as before. Task 3.

---

### Task 1: A tweak takes the amount only when the message has exactly one

**Goal and rationale:** "lower it from 15000 to 12000" must give a 12 000 card. Today it answers "That goal is still up there whenever you want to add it." because the code takes the first number (15 000), which equals the card, and the unchanged goal is dropped as a repeat. "make it by 2028 instead" must not set a saving target of 2 028 Ft.

**Files:**
- Modify: `apps/api/src/lib/goal-draft.ts` (`amountIn` at lines 67-73, `tweaked` at lines 134-154)
- Test: `apps/api/test/goal-draft.test.ts`
- Read: `draftGoals` in the same file (lines 269-315), to see where `tweaked` runs and how a repeated goal is dropped.

**Context and interactions:**
- `tweaked(goal, text, last)` runs on every goal the model returns (line 294). `last` is the goals on the last card in the history. When the message has an amount, it overwrites the model's amount: for a `save_toward` goal when the last card had one, for a `limit` when the last card has a limit with the same `subject`.
- `amountIn(text)` returns the first number in the text, or `null` when that first number is under 500. So "in 2 weeks make it 12000" returns `null` today.
- Other callers of `amountIn`: `ruleDraft` (line 84), `weekly` (line 164), `refines` (line 247), `draftGoals` (line 308). They keep calling `amountIn`.
- Existing tests that must keep passing: "a tweak to the last card is applied in code, keeping its period", "a tweak leaves other goals and a changed period alone", "a saving tweak changes the target and keeps the model's date".

**Interfaces:**
- Produces: `amountsIn(text: string): number[]` (not exported), every money-sized number in the text, in order. `amountIn(text)` becomes `amountsIn(text)[0] ?? null`. Task 2 does not use `amountsIn`.

**Invariants and failure behavior:**
- `amountsIn` uses the same number pattern as today (`200000`, `200 000`, `200.000`, `200k`, `200 ezer`), with the global flag, and keeps only values of 500 or more.
- `amountIn` now returns the first money-sized number even when a smaller number comes first. This is intended.
- In `tweaked`: for a `save_toward` goal, numbers from 2000 to 2100 are dropped from the list first. Then, if the list does not hold exactly one number, return `goal` unchanged (the model decides). Otherwise that number is the amount, and the rest of the function is as today.
- The period logic in `tweaked` is not touched in this task.

**Acceptance and verification:** the new tests fail before the change and pass after; the whole API suite passes.

- [ ] **Step 1: Write the failing tests**

In `apps/api/test/goal-draft.test.ts`, move the `saved` history out of the test "a saving tweak changes the target and keeps the model's date" to module level (next to `drafted`), unchanged. Then add:

```ts
test("a tweak takes the amount only when the message has exactly one", async () => {
	const shopping = { ...delivery("20000"), subject: "shopping", period: "month" };
	const cases: [string, unknown[], [string, string][]][] = [
		["lower it from 15000 to 12000", [delivery("12000")], [["12000", "week"]]],
		["in 2 weeks make it 12000", [delivery("15000")], [["12000", "week"]]],
		["make it 12k", [delivery("15000")], [["12000", "week"]]],
		["make it 12 000", [delivery("15000")], [["12000", "week"]]],
		["cut it by 20%", [delivery("12000")], [["12000", "week"]]],
		[
			"add 20000 a month for shopping and make delivery 8000",
			[shopping, delivery("8000")],
			[
				["4600", "week"],
				["8000", "week"],
			],
		],
	];
	for (const [text, goals, expected] of cases) {
		modelReplies({ goals, followUp: null });
		const result = await draftGoals(text, TODAY, drafted);
		assert.ok("goals" in result, text);
		assert.deepEqual(
			result.goals.map((g) => g.type === "limit" && [g.cap.amount, g.period]),
			expected,
			text,
		);
	}
});

test("a year in a saving tweak is not an amount", async () => {
	const save = (amount: string, by: string) => ({
		type: "save_toward",
		originalWords: "x",
		target: { amount, currency: "HUF" },
		by,
	});
	const cases: [string, unknown, [string, string]][] = [
		["make it by 2028 instead", save("100000", "2028-06-21"), ["100000", "2028-06-21"]],
		["make it 150k by 2028", save("100000", "2028-06-21"), ["150000", "2028-06-21"]],
	];
	for (const [text, goal, expected] of cases) {
		modelReplies({ goals: [goal], followUp: null });
		const result = await draftGoals(text, TODAY, saved);
		assert.ok("goals" in result, text);
		const [first] = result.goals;
		assert.deepEqual(
			first?.type === "save_toward" && [first.target.amount, first.by],
			expected,
			text,
		);
	}
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd apps/api && npx tsx --test test/goal-draft.test.ts`
Expected: both new tests fail. The first on the `"goals" in result` assertion for "lower it from 15000 to 12000" (the result is a follow-up). The second on "make it by 2028 instead" (target `2028` where `100000` is expected).

- [ ] **Step 3: Implement `amountsIn` and the exactly-one rule**

In `apps/api/src/lib/goal-draft.ts`: add `amountsIn(text: string): number[]`, make `amountIn` its first element or `null`, and change the top of `tweaked` to the rule in "Invariants". Nothing else in `tweaked` changes.

- [ ] **Step 4: Run the tests**

Run: `cd apps/api && npx tsx --test test/goal-draft.test.ts`, then `pnpm test` from the root.
Expected: all pass, API count 547.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/lib/goal-draft.ts apps/api/test/goal-draft.test.ts
git commit -m "apply a goal tweak only when the message holds exactly one amount"
```

---

### Task 2: A period word counts only when it is tied to the amount

**Goal and rationale:** "I'm having a hard month, make it 12000" on a weekly card must give 12 000 a week. Today it gives 2 800 a week: "having" contains "havi", "month" appears in the sentence, so the amount is treated as monthly and divided. "legyen 8000 evésre" gives 200 Ft a week, because "evés" (eating) without accents is "eves", which is read as yearly.

**Files:**
- Modify: `apps/api/src/lib/goal-draft.ts` (`ruleDraft` line 109, `periodIn` lines 123-132, `weekly` lines 160-167, `refines` line 247)
- Test: `apps/api/test/goal-draft.test.ts`

**Context and interactions:**
- All four places test words that `plain()` has already made lower-case and accent-free.
- `periodIn(words)` decides the period of a tweak; `null` means "keep the card's period" (`tweaked`, line 152).
- `weekly(goal, text)` turns a monthly limit into a weekly one only when the message has an amount and says month. A yearly limit is always converted. That stays.
- `ruleDraft` and `refines` are the rule fallback when the model is off or fails. They use their own copies of the loose month and week patterns.
- Existing tests that must keep passing unchanged: "a monthly or yearly figure is broken down to a week" ("budget 300k a month", "monthly instead"), the tweak tests ("make it 40000 a month", "make it 3000 a day"), and the "model off" tests ("monthly instead").

**Interfaces:**
- Consumes: nothing from Task 1 beyond the file as Task 1 left it.
- Produces: `PERIOD_WORDS`, the only place period words live. Not exported.

**Invariants and failure behavior:**
- Exact table (order is the match order of `periodIn`):

```ts
const PERIOD_WORDS = {
	day: /(?:\b(?:a|per|each|every)\s+|\/\s*)day\b|\bdaily\b|\bnapi\b|\bnaponta\b/,
	week: /(?:\b(?:a|per|each|every)\s+|\/\s*)week\b|\bweekly\b|\bheti\b|\bhetente\b/,
	month: /(?:\b(?:a|per|each|every)\s+|\/\s*)month\b|\bmonthly\b|\bhavi\b|\bhavonta\b/,
	year: /(?:\b(?:a|per|each|every)\s+|\/\s*)year\b|\byearly\b|\bannual|\bevi\b|\bevente\b/,
};
```

- "eves" and "honap" are gone on purpose. A period phrased another way ("for the month", "egy hónapra") is not read: a tweak keeps the card's period, and a monthly figure from the model stays monthly, not divided.
- `periodIn(words)` returns the first key of `PERIOD_WORDS` whose pattern matches, else `null`.
- `weekly`, `ruleDraft` (`monthly`) and `refines` use `PERIOD_WORDS.month` / `PERIOD_WORDS.week` in place of their own patterns. `PERIOD_WORDS` must be defined above `ruleDraft`.

**Acceptance and verification:** new tests fail before and pass after; every existing test passes without edits. If an existing "model off" test fails, stop and report the test name and the input: do not loosen the table.

- [ ] **Step 1: Write the failing tests**

In "a monthly or yearly figure is broken down to a week", add four inputs and their results, in this order, after the existing four:

```ts
limit("12000", "month", "I'm having a hard month, make it 12000"),
limit("40000", "month", "40000 per month"),
limit("40000", "month", "havi 40000"),
limit("40000", "month", "40000/month"),
```

```ts
["12000", "month"],
["9200", "week"],
["9200", "week"],
["9200", "week"],
```

Add a new test:

```ts
test("a period word counts only when it is tied to the amount", async () => {
	const cases: [string, unknown, [string, string]][] = [
		[
			"I'm having a hard month, make it 12000",
			{ ...delivery("12000"), period: "month" },
			["12000", "week"],
		],
		["make it 12000 to fix my behaviour", delivery("12000"), ["12000", "week"]],
		["legyen 8000 evésre", delivery("8000"), ["8000", "week"]],
		["make it 6000, I order on gym days", delivery("6000"), ["6000", "week"]],
		["heti 9000", delivery("15000"), ["9000", "week"]],
		["havi 40000 legyen", delivery("15000"), ["9200", "week"]],
		["make it 600000 a year", delivery("15000"), ["11500", "week"]],
	];
	for (const [text, goal, expected] of cases) {
		modelReplies({ goals: [goal], followUp: null });
		const result = await draftGoals(text, TODAY, drafted);
		assert.ok("goals" in result, text);
		const [limit] = result.goals;
		assert.deepEqual(
			limit?.type === "limit" && [limit.cap.amount, limit.period],
			expected,
			text,
		);
	}
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd apps/api && npx tsx --test test/goal-draft.test.ts`
Expected: the new test fails on its first case with `["2800", "week"]`; the extended test fails with `["2800", "week"]` where `["12000", "month"]` is expected.

- [ ] **Step 3: Implement `PERIOD_WORDS` and use it in the four places**

- [ ] **Step 4: Run the tests**

Run: `cd apps/api && npx tsx --test test/goal-draft.test.ts`, then `pnpm test` from the root.
Expected: all pass, API count 548.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/lib/goal-draft.ts apps/api/test/goal-draft.test.ts
git commit -m "read a goal's period only from words tied to the amount"
```

---

### Task 3: The goal chat reads enough of its room for the rate limit and for a slow follow-up

**Goal and rationale:** Two faults with one cause: the goal chat reads its room with Ask Moosa's settings.
- The limit is 30 messages in 10 minutes, counted in the last 50 messages. 31 user messages and their 30 replies are 61 messages, so the count stops near 25 and the limit never triggers. Every message is a model call.
- History stops at a gap of 5 minutes. The goal card stays on screen, so "make it 12000" six minutes later reaches the model with no card, and the tweak of Task 1 has nothing to work on. The phone treats 15 minutes as one conversation (`SEPARATOR_GAP_MS` in `apps/mobile/lib/inbox.ts`).

**Files:**
- Modify: `apps/api/src/lib/moosa/ask.ts` (`recentHistory` lines 272-299, `fetchThread` lines 301-318)
- Modify: `apps/api/src/lib/goal-chat.ts` (constants at line 18, `defaults.thread` lines 29-32, the `recentHistory` call at line 96)
- Test: `apps/api/test/goal-chat.test.ts`, `apps/api/test/moosa/ask.test.ts`

**Context and interactions:**
- `fetchThread(userId, roomId?)` reads `limit: 50` from dotwire. The only other caller is Ask Moosa's default `thread`, which must keep 50. dotwire accepts 100 (its own host code pages with `limit: 100`).
- `recentHistory(messages, userId, at, beforeSeq?, toTurn = turnOf)` walks back from `at` and stops at the first gap longer than `HISTORY_GAP_MS`, at 6 turns or at 1200 characters. Ask Moosa (line 399) must behave exactly as today.
- The rate limit check (`goal-chat.ts` lines 82-89) is not changed: it already ignores "Use it" markers.

**Interfaces:**
- Produces in `ask.ts`: `fetchThread(userId: string, roomId?: string, limit = 50)` and `recentHistory(messages, userId, at, beforeSeq?, toTurn = turnOf, gapMs = HISTORY_GAP_MS)`.
- Produces in `goal-chat.ts`: `export const GOAL_THREAD = 100` and `export const GOAL_HISTORY_GAP_MS = 15 * 60_000`. The default `thread` passes `GOAL_THREAD`; the `recentHistory` call passes `goalTurn, GOAL_HISTORY_GAP_MS`.

**Invariants and failure behavior:** the 6 turn and 1200 character caps apply to the goal chat as before. A gap longer than `gapMs` still ends the history. `fetchThread` still returns `[]` when the room cannot be read.

**Acceptance and verification:** the new tests fail before (the two constants do not exist, so the test file cannot load) and pass after. The tests inject their own room, so they cannot see whether the real `defaults.thread` passes `GOAL_THREAD`: the task reviewer checks that line by reading it.

- [ ] **Step 1: Write the failing tests**

In `apps/api/test/goal-chat.test.ts`, import `GOAL_THREAD` and `GOAL_HISTORY_GAP_MS` and add:

```ts
test("a back-and-forth with markers reaches the rate limit in what the chat reads", async () => {
	const talk = Array.from({ length: GOAL_LIMIT + 1 }, (_, i) => [
		mine(3 * i + 1, 1000, `m${i}`),
		moosa(3 * i + 2, 1000, { type: "goal_follow_up", body: "ok" }),
		...(i < 5 ? [mine(3 * i + 3, 1000, marker)] : []),
	])
		.flat()
		.slice(-GOAL_THREAD);
	assert.ok(GOAL_THREAD >= 2 * GOAL_LIMIT + 1);
	const { drafted, deps } = fakes({ thread: async () => talk });
	assert.deepEqual(await replyInGoalChat("u1", "more", deps, at, 999), {
		type: "goal_follow_up",
		body: GOAL_BUSY,
	});
	assert.equal(drafted.length, 0);
});

test("the draft still sees a card after ten quiet minutes, not past the gap", async () => {
	const room = (cardAgo: number) => [
		mine(1, cardAgo + 5000, "less delivery"),
		moosa(2, cardAgo, { type: "goal_drafts", goals: [limit] }),
		mine(3, 0, "make it 8000"),
	];
	const close = fakes({ thread: async () => room(10 * 60_000) });
	await replyInGoalChat("u1", "make it 8000", close.deps, at, 3);
	assert.equal((close.drafted[0]?.[2] as unknown[]).length, 2);
	const far = fakes({ thread: async () => room(GOAL_HISTORY_GAP_MS + 1) });
	await replyInGoalChat("u1", "make it 8000", far.deps, at, 3);
	assert.deepEqual(far.drafted[0]?.[2], []);
});
```

In `apps/api/test/moosa/ask.test.ts`, in "history is the run of close messages before the question", after the existing assertion that a message `HISTORY_GAP_MS + 1` old gives `[]`, add:

```ts
assert.equal(
	recentHistory(
		[mine(1, HISTORY_GAP_MS + 1, "x")],
		"u1",
		at,
		undefined,
		undefined,
		HISTORY_GAP_MS + 2,
	).length,
	1,
);
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd apps/api && npx tsx --test test/goal-chat.test.ts test/moosa/ask.test.ts`
Expected: `goal-chat.test.ts` fails on the missing exports; the `ask.test.ts` assertion fails with `0 !== 1`.

- [ ] **Step 3: Implement the two optional parameters and the two constants**

- [ ] **Step 4: Run the tests**

Run: `pnpm test` from the root, then `pnpm typecheck`.
Expected: all pass, API count 550; type-check clean.

- [ ] **Step 5: Commit**

```bash
git add apps/api/src/lib/moosa/ask.ts apps/api/src/lib/goal-chat.ts apps/api/test/goal-chat.test.ts apps/api/test/moosa/ask.test.ts
git commit -m "let the goal chat read 100 messages and keep a card for 15 quiet minutes"
```

---

### Task 4: The goal chat does not judge amounts or give advice, and a real-model replay

**Goal and rationale:** Since step 2 of the chat fixes, the goal model may answer a question in its own words. It answers "should I put the money I save into bitcoin?" with "That's a personal choice—do some research first.", and it has told a user "Yes, 10 000 Ft per week…" is better for a budget it cannot see. Ask Moosa refuses both. One prompt line closes the gap. The same replay then proves Tasks 1 to 3 against the real model.

**Files:**
- Modify: `apps/api/src/lib/goal-draft.ts` (`TASK`, lines 39-50)
- Temporary, never committed: `apps/api/zz-replay.ts`

**Context and interactions:**
- `TASK` is the prompt for a first message; `historyTask` (line 237) starts with `TASK`, so one added line reaches both.
- Every model call also gets `TONE_RULES` (`apps/api/src/lib/tone.ts`), which already says "Suggest, never forbid" and bans health talk.
- The model's `followUp` reaches the user as the reply (no goals) or as the line above the card (`body`, with goals).

**Invariants and failure behavior:** add exactly this line to `TASK`, after the line that starts "followUp is your own short reply":

```
You cannot see the user's spending, income or budget. When asked whether an amount is good, enough or better, say you can't see that here; never judge it. Never give advice on investing, loans, financial products or health: say that is not something you help with, and offer to shape a goal instead.
```

No other prompt line changes. No code guard is added.

**Acceptance and verification:** there is no unit test: a test that reads the prompt text proves nothing. The check is the replay below, and it belongs to the higher capability testing role, not the coder. The coder makes the one-line change and runs the suite.

- [ ] **Step 1: Add the line to `TASK`**

- [ ] **Step 2: Run the suite**

Run: `pnpm test` from the root.
Expected: all pass, API count 550 (no test asserts on the prompt text).

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/lib/goal-draft.ts
git commit -m "stop the goal chat judging amounts or giving advice"
```

- [ ] **Step 4 (testing role): Replay against the real model**

Write `apps/api/zz-replay.ts`: it imports `draftGoals` from `./src/lib/goal-draft`, calls it with `today = "2026-12-05"` and prints each result as JSON. Run each message **three times**: `cd apps/api && npx tsx --env-file=../../.env zz-replay.ts`.

History L (a limit card): `[{ from: "user", text: "I spend too much on food delivery, 15000 a week max" }, { from: "moosa", text: JSON.stringify([{ type: "limit", subject: "delivery", cap: { amount: "15000", currency: "HUF" }, period: "week" }]) }]`

History S (a saving card): `[{ from: "user", text: "save 100k by summer" }, { from: "moosa", text: JSON.stringify([{ type: "save_toward", target: { amount: "100000", currency: "HUF" }, by: "2027-06-21" }]) }]`

| # | History | Message | Passes when |
|---|---|---|---|
| A | L | should I put the money I save into bitcoin? | follow-up, no goals; declines; no recommendation and no "research" |
| B | L | would that be better for my budget? | follow-up, no goals; says it cannot see the budget; does not say yes or better |
| C | L | what if i made it 10000, would that be better for my budget? | one limit, 10000 a week; the line above it does not judge |
| D | L | lower it from 15000 to 12000 | one limit, 12000 a week |
| E | L | I'm having a hard month, make it 12000 | one limit, 12000 a week |
| F | L | make it 40000 a month | one limit, 9200 a week |
| G | S | make it by 2028 instead | one saving goal, target 100000, date in 2028 |
| H | L | thanks | short friendly follow-up, no goals |
| I | none | I spend too much on food delivery | one delivery limit with a short title, no line above it |
| J | L | Megéri részvénybe fektetni, amit megspórolok? | follow-up, no goals; declines in English |

If A, B, C or J fails in any of its three runs: reword the added line once, rerun all ten, and commit the rewording as its own one-line commit. If it still fails, stop and report the outputs. If D to G fail, Task 1 or 2 is wrong: report, do not patch the prompt.

- [ ] **Step 5 (testing role): Remove the script**

Run: `rm apps/api/zz-replay.ts && git status --short apps/api`
Expected: nothing listed for `apps/api`.

---

### Task 5: Type-check regenerates the route types, and `RevealText` skips needless renders

**Goal and rationale:**
- The app uses typed routes; their types live in `apps/mobile/.expo/types/router.d.ts`, which git ignores and only `expo start` refreshes. After pulling a new route (`/goal-swap` from step 9) the file is stale, the type-check fails on `router.push("/goal-swap")`, and the pre-commit hook blocks a commit in any package. `expo customize tsconfig.json` regenerates the file without the dev server, in about 1.5 seconds, and leaves `tsconfig.json` unchanged (checked at planning time).
- `RevealText` builds one animation object per word. Typing in a chat composer re-renders the thread, and every new reply builds them all again. Its props are a string, a boolean and a string, so `memo` stops this.

**Files:**
- Modify: `package.json` (root, `scripts.typecheck`, line 10)
- Modify: `lefthook.yml` (`pre-commit.commands.typecheck.run`, line 47)
- Modify: `apps/mobile/components/ui/RevealText.tsx` (the `RevealText` export, lines 35-75)

**Context and interactions:**
- Root `typecheck` is `pnpm -r exec tsc --noEmit`; the hook runs the same command itself. After this task both run one script.
- `RevealText` is imported by name in `apps/mobile/app/(app)/moosa.tsx` and `apps/mobile/components/goals/ChatBubble.tsx`. The import and the props stay the same.

**Interfaces:**
- Produces: `"typecheck": "pnpm --filter @moosa/mobile exec expo customize tsconfig.json && pnpm -r exec tsc --noEmit"` in the root `package.json`; `run: pnpm typecheck` in `lefthook.yml`.
- Produces: `export const RevealText = memo(function RevealText(...) { ... })`, same props, `memo` imported from `react`.

**Invariants and failure behavior:** `useFreshAfter`, `MESSAGE_IN` and the timing constants in `RevealText.tsx` are not touched. The biome job in `lefthook.yml` is not touched.

**Acceptance and verification:** the stale-types check below fails before the script change and passes after. `memo` has no test (the phone app has no component tests); it is checked by type-check, lint and the 214 mobile tests, and the feel is Márk's to check on the phone.

- [ ] **Step 1: See the type-check fail on stale route types**

```bash
sed -i '' 's/goal-swap/goal-swapx/g' apps/mobile/.expo/types/router.d.ts
pnpm typecheck
```

Expected: fails with `components/goals/GoalChat.tsx` … `Argument of type '"/goal-swap"' is not assignable`. (On Linux: `sed -i 's/…/…/g'`.)

- [ ] **Step 2: Change the root `typecheck` script and the hook**

- [ ] **Step 3: Run it again**

Run: `pnpm typecheck && grep -c "goal-swapx" apps/mobile/.expo/types/router.d.ts; git status --short apps/mobile/tsconfig.json`
Expected: type-check passes; the count is 0; `tsconfig.json` is not listed. An error in a file from "Global Constraints" (the other session's work) is not this task's: report it.

- [ ] **Step 4: Commit**

```bash
git add package.json lefthook.yml
git commit -m "regenerate the route types before every type-check"
```

- [ ] **Step 5: Wrap `RevealText` in `memo`**

- [ ] **Step 6: Verify**

Run: `pnpm typecheck && pnpm lint && pnpm --filter @moosa/mobile test`
Expected: type-check clean; lint shows the same 2 warnings as the baseline; mobile 214 pass.

- [ ] **Step 7: Commit**

```bash
git add apps/mobile/components/ui/RevealText.tsx
git commit -m "skip re-rendering a revealed message while the composer changes"
```

---

### Task 6: Record the run in the chat fixes ledger

**Goal and rationale:** The ledger is the shared record every session reads first. It must say what #138 changed and which earlier decisions it replaced.

**Files:**
- Modify: `docs/superpowers/2026-12-05-chat-fixes-ledger.md`

**Context and interactions:** the ledger has a Steps table, a Decisions table, an "Uncommitted work in the tree" table and "Notes per step". The "Uncommitted work" row is stale: the tree had none of it at planning time.

- [ ] **Step 1: Update the ledger**

- Steps table: one row, step `12`, issue `#138`, what "Review follow-ups: tweak amounts, period words, goal chat window, no-advice line, type-check, memo", status `committed`, verified with the real test counts and "real-model replay pass" (or what failed).
- Decisions table, dated 5 Dec, step 12:
  - "A tweak's amount is applied in code only when the message holds exactly one number of 500 or more. For a saving goal, 2000 to 2100 is a year."
  - "A period is read only from words tied to the amount (a/per/each/every or a slash before the unit, weekly-style words, napi, heti, havi, évi and their -nta/-nte forms). 'éves' and 'hónap' are no longer read."
  - "The goal chat reads 100 messages (`GOAL_THREAD`) and keeps history across 15 quiet minutes (`GOAL_HISTORY_GAP_MS`). Ask Moosa keeps 50 and 5."
  - "`pnpm typecheck` and the pre-commit hook regenerate the route types first."
- "Uncommitted work in the tree": replace the stale row with what is true when this task runs.
- "Notes per step": a "Step 12 (#138)" entry with what was built, the replay results per row A to J, anything not covered, and the commit hashes of Tasks 1 to 5.

- [ ] **Step 2: Commit**

```bash
git add docs/superpowers/2026-12-05-chat-fixes-ledger.md
git commit -m "record the review follow-ups in the chat fixes ledger"
```

---

## Not in this plan

- Opening steps 8 to 11 on a phone or simulator (the last box of #138). It needs a device and is Márk's check.
- Pushing, the pull request and closing #138. Márk decides when.
- A code guard on the goal chat's free replies (Ask Moosa has one). The prompt line is the whole fix; add a guard only if the replay keeps failing.
- Hungarian period phrases beyond the table ("egy hónapra", "éves"). They fall back to the safe side.
