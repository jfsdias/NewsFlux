# NewsFlux on phones

The reader itself is bundled in the app, and each system adds its own side: widgets, controls, shortcuts, notifications, listening with the screen locked, sharing, and on-device summaries and translation. `docs/native-bridge.md` is the contract between the two.

At login enter the HTTPS Miniflux address and an API key. The optional NewsFlux address turns on the services that live beside the web reader, such as AI, Discover and story grouping. Widgets, notifications and the background refresh need an API key: a password is never handed to them.

## Build

Use Node 24 and pnpm. From the repository root run

```sh
LEFTHOOK=0 pnpm install --frozen-lockfile
npm ci --prefix native
npm run build -- --mode native
cd native
npx cap sync
```

Repeat the build and sync after reader changes. The native bundle goes to `native/www`. A normal root `npm run build` still builds the PWA independently.

## iPhone

Needs Xcode 27 and iOS 26 or later. Every identifier comes from `NF_BUNDLE_ID` in `ios/App/NewsFlux.xcconfig`. Put your own values in `ios/App/Local.xcconfig`, which is not committed:

```
DEVELOPMENT_TEAM = YOURTEAMID
// Only if the identifier is already taken by another account:
NF_BUNDLE_ID = com.example.newsflux
```

Add your Apple account in Xcode under Settings, Accounts. Connect and trust the phone and enable Developer Mode if prompted. Then, from this directory:

```sh
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination generic/platform=iOS -derivedDataPath /tmp/newsflux-ios -allowProvisioningUpdates build
xcrun devicectl list devices
xcrun devicectl device install app --device <identifier> \
  /tmp/newsflux-ios/Build/Products/Release-iphoneos/App.app
```

Or open the project with `npx cap open ios`, choose the phone and press Run. The first time, trust the developer in Settings, General, VPN & Device Management. An app signed with a free account stops opening after 7 days: install it again over the old one and nothing is lost.

A free account cannot sign server push, universal links, iCloud or CarPlay, so the app has none of them. Notifications come from the background refresh, which the system runs when it chooses.

### Tests

```sh
xcodebuild -project ios/App/App.xcodeproj -scheme App -destination 'platform=iOS Simulator,name=iPhone Air' test
```

With `-scheme NewsFluxTests` only the unit tests run, without building the app: that is what the **Native tests** workflow does, with the Android ones, whenever something here changes.

The journey test needs a synthetic server over HTTPS that the simulator trusts, and is skipped without one. Start `e2e/support/start-mock-server.js`, put any local TLS proxy in front of it, add its root certificate with `xcrun simctl keychain booted add-root-cert`, and set `TEST_RUNNER_NF_SERVER=https://127.0.0.1:8443`. `TEST_RUNNER_NF_SHOTS=<folder>` saves screenshots. `testShareSeveralStories` opens a source with at least two unread stories: `TEST_RUNNER_NF_FEED=<id>`, 1 without it. `testFollowASharedPage` and `testALinkWinsOverTheStoryLeftOpen` use the same source; the second one also opens a story, `TEST_RUNNER_NF_ENTRY=<id>`, 14 without it.

`testFold` folds, half-opens and turns an iPhone Duo simulator, checks that a story opens beside Catch up on the open phone, and compares the page with the screen. On some simulator runtimes the notification service never answers, so the permission alert does not appear and `testNotification` is skipped: check notifications on a phone, with **Send test notification** in Settings, Notifications and account.

## Android over USB

Use JDK 21, Android SDK Platform 37, Build Tools 37.0.0 and Platform Tools. Set `ANDROID_HOME` and `JAVA_HOME`. Enable developer options and USB debugging, connect the phone, approve the computer on the phone and check that `adb devices` lists it as a device.

The release app is smaller and starts faster. It needs a signing key of your own, kept outside the repository. Create it once with `keytool -genkeypair -keystore <path>.jks -alias newsflux -keyalg RSA -keysize 4096 -validity 10000`, describe it in `android/keystore.properties`, which is not committed, and keep a copy: an update signed with another key does not install over this one.

```
storeFile=/path/outside/the/repository/newsflux.jks
storePassword=...
keyAlias=newsflux
keyPassword=...
```

```sh
cd android
./gradlew :app:testDebugUnitTest :app:assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk
```

`assembleDebug` needs no key. A debug and a release app cannot replace each other: uninstall the old one first.

At the first sign-in to a server on the home network Android 17 asks to find nearby devices. Allow it, or the server cannot be reached. Android Auto lists apps installed this way only with **Unknown sources** on in its developer settings.

Release tasks require `android/keystore.properties`. Pass `-PallowDebugSigning` for a debug-key release with a `-debugkey` version suffix.
Keep Android versionCode/versionName in step with iOS CURRENT_PROJECT_VERSION/MARKETING_VERSION.

## Device checks for ADR 0005

- [ ] Sign in, force quit and reopen. Confirm the same account and feed appear without a prompt.
- [ ] Enable offline reading, sync a starred story with a cacheable HTTPS image and wait for completion. Force quit, enable airplane mode, reopen and check the body and image. Check IndexedDB, Cache Storage and Web Crypto availability if sync is unavailable. Only readable CORS images within the reader's size and count limits are saved.
- [ ] Open a story and settings. Swipe back at the iPhone edge or use Android system back. Check the sheet closes first, then the story. Check forward on iPhone, leaving at the Android root and in-story swipes on both.
- [ ] Open the iPhone Duo and Z Fold 8, rotate and resize. Check the divider follows the physical fold and controls stay clear of cutouts and system bars. Record viewport segments and whether the Duo geometry fallback was used.
- [ ] Tap an external HTTPS article and an inline link. Verify the system opens them outside the reader and returning preserves the route.

If login or offline reading fails without a contained fix, return the wrapper decision to the owner before proceeding.
