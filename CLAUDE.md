# Hackathon mode

Several people (each with their own Claude) push to this repo at the same time. Speed matters, but nobody's work gets lost.

## Git

- Commit on your own after every working change: small, focused commits with a short imperative message (`add login form`, `fix room list crash`).
- Stage only the files you changed (`git add <paths>`), never `git add -A` blindly. Never commit `.env*`, secrets, keys, or build output.
- Before pushing: `git pull --rebase`, then push to the current branch. Push after each commit so teammates see it quickly.
- Stay on the current branch. Don't create branches, switch branches, or open PRs unless asked.
- Never force-push, `git reset --hard`, `git clean`, rebase pushed commits, or otherwise rewrite shared history.
- Merge/rebase conflict: resolve it keeping both sides' intent. If the right resolution is unclear, stop and ask instead of guessing.
- Don't commit code that fails to build or type-check when a quick check exists; say so if you skipped it.
- Hard skip coauthoring and keep commit messages in one line.

## Issues

- When creating a GitHub issue, end the title with a recommended person: `<title> [rec: <first name>]`. Pick from the Team table in `README.md` by matching the task to what each person is good at. Two people only when the task really needs both: `[rec: Márk + Péter]`.
- It is a recommendation, not an assignment: don't set the assignee unless the user asks. People claim issues by assigning themselves.
- If one person would be recommended for most open issues, say so to the user instead of piling everything on them.

## Working style

- Ship the smallest thing that works for the demo; skip polish nobody asked for.
- Prefer touching few files to keep conflicts with teammates rare.

## Where new features go

- API: new file `apps/api/src/routes/<feature>.ts` exporting a Hono router, mounted with one `.route("/<feature>", x)` line in `apps/api/src/app.ts`.
- DB: new file `packages/db/src/tables/<feature>.ts`, re-exported with one line in `packages/db/src/schema.ts`. Run `pnpm db:push`.
- Shared zod schemas: `packages/shared/src/<feature>.ts`, re-exported from `index.ts`.
- Mobile: `apps/mobile/app/(app)/<feature>.tsx`, components in `apps/mobile/components/<feature>/`.
- Adding a dependency: announce it to the team. On a `pnpm-lock.yaml` conflict, take theirs and rerun `pnpm install`.
