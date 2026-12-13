# 2026-12-13 · Bilskirnir gets a phone shell, signed, that keeps the hall sign-in and hears him

## What

Plan 420 phase 5: Bilskirnir as an installable Android app, built the same way Rödd's was (plan 420 phase 1,
`zerwiz/rodd`, `android/`). Bilskirnir existed as a page behind the hall login and as an Electron window on a desk,
and nowhere a phone could install. A browser tab on the phone works, but a page cannot keep the microphone for itself
and is one tab among many.

## The fix

- **`android/`** — a new Gradle project carved from Rödd's shell: one module, one activity, one `WebView`, no
  third-party libraries (no AndroidX, no Capacitor, no bundler). Rödd's README carries the comparison that chose this
  shell; `android/README.md` repeats it.
- **`MainActivity`** opens the live hall and does what a browser tab cannot:
  - keeps the hall's session cookie on disk, so one sign-in holds;
  - answers the page's microphone request (dictation into the composer, a call's voice) by asking Android at that
    moment, and opens the app's settings when the phone has refused for good;
  - presents the WebView's engine without the two user-agent tokens (`; wv`, `Version/4.0`) Google's sign-in refuses
    inside an app, because the hall signs in through Google; the menu's *Sign in with a password* is the second road,
    the hall's own sign-in page (typed on first run) with a return address back to Bilskirnir;
  - says "out of reach" with a retry instead of spinning.
- **New beside Rödd's shell:** a link the hall opens in a new tab (pull requests, citations, meeting links,
  `window.open`) goes to the phone's browser through `onCreateWindow`, so the hall is never replaced in the window.
  Navigations stay in the window, because the sign-in chain is carried there.
- **The version bridge:** `window.BilskirnirAndroid.version()` answers the app's own version and nothing else.
- **No hall address in the build.** The app asks for it on first run (https only; a bare host is enough), keeps it on
  the phone, and the menu's *Change hall address* asks again. The optional password sign-in page is typed the same way.
  A built-in address would put a real host into every APK (RULES/04).
- **The hall serves the APK behind its sign-in.** `GET /api/android/apk` and `/api/android/latest` answer only a
  signed-in person (a person the hall has just signed in counts, so a phone browser can open the link directly). The
  operator copies the APK and a `version` file into the `android/` folder beside the hall's database. It is never
  attached to a public release.
- **`web/src/components/config/AppSettings.tsx`** — *Settings → General* gains one entry, *Get the Android app*: the
  version the hall serves, the installed app's version when the page runs inside the app, and a button that opens
  `/api/android/apk`. Inside the app the button goes to the phone's browser (the new tab road above), which signs in at
  the hall and downloads the APK.
- **The icon** is Bilskirnir's own thorn (`electron/icons/hicolor/scalable/apps/ymir-bilskirnir.svg`), rendered to the
  five launcher densities.
- **The signing key is not in this repository** (RULES/04): the build reads
  `~/.config/bilskirnir/android-signing.properties` (a symlink to the private home's secrets shelf).
- **Permission surface:** `INTERNET`, `ACCESS_NETWORK_STATE`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`. Nothing else.

## Proof

- The build road, installed in the user's home with no root, as measured for Rödd: Temurin JDK 21.0.13.1 and Gradle
  8.11.1 through `mise`, Google's commandlinetools 13114758, `platform-tools`, `platforms;android-35`,
  `build-tools;35.0.0` (the Android Gradle plugin also fetched `build-tools;34.0.0` on the first build). About 18 min
  for the JDK and Gradle and 7 min for the SDK, on a slow link (~200 kB/s).
- `./gradlew :app:assembleDebug :app:lintDebug` → exit 0. The APK's only `http` string is the bare `https://` the
  address reader adds to a typed host: no hall address is in it.
- `apksigner verify --print-certs` → `Verifies`, scheme v2, one signer `CN=Bilskirnir, OU=Ymir, O=Zerwiz, C=SE`,
  certificate SHA-256 `542db7091eb4e052b267c7a5d09fa3a500023eb74fe59e556b744aec6323a21d`: the house key in the private
  home, so the next build installs over this one.
- `aapt2 dump badging` → `org.zerwiz.bilskirnir`, `0.2.0`, `minSdk 26`, `targetSdk 34`, label `Bilskirnir`, the four
  permissions above and no others.
- `lintDebug` → 0 errors, 3 warnings, all deliberate: `targetSdk 34` (as Rödd: Android 15 would force edge-to-edge),
  `setJavaScriptEnabled` (the point of a WebView), and a `FrameLayout` lint would make a `merge`.
- The settings entry, in a real Chromium at 1280 px against a throwaway local hall holding a build: the row shows the
  version the hall serves and the *Download the app* button. The click itself and the 390 px view were not run again
  after the download moved to the hall.
- `server/test/android-app.test.ts`: no file → no version and 404; with a file, the version and the APK; nobody named
  through a proxy → 401; a person the hall has just signed in → the file. All server tests pass, `tsc --noEmit` passes
  on both faces, `tests/style-guard.sh` passes.
- `tests/android-app.sh` (in CI): no hall address in the build, and the typed-address reader takes https only.
- The first-run address dialog compiles and lints; it has not been run on a phone or an emulator.

## What only a phone can prove

That the APK installs from the download (the browser must be allowed to install unknown apps once), that the first-run
address opens the hall, that Google accepts the sign-in inside this shell, that the password road comes back to
Bilskirnir, that the microphone reaches the composer's dictation on the phone, and that a call speaks.

## Where

`android/` (new), `server/src/routes.ts`, `server/src/lib/android-app.ts`, `web/src/components/config/AppSettings.tsx`,
`server/test/android-app.test.ts`, `tests/android-app.sh`, `docs/fixes/android/2026-12-13-the-phone-shell.md`.
