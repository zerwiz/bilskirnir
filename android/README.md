# Bilskirnir on Android — the phone shell

A native window over the live Bilskirnir hall. It is not a second Bilskirnir: it opens the same page
the browser opens, signs in through the same hall, and adds only what a page cannot do for itself.

It is plan 420 phase 5: the shell Rödd's phone app is made of (`zerwiz/rodd`, `android/`), pointed
at Bilskirnir. It adds **the microphone** — Android will not let a web page record without the app's
permission, so the app asks for it the moment Bilskirnir's own interface wants to listen (dictation
into the composer, the voice of a call). The later phases of plan 420 (the microphone on every text
field, fast dictation, "help me" with the screen) are built on Rödd first and come here after.

## What it is made of

| Part | What it does |
|---|---|
| `MainActivity.java` | one activity, one `WebView`, the cookie jar that keeps the hall sign-in, the microphone permission, new tabs handed to the browser, the version bridge, a menu and an honest "out of reach" page |
| `app/build.gradle.kts` | one module, no third-party libraries: no AndroidX, no Capacitor, no bundler |
| `res/` | the house cloth (stone, bone, bronze) and Bilskirnir's own icon, the thorn, rendered from `electron/icons/hicolor/scalable/apps/ymir-bilskirnir.svg` |

The APK is about 30 kB, because it carries no runtime the phone does not already have: the WebView
is the system's own Chromium.

## Why this shell and not a Trusted Web Activity or Capacitor

The choice was made and measured for Rödd (plan 420, phase 0) and holds here unchanged: the later
phases need the page and the native side to talk to each other in both directions.

| shell | sign-in | bridge to the page | verdict |
|---|---|---|---|
| **Trusted Web Activity** | best — it is Chrome, so Google signs in normally | none: Chrome owns the tab, its cookies are unreadable, and the page would have to adopt Google's own client library | refused |
| **Capacitor** | the same WebView limit as below, so no gain | works, through `server.url` | refused: no sign-in gain, and a plugin matrix over plain Android components |
| **plain WebView, no framework** | good — see *the sign-in* below | direct: `addJavascriptInterface` in, `evaluateJavascript` out | **chosen** |

## Building it

Requirements, all in the user's own home (no root), as measured for plan 420:

```sh
mise install java@temurin-21.0.13.1+2.0.LTS gradle@8.11.1       # a JDK and Gradle
# Google's commandlinetools into $HOME/Android/Sdk/cmdline-tools/latest, then:
sdkmanager "platform-tools" "platforms;android-35" "build-tools;35.0.0"
```

Then:

```sh
cd android
export JAVA_HOME="$(mise where java@temurin-21.0.13.1+2.0.LTS)" ANDROID_HOME="$HOME/Android/Sdk"
./gradlew :app:assembleDebug          # or mise's own: gradle :app:assembleDebug
./gradlew --stop                      # a busy machine gets its memory back
```

The artifact is `android/app/build/outputs/apk/debug/app-debug.apk`.

### The hall's address, and the one file the build takes from outside

No hall address is in the source. A build takes it from `~/.config/bilskirnir/android.properties` (`hallUrl=https://…/`,
and optionally `hallLoginUrl=…`), or `-PhallUrl=…`; that app opens its hall and never asks. A build with neither asks on
first run (a bare host name is enough; only https is taken). The menu's *Change hall* asks again either way.

The signing key is named by a file the operator owns, because a public repository carries no key:

`~/.config/bilskirnir/android-signing.properties` (mode 0600; in the house it is a symlink to the
key's own folder in the private home, so there is one copy of the password)

```properties
storeFile=/path/to/bilskirnir-android.jks
storePassword=…
keyAlias=bilskirnir
keyPassword=…
```

`BILSKIRNIR_SIGNING_PROPERTIES=/other/path` points the build at another signing file. With none, the
build falls back to the Android debug key: that APK installs, but the next build signed with another
key will not install *over* it. The house key is what lets a rebuild replace the app the phone has.

## The sign-in

The hall keeps one session cookie for its whole domain, sliding. The WebView keeps that cookie and
writes it to disk on every page end, so signing in once is enough.

Two roads lead in, and the app lets both exist:

1. **Google, in the phone's browser.** Google does not sign a person in inside an app's embedded `WebView`, so when
   the window is sent to the hall's `/oidc/start`, `AppSignIn.java` opens the sign-in in a Custom Tab (Chrome when it
   is there, else the default browser). The hall's `/oidc/app` page then shows *Open the Bilskirnir app*; it hands a
   one-time code back through `bilskirnir://signin`, and the window spends it for its own session cookie. The code is
   useless without a verifier that never leaves the app. **This needs the hall's login bridge to have the app door
   on** (`OIDC_NATIVE_APPS`); without it the browser answers "not found". The older user-agent shim
   (`CHROME_LIKE_UA`, `-PchromeLikeUserAgent=false`) is still in the build.
2. **A password, at the hall's sign-in page**, reached from the menu (*Sign in with a password*)
   when its page was typed beside the hall address (`…/login`; the app adds the
   way back, `rd=`). It needs no identity provider and no shim.

If the microphone is refused for good (Android stops asking after two refusals), the app says so and
opens its own settings page, because that is the only road left.

## Links out

Every address the hall *navigates* to stays in the window, because that is how the sign-in chain
(the hall, the identity provider, back to Bilskirnir) is carried. A link the hall opens in a **new
tab** — a pull request, a citation, a meeting link — goes to the phone's browser instead, so the hall
is never replaced by somebody else's page. The same is true of a `window.open` popup, which means
an app-connect flow that relies on a popup talking back to its opener finishes in the browser, not
in the app.

## Publishing a build, and where the phone finds it

The hall serves the APK itself, behind its sign-in. Do not attach it to a public release. Raise
`versionCode` and `versionName` in `app/build.gradle.kts`, sign with the house key so it installs over
the last one, and copy two files into the `android/` folder beside the hall's database (in the house,
`$YMIR_HOME/bilskirnir/data/android/`; `BILSKIRNIR_ANDROID_DIR` names another):

```sh
dest="$YMIR_HOME/bilskirnir/data/android"
mkdir -p "$dest"
cp app/build/outputs/apk/debug/app-debug.apk "$dest/bilskirnir-android.apk"
echo 0.2.0 > "$dest/version"
```

*Settings → General → Get the Android app* then offers `/api/android/apk` and shows that version
(`/api/android/latest`). Both answer only to a signed-in person. With no file, the entry says the hall
serves no app yet.

**The version bridge.** The shell gives the page one object, `window.BilskirnirAndroid`, with one
method, `version()`, which answers the app's `versionName`. The settings entry shows it beside the
build the hall serves ("this app: 0.2.0") and says *Update the app* when they differ. The bridge reads and
changes nothing on the phone.

## What the shell does not do

- It keeps only the address you typed and the hall's sign-in: no log, no cache of the conversation, no copy of the voice.
- It never grants the camera or the screen to a page. Those requests are denied until plan 420's
  later phases build the consent they need.
- It never loads plain http.
- It does not save downloads: a file the Files tab offers to download is not caught yet.

## CHANGE LOG

- **2026-12-13** — Hœnir, for the operator, plan 420 phase 5: carved from Rödd's phone
  shell (`zerwiz/rodd`, `android/`, phase 1) for Bilskirnir — its address, its id
  `org.zerwiz.bilskirnir`, its thorn icon, the hall sign-in and the microphone kept, and new tabs
  handed to the phone's browser.
- **2026-12-13** — an Eindri (PR #44 rework), after the judge's review: the hall address is typed on
  first run instead of built in (was: `bilskirnirUrl` and `hallLoginUrl` from
  `~/.config/bilskirnir/android.properties`), and the APK is served by the hall behind its sign-in
  (was: a public GitHub release, `gh release create android-<version>`).
