# Replace the Next.js frontend with a React Native (Expo) app

- Work: delete `apps/web` (Next.js) and add `apps/mobile`, an Expo + Expo Router app with login, register, and a signed-in placeholder home screen, with the API client, better-auth session, React Query and dotwire client already wired so feature screens can use them directly.
- Scope: `apps/web` (removed), `apps/mobile` (new), `apps/api/src/auth.ts`, `apps/api/package.json`, root `package.json`, `compose.yaml`, `compose.prod.yaml`, `Caddyfile`, `.env.example`, `.gitignore`, `.dockerignore`, `biome.json`, project `CLAUDE.md`, `pnpm-lock.yaml`.
- Locked decisions:
  - Expo SDK 58 + Expo Router + plain `StyleSheet` (user picked approach A): file-based routes like the old Next pages, official better-auth Expo integration, no styling build tooling to break in the pnpm monorepo.
  - No chat UI. Chat is infrastructure for the product idea; the 800-line `chat-app.tsx` is deleted, not ported. Dotwire client wiring stays so a feature can call `useRoom` without setup (user confirmed).
  - Target is simulator builds, later signed/compiled builds. No browser target: the prod `web` container and Caddy catch-all route are removed.
  - No commits: everything stays uncommitted for the user to review (user instruction for this task, overrides hackathon auto-commit).
- Open assumptions:
  - `@dotwire/client` (SignalR) runs under Hermes. Its JWT decode falls back to `atob` + `TextDecoder` when `Buffer` is missing; if `TextDecoder` is absent, a polyfill is needed.
  - `hono/client` `URLSearchParams`/`URL` usage works on RN 0.88; if not, add `react-native-url-polyfill/auto`.
  - pnpm 12 isolated installs work with Expo SDK 58 autolinking/Metro without `node-linker=hoisted`. Fallback: root `.npmrc` `node-linker=hoisted` (pnpm has no per-package linker setting), which affects the whole repo and must be called out to the team.
  - Dotwire likely enforces `Cors__AllowedOrigins` on WebSocket upgrades (user believes it does). RN's WebSocket sends `Origin` equal to the target's own origin (`http://localhost:8080` dev, `https://chat.$DOMAIN` prod), which matches neither configured value. So the plan adds `Cors__AllowedOrigins__1: http://localhost:8080` to `compose.yaml` and `Cors__AllowedOrigins__1: https://chat.${DOMAIN:?set DOMAIN}` to `compose.prod.yaml` (additive; the existing entries stay). Verify by realtime status reaching `ready` in dev; if it still fails, inspect the hub upgrade response before changing anything else.
  - Prod end-to-end (release build against a real `https://$DOMAIN`) is verified only at config level (`docker compose -f compose.prod.yaml config`, no leftover `web` references) unless a deployed domain is available; a local `DOMAIN=localhost` stack does not count because the simulator does not trust Caddy's internal CA. (Claude's call.)
  - `minimumReleaseAge` in pnpm may block very recent Expo packages; if install refuses, add exclusions the same way `pnpm-workspace.yaml` already does for `@dotwire/*`.

## Intent and constraints

The repo is a hackathon starter template. The product idea needs a native mobile app, so the frontend becomes React Native. Chat (dotwire, `/api/chat/*`, `dms` table) stays in the backend as reusable realtime infrastructure; there will be no chat surface.

Success:

- `pnpm dev` starts the API and the Expo dev server; `pnpm --filter mobile ios` builds and launches the app in the iOS simulator (Android emulator via `android`).
- A user can register, log in, see a signed-in home screen showing their name and the realtime connection status, close and reopen the app and still be signed in, and sign out.
- `pnpm typecheck` and `pnpm lint` pass.
- A release build pointed at `https://$DOMAIN` works against the prod stack without the `web` service.

Goals: smallest app that proves auth, typed API calls, and realtime wiring end to end; same "where new features go" convention for the team.

Non-goals: chat screens, notifications UI, a web build (react-native-web), EAS project setup and signing config, push notifications, design system/theming, NativeWind.

Anti-goals: breaking the API's existing routes and auth for other clients; making the backend depend on the mobile app; adding dependencies the three screens do not need.

## Approaches

- **A. Expo + Expo Router, plain `StyleSheet` (chosen).** File routes mirror the old Next pages; `@better-auth/expo` stores the session in SecureStore; `expo run:ios` gives compiled simulator builds and `expo prebuild`/EAS gives signed builds later.
- B. Same as A with NativeWind. Keeps Tailwind class names but adds Babel/Metro/Tailwind config that commonly breaks in pnpm workspaces; not worth it for three screens, can be added later.
- C. Bare React Native CLI. Full native control but no file routing, no ready better-auth integration, manual signing and monorepo setup. Rejected as slower with no gain.

## Proposed design

### `apps/mobile` (new, package name `mobile`)

Created from the Expo SDK 58 default template, then trimmed to what is listed here (drop template tabs, demo components, fonts, `@expo/ui`, reanimated demo code). Keep dependencies the router needs.

Dependencies added beyond the trimmed template: `@app/api` (workspace, types only), `@app/shared` (workspace), `@dotwire/client`, `@dotwire/react`, `@tanstack/react-query`, `better-auth@^1.7.29`, `@better-auth/expo@^1.7.29`, `expo-secure-store`, `expo-network` and the other `@better-auth/expo` peers (`expo-linking`, `expo-constants`, `expo-web-browser` come with the template), `hono`. Use `npx expo install` for Expo-versioned packages.

`app.json`: `"scheme": "moosa"`, `"name"`/`"slug"` generic, iOS `bundleIdentifier` and Android `package` set to a placeholder like `com.example.moosa` (builder's call; required for `expo run:*`).

Files:

- `lib/config.ts`
  - `API_URL = process.env.EXPO_PUBLIC_API_URL ?? (Platform.OS === "android" ? "http://10.0.2.2:3001" : "http://localhost:3001")`
  - `DOTWIRE_URL = process.env.EXPO_PUBLIC_DOTWIRE_URL ?? (Platform.OS === "android" ? "http://10.0.2.2:8080" : "http://localhost:8080")`
  - Dev defaults match the existing ports: API `server.ts` port 3001, dotwire `compose.yaml` `127.0.0.1:8080`. Release builds set both env vars to `https://$DOMAIN` and `https://chat.$DOMAIN` at build time.
- `lib/auth-client.ts`
  - `createAuthClient({ baseURL: API_URL, plugins: [expoClient({ scheme: "moosa", storagePrefix: "moosa", storage: SecureStore })] })` from `better-auth/react` + `@better-auth/expo/client`.
- `lib/api.ts`
  - `hc<AppType>(API_URL, { headers: () => ({ Cookie: authClient.getCookie() }), init: { credentials: "omit" } })`. `AppType` via `import type` from `@app/api` (type-only, so Metro never bundles server code).
- `app/_layout.tsx`
  - `QueryClientProvider` with a module-level `QueryClient`.
  - `const { data: session, isPending } = authClient.useSession()`; render nothing (or splash) while pending.
  - `Stack` with `Stack.Protected guard={!session}` around `login` and `register`, and `Stack.Protected guard={!!session}` around `(app)`.
- `app/login.tsx`, `app/register.tsx`
  - `TextInput`s (email/password, plus name on register; `secureTextEntry`, `autoCapitalize="none"`, `autoComplete`/`textContentType` set), error text, a pressable submit with pending state, link to the other screen via `expo-router` `Link`.
  - Call `authClient.signIn.email` / `authClient.signUp.email` exactly as the web pages did (same fields, same error fallback strings "Login failed" / "Registration failed"). On success nothing to navigate: the session updates and `Stack.Protected` switches stacks.
  - Register keeps the 8-character minimum: client check before submit (better-auth enforces it server side too).
- `app/(app)/_layout.tsx`
  - Wraps the signed-in stack in `DotwireProvider` with `{ baseUrl: DOTWIRE_URL, getAccessToken: async () => (await parseResponse(api.api.chat.token.$get())).token }`. Mounted only when signed in, so the token route never sees an anonymous request.
- `app/(app)/index.tsx` (placeholder home)
  - Shows "Signed in as {name}", a realtime status line from `useRoom(LOBBY_ROOM_ID, { history: 0 })` `status` (proves dotwire end to end; not a chat surface), and a Sign out button calling `authClient.signOut()`.
- `tsconfig.json` extends `expo/tsconfig.base` with `strict: true` and `@/*` path alias, so `pnpm -r exec tsc --noEmit` covers it.
- `package.json` scripts: `dev: expo start`, `ios: expo run:ios`, `android: expo run:android`.
- Native `ios/` and `android/` folders are generated (Continuous Native Generation) and git-ignored.

### API (`apps/api`)

- `auth.ts`: add `plugins: [expo()]` from `@better-auth/expo` and `trustedOrigins: ["moosa://"]`. Email/password config unchanged.
- `package.json`: `better-auth` to `^1.7.29`, add `@better-auth/expo@^1.7.29`.
- No route changes. `/api/chat/token`, `/api/chat/rooms`, `/api/chat/dms`, `/api/users`, `/api/posts`, dotwire webhooks all stay.

### Repo, deploy and docs

- Delete `apps/web` entirely (pages, components, `lib`, `public`, `Dockerfile`, `AGENTS.md`, `README.md`, `next.config.ts`, `components.json`).
- Root `package.json` `dev`: `pnpm -r --parallel --filter mobile --filter @app/api dev`.
- `compose.prod.yaml`: remove the `web` service and `web` from `caddy.depends_on`.
- `Caddyfile`: remove the `handle { reverse_proxy web:3000 }` block; the main domain serves only `/api/*`. `chat.` block unchanged.
- `.env.example`: `BETTER_AUTH_URL=http://localhost:3001` (the API is now hit directly instead of through Next's `/api` rewrite on 3000).
- Dotwire origins: add `Cors__AllowedOrigins__1: http://localhost:8080` in `compose.yaml` and `Cors__AllowedOrigins__1: https://chat.${DOMAIN:?set DOMAIN}` in `compose.prod.yaml`, because RN WebSockets send their target's own origin and dotwire is believed to check it. Existing `__0` entries stay.
- `.gitignore`: add `apps/mobile/ios/`, `apps/mobile/android/`, `.expo/`; drop the Next entries.
- `.dockerignore`: replace `**/.next` with `**/.expo`.
- `biome.json`: replace `!**/.next` with `!**/.expo`, `!**/ios`, `!**/android`; keep `!**/public` harmlessly or drop it.
- `CLAUDE.md` "Where new features go": replace the Web line with `Mobile: apps/mobile/app/(app)/<feature>.tsx, components in apps/mobile/components/<feature>/.`

### Failure behavior

- Wrong/unreachable `API_URL`: auth calls return an error object; login/register show the message (fallback strings above). Session check failing leaves the user on login.
- Token route 401 or network error: `getAccessToken` throws (`parseResponse` throws on non-2xx); dotwire reports a non-ready status, which the home screen shows. No crash.
- Expired session: `useSession` returns null, `Stack.Protected` sends the user back to login.

## Design validation

Inspected:

- All of `apps/web` (pages, `chat-app.tsx`, `lib/*`, `next.config.ts`, Dockerfile): the only backend contracts the web app used are better-auth endpoints under `/api/auth/*`, `GET /api/chat/rooms`, `POST /api/chat/dms`, `GET /api/users`, `GET /api/chat/token` (via dotwire `tokenUrl`), and the Next `/api/:path*` rewrite to `localhost:3001`.
- `apps/api/src/app.ts`, `auth.ts`, `routes/chat.ts`, `routes/users.ts`, `server.ts`, `dotwire.ts`: auth reads cookies from request headers via `auth.api.getSession({ headers })`, so a manual `Cookie` header from the Expo client is accepted the same way browser cookies were.
- `@dotwire/client@0.7.1` `dist/index.d.ts`: `getAccessToken?: () => string | Promise<string>` is a supported alternative to `tokenUrl` (which needs browser `credentials: 'include'`). `dist/index.js`: `window` use is guarded by `typeof window !== "undefined"`; JWT decode uses `Buffer` else `atob` + `TextDecoder`. Transport is `@microsoft/signalr` websockets with skipNegotiation by default.
- `compose.yaml`: dotwire dev on `127.0.0.1:8080`, webhooks to `127.0.0.1:3001` directly (not via Next), so removing Next does not break dev webhooks. `compose.prod.yaml`: webhooks go to `https://$DOMAIN/api/dotwire/*`, which Caddy still routes to `api`.
- Registry (ran `npm view`): `expo` latest `58.1.1`; `expo-template-default@sdk-58` pins `react@19.3.0`, `react-native@0.88.1`, `expo-router ~58.0.34`; `@better-auth/expo@1.7.29` peers `better-auth ^1.7.29`, `expo-secure-store >=12.5.0`, `expo-network >=8.0.7`, `expo-linking`, `expo-constants`, `expo-web-browser`. Repo currently has `better-auth ^1.7.26` and `react 19.3.0`.

Not run: nothing about the proposed app has been built or executed. RN compatibility of `@dotwire/client`, `hono/client`, and pnpm isolated installs with Expo are predictions (see Open assumptions).

## Interaction and verification handoff

| Surface / source symbol                           | Current expectation                   | Intended behavior / contract                                                            | Consumer updates                                        | Check and expected result                                                                               | Evidence / still unverified                                           |
| ------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `auth` in `apps/api/src/auth.ts`                  | Browser cookies via same-origin proxy | Also accepts Expo client: `expo()` plugin, `trustedOrigins: ["moosa://"]`               | `apps/mobile/lib/auth-client.ts`                        | Register + login from simulator succeed; `GET /api/auth/get-session` with app's cookie returns the user | Plugin API from `@better-auth/expo` docs/peers; unverified at runtime |
| `api` (`hc<AppType>`) in `apps/mobile/lib/api.ts` | Web used `hc("/")` + Next rewrite     | Absolute `API_URL`, `Cookie: authClient.getCookie()` per request, `credentials: "omit"` | `(app)/_layout.tsx` token fetch; future feature screens | `tsc` passes with typed routes; token call returns `{ token }` when signed in, throws on 401            | `URLSearchParams` support on RN 0.88 unverified                       |
| `GET /api/chat/token` in `routes/chat.ts`         | Called by dotwire with browser cookie | Unchanged route; called through `api` with Cookie header                                | `DotwireProvider getAccessToken`                        | Home shows realtime status reaching `ready`                                                             | dotwire under Hermes unverified (`TextDecoder`)                       |
| `DotwireProvider` / `useRoom`                     | Mounted inside `ChatApp`              | Mounted in `app/(app)/_layout.tsx` only when signed in                                  | Home status line; future features                       | Status `ready` with dev compose up; signed-out user never hits token route (no 401s in API log)         |                                                                       |
| `Stack.Protected` routing in `app/_layout.tsx`    | Next pages `/`, `/login`, `/register` | Signed out: login/register only; signed in: `(app)` only                                | All screens                                             | Sign in moves to home; sign out returns to login; relaunch keeps session (SecureStore)                  |                                                                       |
| Root `dev` script                                 | `--filter web --filter @app/api`      | `--filter mobile --filter @app/api`                                                     | Team workflow                                           | `pnpm dev` starts API on 3001 and Metro                                                                 |                                                                       |
| `compose.prod.yaml` `web`, `Caddyfile` catch-all  | Next container behind Caddy           | Removed; Caddy serves `/api/*` and `chat.` only                                         | Prod deploy                                             | `docker compose -f compose.prod.yaml config` validates; no `web` references remain (`rg -n "web:3000    | apps/web                                                              | NEXT_PUBLIC" .`) |     |
| `BETTER_AUTH_URL` in `.env.example`               | `http://localhost:3000` (Next origin) | `http://localhost:3001`                                                                 | Developers' `.env`                                      | Auth works in dev with new value                                                                        | Existing `.env` files need the same edit; tell the team               |
| `CLAUDE.md` "Where new features go"               | Web paths                             | Mobile paths                                                                            | Teammates' Claude sessions                              | Text points at `apps/mobile`                                                                            |                                                                       |
| Repo checks                                       | `typecheck`, `lint` over web          | Same commands cover mobile                                                              | lefthook pre-commit                                     | `pnpm typecheck` and `pnpm lint` exit 0                                                                 |                                                                       |
