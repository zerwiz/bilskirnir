import java.util.Properties

plugins {
    id("com.android.application")
}

// ---- which hall, and what signs it: both from outside the repository --------------------------
//
// The public tree carries no real host and no key (RULES/04). The operator keeps both in small files:
//
//     ~/.config/bilskirnir/android.properties            hallUrl=…  (and optionally hallLoginUrl=…)
//     ~/.config/bilskirnir/android-signing.properties    storeFile=… storePassword=… keyAlias=… keyPassword=…
//
// With no signing file the build falls back to the Android debug key — installable, but it is
// one machine's key; the house key is what makes a rebuild install *over* the app already there.
// With no address set the app asks for one on first run; with one it opens it and never asks.
val home: String = System.getProperty("user.home")
val localProps = File("$home/.config/bilskirnir/android.properties")
val local: Properties = Properties().apply {
    if (localProps.isFile) localProps.inputStream().use { load(it) }
}
fun setting(name: String, fallback: String): String =
    (providers.gradleProperty(name).orNull ?: local.getProperty(name) ?: fallback).trim()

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
        versionCode = 4
        versionName = "0.3.1"

        // Chrome for Android is the WebView's own engine; the embedded marker Google refuses inside
        // an app is what we drop, so the hall's Google sign-in is not mistaken for a webview (README).
        buildConfigField("String", "HALL_URL", "\"${setting("hallUrl", "")}\"")
        buildConfigField("String", "HALL_LOGIN_URL", "\"${setting("hallLoginUrl", "")}\"")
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
