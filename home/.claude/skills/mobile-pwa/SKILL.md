---
name: mobile-pwa
description: "Build or refine responsive web apps/PWAs: icons, updates, iPhone zoom and inputs, fixed headers, safe areas, and mobile visual checks."
---

# Mobile PWA defaults

Apply these defaults to new apps and preserve them when refining existing apps. The [scaffold](../scaffold/SKILL.md) supplies working Vite/React templates. Other stacks must implement the same outcomes with their own tools. Read [the evidence](references.md) when diagnosing an iOS regression or adapting the update flow.

## Icons from the first build

Every app has a real favicon, an Apple touch icon, and manifest icons from the beginning. The agent creates a simple placeholder appropriate to that particular app's purpose, name, and palette. Use a recognizable motif such as a book for a reading app or a route marker for a travel app; do not reuse one generic placeholder across projects. Never leave `data:,`, Vite's logo, missing icon files, or an iconless manifest.

Supply an SVG favicon, a 180×180 PNG Apple touch icon, 192×192 and 512×512 PNG manifest icons, and a maskable icon with its important shape inside the central safe zone. Link the favicon and Apple icon in HTML, list the PNGs in the manifest, and include them in the offline cache. Keep the icon legible on both light and dark backgrounds. Replace the placeholder across all sizes together.

## Silent app updates

Apps update themselves at moments nobody can notice. Nobody should have to press a button to get a new version.

- Check for a new worker with `registration.update()` when the app returns to the foreground and every 10 minutes while it is visible. Otherwise the browser checks only when a page loads, and an installed iPhone app may go days without one.
- Install a waiting update and reload when the page becomes hidden (`visibilitychange` or `pagehide`). Keep retrying every second for about 30 seconds while hidden, because drafts often finish saving just after the page hides.
- Also install it when the app starts, or returns after 10 minutes away, if nobody has touched it yet: no pointer, key, touch or wheel input, for up to 10 seconds. iPhone often freezes an installed app in the background instead of running its hidden handlers, and may evict it entirely. This start-or-return path is what catches the update there.
- Never reload over unsaved work. Honor the app's draft and pending-save guards before activating the worker and again before reloading. Each window reloads only at its own quiet moment. Another window activating the worker must leave this window's work intact, and that window must still reload at its next quiet moment.
- Follow the registration's new workers directly (`updatefound` and each worker's `statechange`). Do not rely only on vite-plugin-pwa's `onNeedRefresh` and `onNeedReload`. Workbox reports a waiting worker only after a 200 ms timer, and reports activation only to windows it already told and that had a controller. Without the direct listeners, two kinds of window never hear of an update and keep running old code. One is a window whose update another window activated within those 200 ms. The other is a first visit that no worker controls yet. Ignore the worker a first visit installs, since it is not an update. Also remember `navigator.serviceWorker.controller` when the component mounts, and count a different active worker at registration as an activated update. Otherwise a window that is still starting misses an update another window activates.
- Always pass `onNeedReload`. Without it, vite-plugin-pwa reloads every window it told about the update as soon as the new worker takes control, even one in use.
- Keep a quiet fallback. When an update has waited an hour without a quiet moment, typically because of unsaved work or a desktop window that is never hidden, show a compact lower-left notice: “An update is ready.” and an “Update now” button. Keep it inside the viewport and above the bottom safe area on phones. Disable repeated clicks while updating, explain when unsaved work blocks the update, and offer a retry on failure.

Mount the component once at the app root so onboarding, login, and error screens receive updates too. For Vite, use `registerType: "prompt"` and the [UpdateNotice template](../scaffold/templates/src/components/UpdateNotice.tsx) with its [timing constants](../scaffold/templates/src/components/updateTiming.ts). Do not use `autoUpdate`: it reloads every window as soon as a worker activates, whatever the user is doing. Use `vite-plugin-pwa` 1.3.0 or newer; the template takes the registration from `onRegisteredSW` and activates through the function `registerSW` returns. Install `workbox-window` directly as an app dependency. Import `virtual:pwa-register` in one place; do not add a second automatic registration. Include `vite-plugin-pwa/client` types.

The template checks for unsaved work in two ways:

- **`beforeunload` guards:** it dispatches a cancelable `beforeunload` event. Drafts and pending saves should use these, because they also make closing the tab ask first.
- **Update holds:** `useHoldUpdates(held, message)` covers work a reload would lose that should not make closing the tab ask `Leave site?`. Examples are a game in progress, a half-typed word or an open session. The message replaces "Finish saving your changes, then try again." when someone presses the fallback button.

Asynchronous saves, such as IndexedDB or server writes, must hold updates from the moment they start until they finish, through either mechanism. A new app has no drafts yet, but adding editors, games or persistence must include this integration.

Verify with unit tests that drive a fake registration and its workers' state changes, with fake timers. Cover:

- periodic and on-return checks
- install on hide, the guard blocking a hidden install, and the retry that follows
- install on start, and on return after a long absence
- no install after input, including input made before the component mounted
- a first visit's worker not counting as an update
- another window activating an update, including while this window is still saving
- holds
- the fallback button after an hour
- new unsaved work during activation
- failure and retry

Also exercise two builds with a real service worker on an isolated production preview origin. The template's real-worker spec covers four cases:

- two windows, one with a draft
- an update another window activated at once
- a window no worker controlled yet
- the fallback button

Its config gives each checkout its own preview port and generous timeouts. Its proxy passes every request through, without the cache headers that would turn a changed worker into a 304. It checks the page title, so another app on the port can't pass in its place. Simulate hiding by overriding `document.visibilityState` and dispatching `visibilitychange`, and use Playwright's clock for the fallback. Chrome worker updates bypass Playwright request interception, so serve a changed worker response from a real server. See Tasks' [integration test](https://github.com/HerbCaudill/tasks/blob/5d118ea/e2e/integration/app-update.spec.ts) and the scaffold's [template](../scaffold/templates/e2e/pwa/update.spec.ts). Neither Chrome nor Playwright's WebKit reproduces iPhone's background freezing, so check a real installed iPhone app by hand after a release.

## Focus and page zoom

Inputs, textareas, selects, and editable text use a computed font size of at least 16px on phones. iPhone focus zoom can still occur when the viewport disallows user scaling, so set the font size as well. Check dialog fields, search, autocomplete, and inline editors; a `text-sm` component override can reintroduce the problem.

If a design requires smaller-looking input text, preserve the 16px computed font and scale the input visually. Tourist uses `scale(0.78125)` for a 12.5px appearance, `transform-origin: top left`, and a width of `128%` inside a wrapper that reserves the final visual height. Check caret placement, selection, focus rings, placeholder alignment, and clipping. Do not apply this transform to every form by default.

Disable browser pinch zoom by default, as Herb requested. Use `width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no`, `touch-action: pan-x pan-y` at the document level, and Safari gesture cancellation as in [preventPageZoom](../scaffold/templates/src/lib/preventPageZoom.ts). `touch-action: manipulation` still allows pinch zoom. Viewport flags alone are insufficient where Safari ignores them. Preserve single-finger scrolling and text selection. Any deliberate in-app zoom, such as a map, needs its own explicit design and gesture scope.

## An immobile app header

Typically use an app shell with a fixed viewport root, an opaque full-width top header, and independently scrolling content. Lock `html` and `body` with `height: 100%`, `overflow: hidden`, and `overscroll-behavior: none`. Set `#root` to `position: fixed; inset: 0; overflow: hidden`. Give the shell `height: 100%`, and the scrolling child `flex: 1; min-height: 0; min-width: 0; overflow: auto`. Avoid `min-h-screen` or document scrolling for this layout.

Declare the header `position: sticky; top: 0; z-index: 30; width: 100%` with a solid background and no flex shrinking. It stays outside the scrolling content. Merely placing a header above a scrolling flex child is insufficient for WebKit's toolbar detection. `position: fixed` can also work, but needs an explicit content offset. Avoid transforms on ancestors that alter fixed positioning.

Check the header while scrolling, dragging beyond both scroll edges, focusing inputs, opening menus and dialogs, rotating the device, and reopening the installed app. The toolbar should not slide or rubber-band. Keep dropdowns above content and dialogs above the header; sticky positioning creates a stacking context and previously caused Tasks' search dropdown to disappear under its board.

## iOS top blur and safe areas

Use `apple-mobile-web-app-capable="yes"` and `apple-mobile-web-app-status-bar-style="default"`. Avoid `black-translucent`. Pair the default status bar with the declared opaque top header. This combination resolved the Tasks blur; the translucent status-bar setting prevented the same header change from resolving it in Bee Buddy and Word Finder.

Do not add a guessed strip of padding to push controls below the blur. The previous 24px workaround and redundant top safe-area padding were removed. Start without `viewport-fit=cover`, as Tasks does. If a design needs edge-to-edge rendering, add it deliberately and account for the actual safe-area insets once on each relevant edge. Keep the opaque header background extending to the top; inset its controls rather than creating a transparent gap above it. Do not add the top inset twice when iOS already places the content below the status bar.

WebKit's blur suppression is a heuristic, not a supported CSS switch. Desktop WebKit emulation cannot confirm the native installed-PWA status bar. Check the deployed HTML first, then verify on the actual installed iPhone app. If status-bar metadata changes do not apply after a full close and reopen, a fresh Home Screen installation may be needed; preserve local data or credentials before removing an installed app. Report any remaining device check honestly.

## Adapt and visually confirm every layout

Once a desktop layout is chosen, make its mobile version part of the same work. Decide which panes stack, become drawers, or become separate screens. Adapt navigation, controls, dialogs, and dense content deliberately. Do not shrink the desktop canvas or rely only on hiding overflow.

Inspect rendered screenshots at desktop size, a narrow phone (about 320–375 CSS pixels), and a typical phone (about 390–430 CSS pixels). Open and inspect the screenshots; passing assertions or generating an image without looking at it is insufficient. Check portrait and landscape, long labels and realistic content, empty/loading/error states, menus, inline editing, and keyboard-open states where available. Verify readable type, reachable controls, no accidental page-wide horizontal scrolling, and usable touch targets. Keep desktop hotkey hints and the keyboard reference off mobile layouts, as described in the [app-design skill](../app-design/SKILL.md).

Run focused browser checks with touch-enabled Chromium and iPhone WebKit profiles. Use an isolated port, fail if it is occupied, and verify the app identity; reusing a shared dev/preview port previously tested Tasks while agents thought they were testing Tourist and Bee Buddy. Mobile browser emulation covers layout and browser behavior; physical iPhone checks cover native blur, keyboard viewport movement, focus zoom, and pinch gestures. Keep desktop and mobile screenshots as review evidence, and distinguish emulated checks from device confirmation.
