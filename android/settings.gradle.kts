// The Bilskirnir phone shell — one module, no framework.
//
// The whole app is a WebView over the live Bilskirnir page, plus the native power a page cannot
// grant itself (the microphone). It is the same shell as Rödd's (plan 420): no AndroidX, no
// Capacitor, no WebView asset pipeline. The page is served by the hall, not shipped in this folder,
// so a bundler buys nothing; and every native power plan 420's later phases add is an ordinary
// Android component beside this one activity.
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "bilskirnir-android"
include(":app")
