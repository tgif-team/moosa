# Handoff: #173 + #135 + bank add-on, Today in one request

Use custom-implementation to execute the reviewed plan through superpowers:subagent-driven-development and its usual follow-on flow.

- **Repository/workspace:** /Users/pasztor-mark/Projects/moosa (github.com/tgif-team/moosa). Work in place; no worktree.
- **Branch/base revision:** feat/173-week-load-speed, equal to origin/main 5066ff8 at handoff. Run git fetch and confirm before changing files. If main moved, fast-forward or ask.
- **Approved spec:** docs/superpowers/specs/2026-12-05-today-one-request-design.md
- **Reviewed plan:** docs/superpowers/plans/2026-12-05-today-one-request.md (8 tasks, approved by Márk)
- **Artifact transfer:** the spec, the plan and this handoff are uncommitted in this checkout. Commit them first, alone: `add today one-request design and plan`.
- **Current stage:** execution not started. Start at Task 1: baseline timings on the current code, before any change.

## Locked decisions

- One request, `GET /api/review/today`: 28 range items plus 7 full days.
- It scores from stored decisions only. A background step then:
  1. refreshes calendars;
  2. runs the AI decisions;
  3. re-stores changed days;
  4. upgrades the Yesterday and Today insights;
  5. sends one `refreshLater`.
- A rules write never replaces an llm insight with the same fingerprint (#135).
- `refreshBankOnOpen` uses `budgetMs: 0`.
- Phone: one query under `reviewKey`. A file cache seeds it as stale `initialData` and is cleared on sign-out.
- The optimistic answer and the purchase placeholder keep working.
- `REVIEW_CACHE_VERSION` is not bumped.

## Repository rules

- Follow CLAUDE.md (repo) and ~/.claude/CLAUDE.md.
- Commits: local, one line, no Co-Authored-By, Claude-Session or any other trailer. Stage only the files you changed.
- Never push, never open a PR, never touch GitHub issues. Márk decides after the final review.
- No code comments at all, not even shortcut notes.
- One implementer at a time: lefthook typechecks the whole workspace.
- Live runs use API port 3001. Check `lsof -iTCP:3001` first and never stop another session's server.
- Márk runs server and SSH commands himself. Give him the SQL or the commands.

## Roles

- **Orchestrator:** Sonnet 5.5.
- **Coders:**
  - Haiku 5.5 for Tasks 2, 5, 6 and 7.
  - Sonnet 5.5 for Tasks 3 and 4.
  - Escalate from Haiku to Sonnet after two failed attempts at the same test.
- **Testing:** Opus 5.5 for Tasks 1 and 8.
- **Task reviewers:** Sonnet 5.5 for Tasks 2, 5, 6 and 7; Opus 5.5 for Tasks 3 and 4.
- **Final whole-branch review:** Opus 5.5.
- Resolve exact model IDs from the runtime.

## Verification

- Run `pnpm typecheck`, `pnpm lint`, `pnpm --filter @moosa/api test` (after `pnpm db:up`) and `pnpm --filter @moosa/mobile test`, plus each task's named tests.
- Record timings in docs/superpowers/2026-12-05-today-timings.md:
  - before (Task 1) and after (Task 8);
  - local, cold and warm cache.
- Deployed timings only if Márk supplies a persona session cookie. Deployed "after" numbers come after merge.
- Task 8: run the live checklist on the simulator against the local API.

## Ledger

docs/superpowers/2026-12-05-today-one-request-ledger.md

## Blockers and uncertainty

- No persona cookie for the deployed API yet.
- Task 4's refresh assertion should reuse the seam in apps/api/test/moosa/refresh.test.ts.
- Nothing has been run yet. Every plan claim about the new code is a prediction.

## Execution

Load the normal Superpowers execution skill and keep its briefs, reports, reviews, fix loops, completion records and recovery defaults. Each subagent supplies one short progress bullet, added to the ledger through the wrapper. Continue the usual review, verification and branch-finishing flow afterward, but stop before any push or PR and hand Márk the commands.
