import java.util.Properties

plugins {
    id("com.android.application")
}

// ---- where the page is, and what signs it: both from outside the repository ------------------
//
// The public tree carries no real address and no key (RULES/04). The house keeps both in the
// private home and points this build at them through two small files the operator owns:
//
//     ~/.config/bilskirnir/android.properties            bilskirnirUrl=…  (and optionally hallLoginUrl=…)
//     ~/.config/bilskirnir/android-signing.properties    storeFile=… storePassword=… keyAlias=… keyPassword=…
//
// `-P<name>=<value>` on the command line wins over the file, so a one-off build needs no file.
// With no signing file the build falls back to the Android debug key — installable, but it is
// one machine's key; the house key is what makes a rebuild install *over* the app he already has.
val home: String = System.getProperty("user.home")
val localProps = File("$home/.config/bilskirnir/android.properties")
val local: Properties = Properties().apply {
    if (localProps.isFile) localProps.inputStream().use { load(it) }
}
fun setting(name: String, fallback: String = ""): String =
    (providers.gradleProperty(name).orNull ?: local.getProperty(name) ?: fallback).trim()

val bilskirnirUrl: String = setting("bilskirnirUrl")
val hallLoginUrl: String = setting("hallLoginUrl")
if (bilskirnirUrl.isEmpty()) {
    throw GradleException(
        "bilskirnirUrl is not set, so this build would open nothing.\n" +
        "Set it once in ~/.config/bilskirnir/android.properties (`bilskirnirUrl=https://…/`),\n" +
        "or pass -PbilskirnirUrl=https://…/ to this build. See android/README.md."
    )
}

val signingFile = File(
    System.getenv("BILSKIRNIR_SIGNING_PROPERTIES") ?: "$home/.config/bilskirnir/android-signing.properties"
)
val houseSigning: Properties? = if (signingFile.isFile) Properties().apply {
    signingFile.inputStream().use { load(it) }
} else null

android {
    namespace = "org.zerwiz.bilskirnir"
    compileSdk = 35

    defaultConfig {
        applicationId = "org.zerwiz.bilskirnir"
        minSdk = 26            // Android 8: a WebView with AudioWorklet, getUserMedia and cookies persisted
        targetSdk = 34
        versionCode = 1
        versionName = "0.1.0"

        buildConfigField("String", "BILSKIRNIR_URL", "\"$bilskirnirUrl\"")
        buildConfigField("String", "HALL_LOGIN_URL", "\"$hallLoginUrl\"")
        // Chrome for Android is the WebView's own engine; the embedded marker Google refuses inside
        // an app is what we drop, so the hall's Google sign-in is not mistaken for a webview (README).
        buildConfigField("boolean", "CHROME_LIKE_UA", setting("chromeLikeUserAgent", "true"))
    }

    signingConfigs {
        if (houseSigning != null) {
            create("house") {
                storeFile = File(houseSigning.getProperty("storeFile"))
                storePassword = houseSigning.getProperty("storePassword")
                keyAlias = houseSigning.getProperty("keyAlias")
                keyPassword = houseSigning.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        // A signed debug build is the phase-1 artifact: debuggable, but carrying the house key so
        // the next build installs over it instead of forcing an uninstall.
        getByName("debug") {
            isDebuggable = true
            isMinifyEnabled = false
            signingConfig = if (houseSigning != null) signingConfigs.getByName("house")
                            else signingConfigs.getByName("debug")
        }
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = if (houseSigning != null) signingConfigs.getByName("house")
                            else signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
}
