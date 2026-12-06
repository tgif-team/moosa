# MoosPause (Chrome extension)

MoosPause is Moosa's Chrome extension for the **Pause** feature: when you click through to checkout on a web shop, it puts a short, kind pause in front of the purchase.

1. **Take a breath.** A 6-second breathing circle. Continue is locked until it finishes.
2. **A goal-aware question** from the Moosa API (aligned: "Nice, this fits your fitness goal…"; off-goal: "Is this something you really want right now?…").
3. **One sentence** on why you want this (required for Continue, at least 8 characters).
4. **Continue** lets the original click go through. **Leave it** (or Esc) closes the overlay, keeps you on the page and shows a kind confirmation.
5. The reason and decision are sent to the API and saved to your profile.

It never blocks a purchase permanently and never shames. The decision is always yours.

| Breathing | Aligned question | Off-goal question |
| --- | --- | --- |
| ![](docs/screenshots/01-breathing.png) | ![](docs/screenshots/02-question-aligned.png) | ![](docs/screenshots/03-question-off-goal.png) |

| Leave it | Small screen | Settings |
| --- | --- | --- |
| ![](docs/screenshots/04-leave-confirmation.png) | ![](docs/screenshots/06-small-viewport.png) | ![](docs/screenshots/05-options.png) |

## Build and load

```sh
pnpm install                                  # once, at the repo root
pnpm --filter @moosa/extension build          # -> apps/extension/dist/
pnpm --filter @moosa/extension watch          # rebuild on save
```

In Chrome: `chrome://extensions` → turn on **Developer mode** → **Load unpacked** → pick `apps/extension/dist`. After a rebuild, press the reload icon on the extension card.

**Demo mode** is off by default, so the server is used. Turn it on in the settings (toolbar icon → MoosPause) to answer from built-in keyword rules instead, so the whole flow works without the server. Set the server address there too (default: the team's deployed server, `https://aibuilders.pasztormark.dev`; use `http://localhost:3001` for a local API). The server is only used while you are signed in (see [Signing in](#signing-in)).

### Demo shop

```sh
pnpm --filter @moosa/extension fixtures
```

- English: http://127.0.0.1:4599/shop/en/product.html (whey protein → aligned question). "Buy now" pauses; on the cart page "Proceed to checkout" pauses.
- Hungarian: http://127.0.0.1:4599/shop/hu/termek.html (couch → off-goal question). "Kosárba" and "Kosárhoz" don't pause; "Tovább a pénztárhoz" does.
- Not a shop: http://127.0.0.1:4599/blog.html ("Buy now" there is ignored).

## What triggers the Pause

All rules live in `src/detect.ts`; which stages pause is one constant, `TRIGGER_STAGES` in `src/config.ts`.

| Stage | Examples (EN / HU) | Pauses? |
| --- | --- | --- |
| `add_to_cart` | Add to cart, Add to bag / Kosárba | no |
| `view_cart` | View cart, Cart / Kosárhoz, Kosár; links to `/cart`, `/kosar` | no |
| `checkout` | Proceed to checkout, Checkout / Tovább a pénztárhoz, Pénztár, Tovább a fizetéshez; links to `/checkout`, `/penztar`, `/payment`; a plain "Continue" / "Tovább" button **on a cart page** | **yes** |
| `buy_now` | Buy now / Megveszem, Azonnali vásárlás | **yes** |
| `place_order` | Place order, Pay now, Complete purchase / Megrendelés, Megrendelés elküldése, Fizetés (button only) | **yes** |

Rules that keep it quiet:

- Only **trusted, plain left clicks** (no Ctrl/Cmd/Shift clicks, no clicks fired by page scripts).
- Labels are matched on the button's own text / `aria-label` / `title` (accents ignored, max 60 characters). Account and info links never match ("My orders", "Megrendeléseim", "Szállítás és fizetés", "Payment methods", "Continue shopping", "Vissza"…).
- Only on **shop pages**: shop-like URL path, schema.org Product/Offer data, price markup, or an add-to-cart button on the page. Otherwise nothing happens.
- **Once per checkout**: after Continue, the same tab is left alone for 10 minutes (`COOLDOWN_MS`), so cart → checkout → place order pauses once. "Leave it" sets no cooldown.
- One overlay at a time.

On Continue the original click is replayed (`element.click()` with a bypass flag). For links, if nothing navigated after 700 ms, MoosPause navigates to the link itself.

## What it reads and sends

Nothing is read until a checkout click on a shop page. Then, and only then, `src/extract.ts` reads:

- the site hostname and page title,
- visible cart/product item names and prices (schema.org JSON-LD, microdata, common cart-row markup, `og:title` as a fallback),
- the order total if one is shown; otherwise the sum of the item prices when every item has one in the same currency (quantities are not read).

It never reads form values, keystrokes, cookies, storage or browsing history. Request and response shapes are the team's shared contract (`packages/shared/src/purchase-check.ts`, imported as types only):

- `POST /api/purchase-check` `{ site, pageTitle, items: [{ name, price: { amount, currency } | null }], total }` → `{ checkId, alignment, question, goalWords }`
- `POST /api/purchase-check/:checkId/reflection` `{ checkId, reason, decision }`

API calls go through the background service worker (`src/api/client.ts`, the only file that talks to the server). Requests carry the sign-in token from `getAuthHeaders()` there, and only when the session belongs to the server address in settings. If the API fails or takes longer than 3 seconds, a built-in question is shown instead; the user never sees an error.

## Signing in

Sign in from the toolbar popup (the settings page has the same form): create an account or sign in with your email and password, then set your goals in the same popup. The popup shows who is signed in.

- **Token storage.** The sign-in token is kept in the extension's own storage (`chrome.storage.local`). Where the browser supports it, that storage is restricted to the extension's own pages, so shop pages can't read it. Signing out clears it.
- **What is sent.** Only while signed in does the extension send a Pause's check and reflection to the server address in settings, with the token in an `authorization` header. Signed out, a checkout click shows the built-in question, and nothing is sent or stored, including Continue and Leave it.
- **Offline outbox.** If the server can't be reached or answers with a server error, the check or reflection is kept in an outbox (`chrome.storage.local`) and sent later: every 5 minutes, after each Pause, and when the extension starts. The outbox holds up to 50 items and drops items older than 7 days. Items are sent oldest first. A client error other than 401 drops the item instead of retrying; a 401 drops the outbox items for that server and account. Signing out keeps the outbox, but it is sent only when you sign in again to the same server and the same account (another account never sends it); otherwise it is dropped after 7 days.
- **Leave it.** Saved even without a reason, with an empty reason. Continue still needs one.
- **Timestamps and questions.** A queued reflection is saved when it is sent, not when the Pause happened, so it is dated the day it is saved. A queued check is created on the server when it is sent, so its question is the server's, not the built-in one the user saw.
- **Extension id.** An unpacked build has the fixed id `hlgmmndcjegkkmlldpcoajglcikjoekn`, set by the `key` in `apps/extension/static/manifest.json`. The server trusts that origin in `trustedOrigins` (`apps/api/src/auth.ts`). A Web Store build gets a different id, which has to be added to `trustedOrigins` before it can sign in.

## Permissions

| Permission | Why |
| --- | --- |
| `storage` | Settings (on/off, demo mode, server address) in `chrome.storage.sync`; the sign-in token and the offline outbox in `chrome.storage.local`; the per-tab cooldown in `chrome.storage.session` (cleared when the browser closes). |
| `host_permissions`: `https://aibuilders.pasztormark.dev/*`, `http://localhost/*`, `http://127.0.0.1/*` | Lets the background worker call the team's deployed Moosa API, or a local one, without CORS problems. |
| `optional_host_permissions`: `http://*/*`, `https://*/*` | Never granted up front. Only when you save a non-local server address does Chrome ask for access to **that one origin**. |
| Content script on `http://*/*`, `https://*/*` | The Pause has to work on any shop, and shops aren't known in advance. The script only listens for clicks; it reads nothing until a checkout click on a shop page. |

No `tabs`, `history`, `cookies`, `webRequest` or `scripting` permission.

## Tests

```sh
pnpm --filter @moosa/extension test:e2e        # HEADED=1 to watch
```

Needs Playwright's Chromium once per machine: `pnpm --filter @moosa/extension exec playwright install chromium` (without it the run fails with "Executable doesn't exist … chromium-…"), or point `CHROME_PATH` at an installed Chrome. The fake shop and fake APIs listen on free ports picked at start, so it runs alongside a `fixtures` server or another checkout's e2e.

Builds `dist-test/` (identical to `dist/` except the overlay's shadow root is `open` so Playwright can reach it; the real build uses a `closed` one) and runs 44 checks in real Chromium against the demo shop and a recording fake API: trigger/no-trigger per stage, breathing lock, reason required, Continue replay (form submit, JS button, link), cooldown, Leave it / Esc, non-shop page, API down and API slow fallbacks, payload shape, focus trap, reduced motion, 360 px viewport, switched-off state, settings page. It also regenerates the screenshots in `docs/screenshots/`.

## Tested on real shops

Clicked through to the checkout button without logging in or buying (demo mode, always "Leave it"), December 2026:

| Shop | Result |
| --- | --- |
| deathwishcoffee.com (Shopify) | Pause shown on "Check out"; item name and price extracted. |
| taylorstitch.com (Shopify) | Pause shown on the checkout button; item name and price extracted. |
| bookline.hu | Pause shown on the cart page's "Tovább" button (cart-page rule). Item not extracted (unusual cart markup), page title used. |
| gymshark.com, allbirds.com | Not tested: these sites block automated browsers. |
| libri.hu | Not tested: the cookie banner only offers "accept" or a settings dialog. |

## Known limits

- Detection is heuristic. Shops with unusual labels (e.g. an icon-only button on a non-standard URL) won't pause; shops that navigate on `mousedown` or ignore synthetic clicks may need the link fallback or won't replay.
- Cmd/Ctrl-click "open in new tab" on a checkout link is not paused.
- Item extraction is best effort; when nothing is found, the page title is sent as the single item.
- Item names can come out in capitals when the shop styles them that way (visible text is read).
- The shop's own scripts could, in theory, observe keystrokes typed into the overlay (same as any in-page widget). An extension-page iframe would close that gap.
- If "Leave it" is chosen without writing a reason, the reflection is saved with an empty reason.
- With the 6 s breath and an 8 s API timeout, the loading state shows only when the server takes longer than the breath.
