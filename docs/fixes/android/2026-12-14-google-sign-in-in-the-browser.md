# Google sign-in opens in the phone's browser

**What was wrong.** The sign-in with Google could not be completed inside the Bilskirnir app. Google does not sign a person
in inside an app's embedded WebView; changing the user agent was not enough.

**What changed.** `AppSignIn.java`: the hall's `/oidc/start` opens in a Custom Tab, and the session comes back through
`bilskirnir://signin` and a one-time code. The password road in the menu is unchanged.

**Needs.** The hall's login bridge must have the app door (`/oidc/app`, `OIDC_NATIVE_APPS`).

**Proof so far.** The signed APK builds. Not yet proven on a phone.

**Also.** The build can carry the hall address (`hallUrl`, `hallLoginUrl`, from a private file): such an app never asks for it, and *Change hall* stays in the menu.
