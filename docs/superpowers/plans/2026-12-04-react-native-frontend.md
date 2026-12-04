# React Native Frontend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use **custom-implementation** (wraps superpowers:subagent-driven-development) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Next.js app in `apps/web` with an Expo + Expo Router app in `apps/mobile` that does login, register, a signed-in placeholder home with realtime status, and sign out, against the unchanged Hono API.

**Architecture:** The Expo app talks to the API directly at an absolute URL (no proxy). better-auth's Expo plugin keeps the session cookie in SecureStore and the app sends it as a `Cookie` header on Hono `hc` calls and on the dotwire token fetch. The prod `web` container and Caddy catch-all go away; the API, dotwire and DB are untouched apart from the auth plugin and one extra dotwire allowed origin.

**Tech Stack:** Expo SDK 58 (`expo ~58.1.1`, `react-native 0.88.1`, `react 19.3.0`, `expo-router ~58.0.34`), better-auth `^1.7.29` + `@better-auth/expo ^1.7.29`, `expo-secure-store`, `@tanstack/react-query`, `hono/client`, `@dotwire/react` / `@dotwire/client` `^0.7.1`, pnpm 12 workspaces, Biome, TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-04-react-native-frontend-design.md`

## Global Constraints

- NO COMMITS. User instruction for this task overrides the CLAUDE.md hackathon auto-commit rule: never `git add`, `git commit`, or `git push`. Every "Commit" step below means "leave changes uncommitted and list the touched files in your report".
- Never add code comments (user's global CLAUDE.md).
- Use `rg` instead of `grep`; use `agent-browser` only for browser work (none expected here). Do not install Playwright/Puppeteer/Maestro/idb.
- App scheme: `moosa`. SecureStore prefix: `moosa`. Trusted origin on the API: `moosa://`.
- Placeholder bundle id / Android package: `com.example.moosa`.
- `API_URL = process.env.EXPO_PUBLIC_API_URL ?? (Platform.OS === "android" ? "http://10.0.2.2:3001" : "http://localhost:3001")`.
- `DOTWIRE_URL = process.env.EXPO_PUBLIC_DOTWIRE_URL ?? (Platform.OS === "android" ? "http://10.0.2.2:8080" : "http://localhost:8080")`.
- `better-auth` at `^1.7.29` in both `apps/api` and `apps/mobile` (`@better-auth/expo@1.7.29` peers `better-auth ^1.7.29`).
- No chat UI, no react-native-web/web target, no NativeWind, no EAS config, no push notifications.
- Use `npx expo install <pkg>` (run inside `apps/mobile`) for Expo-versioned packages so versions match SDK 58.
- Error fallback strings stay as in the web app: `"Login failed"`, `"Registration failed"`.
- Adding dependencies: list every new dependency in the final report so the user can announce it to the team.
- Dev stack: `pnpm db:up` starts Postgres (5433) and dotwire (8080); API runs on 3001 via `pnpm --filter @app/api dev`.

## Review Focus

1. Session survives app relaunch: after register, kill and relaunch the app, user lands on home, not login (SecureStore persistence). Owned by Task 3 (human/tester simulator check).
2. Wrong or unreachable API: login shows an error message instead of hanging or crashing. Owned by Task 3 (tester check with API stopped).
3. Signed-out user never calls `/api/chat/token`: API log shows no 401s for that route while on login/register. Owned by Task 4.
4. Register with a password under 8 chars shows a client error and makes no request. Owned by Task 3.
5. Email field does not auto-capitalize or autocorrect (`autoCapitalize="none"`, `autoCorrect={false}`, `keyboardType="email-address"`), otherwise logins fail on device keyboards. Owned by Task 3.

---

### Task 1: API accepts the Expo auth client

**Goal and rationale:** The RN app has no browser cookies and no same-origin proxy. better-auth must trust the app's scheme and use the Expo plugin so the app can sign up / sign in and send its session cookie manually. Must be done first because Tasks 3–4 depend on it.

**Files:**

- Modify: `apps/api/src/auth.ts` (the `auth` export)
- Modify: `apps/api/package.json` (dependencies)
- Modify: `.env.example` line `BETTER_AUTH_URL=...`
- Modify: `.env` (local, git-ignored, never committed) line `BETTER_AUTH_URL=...`
- Modify: `pnpm-lock.yaml` (via `pnpm install`)
- Read: `apps/api/src/routes/chat.ts`, `apps/api/src/routes/users.ts` (all routes read the session with `auth.api.getSession({ headers: c.req.raw.headers })`, so a `Cookie` header works unchanged)

**Context and interactions:**

- Today `auth` is `betterAuth({ database: drizzleAdapter(db, { provider: "pg" }), emailAndPassword: { enabled: true } })`. Browser requests came from `http://localhost:3000` through the Next rewrite, which is why `BETTER_AUTH_URL` is `http://localhost:3000` in `.env` and `.env.example`. The API is now hit directly on 3001.
- better-auth rejects cookie-bearing POSTs whose `Origin` is not trusted. The Expo client sends `expo-origin: moosa://`, which the server `expo()` plugin maps to `Origin`.
- No route changes. Webhooks, `/api/chat/*`, `/api/users`, `/api/posts` untouched.

**Interfaces:**

- Produces: `auth` with `plugins: [expo()]` (import `{ expo } from "@better-auth/expo"`) and `trustedOrigins: ["moosa://"]`. Consumed by Task 3's `authClient`.

**Invariants and failure behavior:** Email/password config unchanged. API Docker image must not pull Expo/RN (the `@better-auth/expo` Expo peers are optional; do not add them to `apps/api`).

**Acceptance and verification:** Coder runs steps below. Tester re-runs Step 2/4 curl checks.

- [ ] **Step 1: Start the dev stack and record the failing check**

Run from repo root: `pnpm db:up` then in background `pnpm --filter @app/api dev`.
Then:

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://localhost:3001/api/auth/sign-up/email \
  -H 'content-type: application/json' -H 'origin: moosa://' -H 'expo-origin: moosa://' \
  -d '{"name":"Plan Check","email":"plan-check-1@example.com","password":"password123"}'
```

- [ ] **Step 2: Confirm it fails** — Expected: `403` (invalid origin). If it is `200` already, record that in the report and continue; the check in Step 4 still must pass.
- [ ] **Step 3: Implement** — In `apps/api`: `pnpm add better-auth@^1.7.29 @better-auth/expo@^1.7.29`. In `auth.ts` add `plugins: [expo()]` and `trustedOrigins: ["moosa://"]`. Set `BETTER_AUTH_URL=http://localhost:3001` in `.env.example` and in local `.env` (leave `.env.bak` alone). Restart the API.
- [ ] **Step 4: Verify** — Same curl with a new email (`plan-check-2@example.com`) → `200`, and the response has a `set-cookie` header (`curl -si ... | rg -i '^set-cookie: .*better-auth.session_token'` prints a line). `pnpm --filter @app/api exec tsc --noEmit` exits 0.
- [ ] **Step 5: No commit** — leave uncommitted; list touched files.

---

### Task 2: Scaffold `apps/mobile` and wire it into the workspace

**Goal and rationale:** A trimmed Expo SDK 58 app that installs, type-checks, lints and bundles inside the pnpm monorepo. Proves the toolchain (pnpm isolated installs, Metro workspace resolution, TS config) before any feature code.

**Files:**

- Create: `apps/mobile/` from the SDK 58 default template, trimmed: keep `app/_layout.tsx` and `app/index.tsx` (rewrite both to a minimal `Stack` + a `Text`), `app.json`, `package.json`, `tsconfig.json`, `assets/` icon/splash images the config references. Delete template tabs, `components/`, `constants/`, `hooks/`, fonts, `scripts/reset-project.js`, and unused deps (`@expo/ui`, `expo-glass-effect`, `expo-symbols`, `expo-image`, `expo-font`, `expo-device`, `react-native-web`, `react-dom`, reanimated/worklets/gesture-handler unless expo-router requires them at SDK 58: keep whatever `expo-doctor` or a failed bundle says is needed).
- Modify: root `package.json` `scripts.dev` → `pnpm -r --parallel --filter mobile --filter @app/api dev`
- Modify: `.gitignore` (add `apps/mobile/ios/`, `apps/mobile/android/`, `.expo/`; remove `.next/` and `next-env.d.ts` lines)
- Modify: `biome.json` `files.includes`: replace `"!**/.next"` with `"!**/.expo"`, add `"!**/ios"`, `"!**/android"`
- Modify: `pnpm-workspace.yaml` only if install requires it (`allowBuilds` entries or `minimumReleaseAgeExclude` entries for blocked Expo packages)
- Modify: `pnpm-lock.yaml`

**Context and interactions:**

- Create the template with `pnpm create expo-app@latest apps/mobile --template default@sdk-58 --no-install` (or `npx create-expo-app`), then `pnpm install` from root. Do not let it run `git init` or commit.
- `apps/mobile/package.json`: `"name": "mobile"`, `"private": true`, `"main": "expo-router/entry"`, scripts `"dev": "expo start"`, `"ios": "expo run:ios"`, `"android": "expo run:android"`.
- `app.json` `expo`: `"name": "moosa"`, `"slug": "moosa"`, `"scheme": "moosa"`, `ios.bundleIdentifier` and `android.package` = `com.example.moosa`, `plugins` includes `"expo-router"` and `"expo-secure-store"`. Remove `web` section.
- `tsconfig.json`: `{"extends": "expo/tsconfig.base", "compilerOptions": {"strict": true, "paths": {"@/*": ["./*"]}}, "include": ["**/*.ts", "**/*.tsx", ".expo/types/**/*.ts", "expo-env.d.ts"]}`. Keep the template's `typescript` devDependency version so `pnpm -r exec tsc` uses it inside this package (root tsc is 7.0.2; web used its own 5.x).
- Add the runtime deps later tasks need now, so Task 3/4 coders don't touch the lockfile: `pnpm add @app/api@workspace:* @app/shared@workspace:* @tanstack/react-query hono better-auth@^1.7.29 @better-auth/expo@^1.7.29 @dotwire/client@^0.7.1 @dotwire/react@^0.7.1`, and `npx expo install expo-secure-store expo-network expo-linking expo-constants expo-web-browser`.
- If Metro cannot resolve workspace/hoisted packages under pnpm isolated mode, the spec's fallback is root `.npmrc` with `node-linker=hoisted`. Try without it first; if you add it, say so prominently in the report (repo-wide effect).

**Interfaces:**

- Produces: package `mobile` with scripts `dev`/`ios`/`android`; `@/*` path alias; deps above installed. Consumed by Tasks 3–4.

**Invariants and failure behavior:** `apps/web` still exists after this task (deleted in Task 5) and must keep type-checking. No web target.

**Acceptance and verification:**

- [ ] **Step 1: Failing check** — `pnpm --filter mobile exec expo export --platform ios --output-dir /tmp/mobile-export-check` → fails (package does not exist).
- [ ] **Step 2: Scaffold and trim** per Files/Context above; `pnpm install` from root.
- [ ] **Step 3: Verify bundle** — Same export command → exits 0 and writes a `.hbc` or `.js` bundle under `/tmp/mobile-export-check/_expo/static/js/ios/`. Then `rm -rf /tmp/mobile-export-check`.
- [ ] **Step 4: Verify repo checks** — From root: `pnpm typecheck` exits 0; `pnpm lint` exits 0 (run `pnpm biome check --write apps/mobile` first to format template files to tabs/double quotes); `pnpm --filter mobile exec expo config --type public | rg -n 'moosa'` prints the scheme and bundle id.
- [ ] **Step 5: Verify dev script** — `pnpm dev` starts both API (log shows port 3001 or no crash) and Metro (`Waiting on http://localhost:8081`); stop it.
- [ ] **Step 6: No commit** — leave uncommitted; list touched files and every dependency added.

---

### Task 3: Auth, API client, and screens

**Goal and rationale:** A user can register, log in, see their name on home, stay signed in across relaunches, and sign out. This is the core of the template.

**Files:**

- Create: `apps/mobile/lib/config.ts` → exports `API_URL: string`, `DOTWIRE_URL: string` (exact expressions in Global Constraints)
- Create: `apps/mobile/lib/auth-client.ts` → exports `authClient`
- Create: `apps/mobile/lib/api.ts` → exports `api`
- Modify: `apps/mobile/app/_layout.tsx` → root providers + protected stacks
- Create: `apps/mobile/app/login.tsx`, `apps/mobile/app/register.tsx`
- Create: `apps/mobile/app/(app)/_layout.tsx` (plain `Stack` in this task; Task 4 adds dotwire)
- Move/replace: `apps/mobile/app/index.tsx` → `apps/mobile/app/(app)/index.tsx`
- Read: `apps/web/app/login/page.tsx`, `apps/web/app/register/page.tsx`, `apps/web/app/page.tsx`, `apps/web/lib/api.ts`, `apps/web/lib/auth-client.ts` (behavior to carry over)

**Context and interactions:**

- Web used `createAuthClient()` (same origin) and `hc<AppType>("/")` through the Next rewrite. Mobile must use absolute `API_URL` and send the cookie manually.
- `authClient = createAuthClient({ baseURL: API_URL, plugins: [expoClient({ scheme: "moosa", storagePrefix: "moosa", storage: SecureStore })] })` — `createAuthClient` from `better-auth/react`, `expoClient` from `@better-auth/expo/client`, `* as SecureStore` from `expo-secure-store`.
- `api = hc<AppType>(API_URL, { headers: () => ({ Cookie: authClient.getCookie() }), init: { credentials: "omit" } })`. `AppType` via `import type { AppType } from "@app/api"` (type-only so Metro never bundles server code; `pnpm --filter mobile exec expo export` in Step 4 proves no server code got bundled).
- Root `_layout.tsx`: module-level `const queryClient = new QueryClient()`; `QueryClientProvider`; `authClient.useSession()`; while `isPending` render `null`; `<Stack screenOptions={{ headerShown: false }}>` with `<Stack.Protected guard={!session}>` containing `login` and `register` screens and `<Stack.Protected guard={!!session}>` containing `(app)`. No manual navigation after sign-in/out: the guard switch does it.
- Login: email + password `TextInput`s, submit `Pressable`, error `Text`, `Link href="/register"`. Calls `authClient.signIn.email({ email, password })`; on `error` show `error.message ?? "Login failed"`; pending label `"Logging in..."` / `"Log in"`.
- Register: name + email + password; if `password.length < 8` show `"Password must be at least 8 characters"` and do not call the API. Calls `authClient.signUp.email({ name, email, password })`; error fallback `"Registration failed"`; labels `"Creating account..."` / `"Register"`; `Link href="/login"`.
- Inputs: email `autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="emailAddress"`; password `secureTextEntry` with `autoComplete="current-password"` (login) / `"new-password"` (register); name `autoComplete="name"`. Wrap screens in `SafeAreaView` from `react-native-safe-area-context` and `KeyboardAvoidingView` (`behavior="padding"` on iOS).
- Home `(app)/index.tsx`: `authClient.useSession()` → `Text` "Signed in as {session.user.name}" and a "Sign out" `Pressable` calling `authClient.signOut()`. Task 4 adds the realtime line.
- Styling: plain `StyleSheet.create`, minimal (centered column, padding 24, gap 12, bordered inputs, dark button with white text, disabled opacity 0.5). Accessibility: `accessibilityRole="button"` on pressables, `accessibilityLabel` on inputs.
- Network errors (API down): better-auth returns `{ error }` rather than throwing in most cases; also wrap the call in `try/catch` and show the fallback string so the button never stays stuck in pending.

**Interfaces:**

- Consumes: Task 1's server (`expo()` plugin, `moosa://` trusted). Task 2's package and deps.
- Produces: `API_URL`, `DOTWIRE_URL` (`lib/config.ts`); `authClient` (`lib/auth-client.ts`); `api` (`lib/api.ts`, typed `hc<AppType>`); route group `app/(app)/` with `_layout.tsx` that Task 4 edits.

**Invariants and failure behavior:** Signed-out users can only reach `login`/`register`; signed-in users only `(app)`. Pending button never stays stuck after an error. No chat UI.

**Acceptance and verification:**

- Coder: Steps 1–4 (static and bundle checks).
- Tester (higher capability): Step 5 in the iOS simulator. Interactive typing can't be automated with the allowed tools, so the tester either drives it by hand-off to the user or verifies via `xcrun simctl io booted screenshot` plus Metro logs and the API-side checks below, and reports exactly which scenarios were observed vs. not.

- [ ] **Step 1: Failing check** — `pnpm --filter mobile exec tsc --noEmit` after creating `app/login.tsx` that imports `@/lib/auth-client` before `lib/auth-client.ts` exists → fails with "Cannot find module '@/lib/auth-client'".
- [ ] **Step 2: Implement** the files above.
- [ ] **Step 3: Static checks** — root `pnpm typecheck` exits 0, `pnpm lint` exits 0. `rg -n '"@app/api"' apps/mobile --glob '*.ts*'` shows only `import type` lines.
- [ ] **Step 4: Bundle check** — `pnpm --filter mobile exec expo export --platform ios --output-dir /tmp/mobile-export-check` exits 0; `rg -c 'drizzle|node:crypto|@hono/node-server' /tmp/mobile-export-check -g '*.js' -g '*.hbc'` finds nothing (no server code bundled). Remove the dir.
- [ ] **Step 5: Simulator (tester)** — With `pnpm db:up` and API running: `pnpm --filter mobile ios` builds and launches. Expected, in order: login screen renders with no red box; register a new user → home shows "Signed in as <name>"; terminate (`xcrun simctl terminate booted com.example.moosa`) and relaunch (`xcrun simctl launch booted com.example.moosa`) → still on home; sign out → login; log in → home; wrong password → error text; register with 7-char password → client error and no request in API log; stop API and try login → error text, button re-enabled. Screenshot each state you could reach to the scratchpad and list unreached ones.
- [ ] **Step 6: No commit** — leave uncommitted; list touched files.

---

### Task 4: Dotwire realtime wiring

**Goal and rationale:** Feature screens can use `useRoom`/`useTyping` with zero setup. Home shows one realtime status line to prove the wiring end to end; it is not a chat surface.

**Files:**

- Modify: `apps/mobile/app/(app)/_layout.tsx` → wrap `Stack` in `DotwireProvider`
- Modify: `apps/mobile/app/(app)/index.tsx` → add realtime status line
- Modify: `compose.yaml` dotwire `environment`: add `Cors__AllowedOrigins__1: http://localhost:8080` directly under the existing `Cors__AllowedOrigins__0` line
- Create (only if needed): polyfill import at the top of `apps/mobile/app/_layout.tsx` (see guidance)
- Read: `apps/web/components/chat-app.tsx` lines 266–269 (old `dotwireOptions`) and `RoomView` (`useRoom` usage); `node_modules/.pnpm/@dotwire+client@0.7.1/node_modules/@dotwire/client/dist/index.d.ts` (`DotwireClientOptions`); `apps/api/src/routes/chat.ts` `GET /token` (returns `{ token }`, adds caller to lobby and inbox rooms, 401 when signed out)

**Context and interactions:**

- Web used `tokenUrl: "/api/chat/token"`, which needs browser `credentials: 'include'`. Mobile uses the supported `getAccessToken` option instead.
- Options object (module-level constant in `(app)/_layout.tsx`): `{ baseUrl: DOTWIRE_URL, getAccessToken: async () => (await parseResponse(api.api.chat.token.$get())).token }` (`parseResponse` from `hono/client`; it throws on non-2xx).
- `DotwireProvider` lives only in `(app)/_layout.tsx`, which is mounted only when signed in, so the token route is never called anonymously.
- Home: `const { status } = useRoom(LOBBY_ROOM_ID, { history: 0 })` (`LOBBY_ROOM_ID` from `@app/shared`) → `Text` "Realtime: {status}". If `history: 0` is rejected by the hook's types/runtime, use `history: 1` and ignore messages.
- RN WebSocket sends `Origin: http://localhost:8080` (its target's origin); the user believes dotwire checks origins, hence the `compose.yaml` addition. Recreate dotwire after editing: `docker compose up -d --wait dotwire`.
- Hermes risks from the spec: `@dotwire/client` decodes JWTs via `atob` + `TextDecoder` when `Buffer` is missing; `hono/client` uses `URL`/`URLSearchParams`. If the simulator shows `TextDecoder` undefined, add `text-encoding` polyfill (prefer `npx expo install fast-text-encoding` or equivalent) imported first in root `_layout.tsx`; if URL errors appear, add `react-native-url-polyfill/auto`. Add only what an observed error requires, and report it.

**Interfaces:**

- Consumes: `api`, `DOTWIRE_URL` (Task 3), `GET /api/chat/token` (unchanged).
- Produces: `DotwireProvider` context available to every screen under `app/(app)/`.

**Invariants and failure behavior:** Token failure (401/network) → `getAccessToken` throws → status shows a non-ready value; no crash, no red box. Signed-out screens never mount the provider.

**Acceptance and verification:**

- [ ] **Step 1: Failing check** — In the simulator (from Task 3's build, Metro running) home has no realtime line; record a screenshot.
- [ ] **Step 2: Implement** per above; edit `compose.yaml` and recreate dotwire.
- [ ] **Step 3: Static checks** — `pnpm typecheck`, `pnpm lint` exit 0; `docker compose config -q` exits 0.
- [ ] **Step 4: Simulator (tester)** — Signed in: home shows "Realtime: ready" within ~10 s; screenshot. API log shows `GET /api/chat/token` 200. Sign out and sit on login for 30 s: API log shows no `/api/chat/token` requests. Stop dotwire (`docker compose stop dotwire`) while on home: status leaves `ready`, app does not crash; restart it (`docker compose start dotwire`) and status returns to `ready`. If status never reaches `ready`, capture the Metro log and the dotwire container log (`docker compose logs dotwire --since 2m`) and report the hub upgrade response before changing anything else.
- [ ] **Step 5: No commit** — leave uncommitted; list touched files and any polyfill added.

---

### Task 5: Remove Next.js and update deploy and docs

**Goal and rationale:** No Next.js left in the repo; prod compose and Caddy no longer reference a web container; prod dotwire accepts the native WebSocket origin; teammates' Claude sessions know where mobile features go.

**Files:**

- Delete: `apps/web/` (entire directory)
- Modify: `compose.prod.yaml` — delete the `web:` service block; remove `- web` from `caddy.depends_on`; add `Cors__AllowedOrigins__1: https://chat.${DOMAIN:?set DOMAIN}` directly under dotwire's `Cors__AllowedOrigins__0`
- Modify: `Caddyfile` — delete the `handle { reverse_proxy web:3000 }` block in the main-domain site; keep `handle /api/*` and the `chat.` site unchanged
- Modify: `.dockerignore` — replace `**/.next` with `**/.expo`
- Modify: `CLAUDE.md` "Where new features go" — replace the `Web:` line with `- Mobile: apps/mobile/app/(app)/<feature>.tsx, components in apps/mobile/components/<feature>/.`
- Modify: `pnpm-lock.yaml` (via `pnpm install` after deletion)

**Context and interactions:**

- `apps/api/Dockerfile` does not reference `apps/web` (verified); only `apps/web/Dockerfile` did, and it is deleted with the folder.
- Prod webhooks go to `https://$DOMAIN/api/dotwire/*`, still routed by Caddy's `/api/*` handle.
- `biome.json` and `.gitignore` were already updated in Task 2.

**Interfaces:**

- Consumes: Task 2's root `dev` script already points at `mobile`.

**Invariants and failure behavior:** API, dotwire, DB services in both compose files otherwise unchanged. Do not edit the global `~/.claude/CLAUDE.md`.

**Acceptance and verification:**

- [ ] **Step 1: Failing check** — `rg -n 'apps/web|web:3000|NEXT_PUBLIC|from "next|\.next' --glob '!docs/**' --glob '!pnpm-lock.yaml' --glob '!node_modules/**' .` prints matches.
- [ ] **Step 2: Implement** per Files; `pnpm install` from root.
- [ ] **Step 3: Verify references gone** — Same `rg` prints nothing (any remaining hit must be explained in the report). `rg -n '"web"|/web' pnpm-lock.yaml` prints nothing for the old package.
- [ ] **Step 4: Verify configs** — `DOMAIN=example.com POSTGRES_PASSWORD=x BETTER_AUTH_SECRET=x DOTWIRE_ISSUER=x DOTWIRE_AUDIENCE=x DOTWIRE_PRIVATE_KEY_PEM=x DOTWIRE_PUBLIC_KEY_PEM=x DOTWIRE_WEBHOOK_SECRET=x DOTWIRE_POSTGRES_PASSWORD=x DOTWIRE_POSTGRES_APP_PASSWORD=x DOTWIRE_ENCRYPTION_KEY=x docker compose -f compose.prod.yaml config -q` exits 0. `docker run --rm -v "$PWD/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2 caddy adapt --config /etc/caddy/Caddyfile --adapter caddyfile` exits 0 (use `adapt`, not `validate`: validate tries to load `/certs/ca.pem`, which doesn't exist outside the stack). `docker build -t api-check -f apps/api/Dockerfile .` succeeds and the image has no Expo (`docker run --rm api-check sh -c 'ls /repo/node_modules/.pnpm | grep -ci expo'` prints `0`); then `docker rmi api-check`.
- [ ] **Step 5: Verify repo checks** — `pnpm typecheck`, `pnpm lint` exit 0; `pnpm dev` still starts API + Metro.
- [ ] **Step 6: No commit** — leave uncommitted; list touched/deleted files.

---

## Not verifiable in this plan

- Release build against a real `https://$DOMAIN`: no deployed domain is known; prod is verified at config level only (Task 5 Step 4). A local `DOMAIN=localhost` stack does not count (simulator doesn't trust Caddy's internal CA).
- Android emulator: defaults are set (`10.0.2.2`) but no task runs Android; report as unverified unless an emulator is available.
- Interactive simulator flows depend on whether the tester can type into the simulator; anything not observed must be reported as unverified, and the user can run Task 3 Step 5 / Task 4 Step 4 by hand.
