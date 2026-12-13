import java.util.Properties

plugins {
    id("com.android.application")
}

// ---- what signs it: from outside the repository ----------------------------------------------
//
// No hall address is built into the app: the person types it on first run, so an APK carries no
// real host (RULES/04). The signing key is named by a small file the operator owns:
//
//     ~/.config/bilskirnir/android-signing.properties    storeFile=… storePassword=… keyAlias=… keyPassword=…
//
// With no signing file the build falls back to the Android debug key — installable, but it is
// one machine's key; the house key is what makes a rebuild install *over* the app already there.
val home: String = System.getProperty("user.home")
fun setting(name: String, fallback: String): String =
    (providers.gradleProperty(name).orNull ?: fallback).trim()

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
        versionCode = 2
        versionName = "0.2.0"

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
