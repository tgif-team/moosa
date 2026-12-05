# Hackathon mode

Several people (each with their own Claude) push to this repo at the same time. Speed matters, but nobody's work gets lost.

## Start of every request: know the current state first

Before acting on anything the user asks, catch up, so work starts from what is true now:

1. `git fetch --all --prune`, then look at `origin/main` and every remote branch: what is new, what is ahead of main, what would conflict with the user's branches.
2. GitHub: open pull requests, and the issue list (who has claimed what, what is closed, what is unassigned).
3. The living documents: `docs/MVP.md` (scope, decisions), `docs/FEATURES_LATER.md` (ideas and where each one went), `docs/SCORE.md` (score design), `docs/DEMO.md` if present, and the user's local `REVIEW_LATER.md` if one exists.
4. Say in two or three lines what changed since last time and what it unblocks, then start working.

Keep them current as you go: a new idea from the user is routed (existing issue, new issue, or a tier in `docs/FEATURES_LATER.md`) and logged in that file's routing log; a local `REVIEW_LATER.md`, if the user keeps one, is updated after every request and every pull.

## Git

- Commit on your own after every working change: small, focused commits with a short imperative message (`add login form`, `fix room list crash`).
- Stage only the files you changed (`git add <paths>`), never `git add -A` blindly. Never commit `.env*`, secrets, keys, or build output.
- Before pushing: `git pull --rebase`, then push to the current branch. Push after each commit so teammates see it quickly.
- Stay on the current branch. Don't create branches, switch branches, or open PRs unless asked.
- Never force-push, `git reset --hard`, `git clean`, rebase pushed commits, or otherwise rewrite shared history.
- Merge/rebase conflict: resolve it keeping both sides' intent. If the right resolution is unclear, stop and ask instead of guessing.
- Don't commit code that fails to build or type-check when a quick check exists; say so if you skipped it.
- Hard skip coauthoring and keep commit messages in one line.

## Finished work goes to GitHub

- When a task or issue that belongs to your user is complete, tested and working, push it to its feature branch on GitHub straight away (`feat/<issue-number>-<short-name>`), without waiting to be asked. Never to `main`.
- "Tested and working" means you ran it: the tests, type-check and lint pass, and the real thing was exercised (the endpoint called, the screen opened, the extension loaded), not only the source read.
- After pushing, open a pull request from the feature branch to `main` (never merge it yourself): what is in it, what was verified, what the team should look at before merging, and `Closes #<issue>`. If the branch builds on another unmerged branch, say which PR to merge first.
- Then close the issue with a comment naming the branch and the pull request. A closed issue means "shipped to its branch with a PR open"; whether it is on `main` is shown by the PR.
- Unfinished or untested work stays local; say so plainly instead of pushing it.

## Issues

- When creating a GitHub issue, end the title with a recommended person: `<title> [rec: <first name>]`. Pick from the Team table in `README.md` by matching the task to what each person is good at. Two people only when the task really needs both: `[rec: Márk + Péter]`.
- It is a recommendation, not an assignment: don't set the assignee unless the user asks. People claim issues by assigning themselves.
- If one person would be recommended for most open issues, say so to the user instead of piling everything on them.
- **Every problem you find gets its own issue, no matter how small:** a bug, wrong or unclear text, a flaky test, a gap in a feature, something broken on `main` that isn't yours. If you aren't fixing it in your current change, open an issue for it (several small ones can share one issue as a checklist).
- **The team doesn't read pull request descriptions.** Never leave something a person has to act on, decide or check only in a PR description, a commit message or chat: put it in an issue too. A PR description only says what is in the PR.

## Working style

- Ship the smallest thing that works for the demo; skip polish nobody asked for.
- Prefer touching few files to keep conflicts with teammates rare.

## Where new features go

- API: new file `apps/api/src/routes/<feature>.ts` exporting a Hono router, mounted with one `.route("/<feature>", x)` line in `apps/api/src/app.ts`.
- DB: new file `packages/db/src/tables/<feature>.ts`, re-exported with one line in `packages/db/src/schema.ts`. Run `pnpm db:push`.
- Shared zod schemas: `packages/shared/src/<feature>.ts`, re-exported from `index.ts`.
- Mobile: `apps/mobile/app/(app)/<feature>.tsx`, components in `apps/mobile/components/<feature>/`.
- Adding a dependency: announce it to the team. On a `pnpm-lock.yaml` conflict, take theirs and rerun `pnpm install`.
