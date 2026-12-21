# NewsFlux on phones

Stage 0 bundles the reader locally. Enter the HTTPS Miniflux address at login. The server must already allow the WebView origin. Relative optional services are disabled. Keep signing settings local.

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

From this directory verify the unsigned build with

```sh
xcodebuild -project ios/App/App.xcodeproj -scheme App -destination generic/platform=iOS CODE_SIGNING_ALLOWED=NO build
```

Open the project with `npx cap open ios`. Add a free Apple account in Xcode Settings under Accounts. Connect and trust the phone, enable Developer Mode if prompted, select the App target and enable automatic signing with Personal Team. If the identifier is unavailable, use a unique local override. Choose the phone as destination and press Run. Trust the developer profile in device settings if prompted. Rebuild when free provisioning expires. Do not commit local signing changes.

## Android over USB

Use JDK 21, Android SDK Platform 37, Build Tools 37.0.0 and Platform Tools. Set ANDROID_HOME and JAVA_HOME. Enable developer options and USB debugging, connect the phone, approve the computer on the phone and check that `adb devices` lists it as a device. From this directory run

```sh
cd android
./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Open NewsFlux from the launcher. Keep the debug keystore outside the repository.

## Device checks for ADR 0005

- [ ] Sign in, force quit and reopen. Confirm the same account and feed appear without a prompt.
- [ ] Enable offline reading, sync a starred story with a cacheable HTTPS image and wait for completion. Force quit, enable airplane mode, reopen and check the body and image. Check IndexedDB, Cache Storage and Web Crypto availability if sync is unavailable. Only readable CORS images within the reader's size and count limits are saved.
- [ ] Open a story and settings. Swipe back at the iPhone edge or use Android system back. Check the sheet closes first, then the story. Check forward on iPhone, leaving at the Android root and in-story swipes on both.
- [ ] Open the iPhone Duo and Z Fold 8, rotate and resize. Check the divider follows the physical fold and controls stay clear of cutouts and system bars. Record viewport segments and whether the Duo geometry fallback was used.
- [ ] Tap an external HTTPS article and an inline link. Verify the system opens them outside the reader and returning preserves the route.

If login or offline reading fails without a contained fix, return the wrapper decision to the owner before proceeding.
