# ADR 0005: Native apps for iPhone and Android

- Status: accepted. The owner asked for the complete apps on 2026-12-21; stage 0 became their base.
- Date: 2026-12-21

## Context

The installed web app cannot offer widgets, reliable background audio, system background fetch or
(on iPhone) notification actions, share targets and Siri. The owner asked for apps on both systems.

## Decision

One Capacitor shell per system around the existing reader, plus native parts where the web has no
equivalent. The reader stays a single codebase and the installed web app keeps working unchanged.

- The native projects live in `native/`, a package of its own. The web package gains no native
  dependency, and a web build is identical with or without that folder.
- The web assets are bundled in the app. No remote page is loaded in the app's main web view.
- No server address, account, token, signing identity or push key is committed. The address is typed
  at login, as on the web.
- Every platform difference goes through one module, `src/platform/`. Components do not test for the
  platform themselves.
- Optional NewsFlux services (`/api/...`) are relative to the web origin. In the app there is no such
  origin, so the login asks for an optional NewsFlux address. The native side sends those requests,
  only to `/api/` of that address and with its `Origin`, because the services check it. Without an
  address they are off and no request leaves the phone.
- One native plugin per system, `NewsFluxNative`, follows the contract in `docs/native-bridge.md`.
  The reader publishes a small snapshot of stories; widgets, shortcuts, notifications and the
  background refresh work from it, and hand their changes back through a queue.
- Only an API key is given to the native side, kept in the Keychain or behind the Android Keystore.
- Notifications are local, made by the background refresh. A push server would need a paid Apple
  account and one more service to run.
- App identifier: `io.github.jfsdias.newsflux`.

## Stage 0 exit criteria

1. Login persists after the app is killed.
2. A story already saved opens in airplane mode.
3. Back works: the edge swipe on iPhone, the system gesture on Android; swipes on stories still work.
4. The app knows the fold's position on the open iPhone Duo and Z Fold 8.
5. External links open outside the app's web view.

If 1 or 2 fails with no contained fix, the wrapper decision returns to the owner.

## Rejected

- Fully native readers: two more readers to write and maintain.
- Trusted Web Activity: Android only, and the app cannot read the site's login for a widget.
