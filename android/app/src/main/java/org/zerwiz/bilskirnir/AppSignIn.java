package org.zerwiz.bilskirnir;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Base64;
import android.webkit.WebView;

import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;

/**
 * The hall's sign-in, carried out in the phone's browser (plan 420, P-0038).
 *
 * <p>Google does not sign a person in inside an app's embedded window. So when the window is sent to the hall's
 * {@code /oidc/start}, the sign-in opens in a Custom Tab instead; the hall's {@code /oidc/app} page then hands a
 * one-time code back through {@code bilskirnir://signin}, and this window spends it for its own session cookie. The code
 * is worth nothing without the verifier that never leaves this app.
 */
final class AppSignIn {

    private static final String APP = "bilskirnir";
    /** How long a sign-in begun here is still waited for. */
    private static final long WAIT_MS = 10 * 60 * 1000;
    private static long begunAt;

    private AppSignIn() {}

    private static SharedPreferences pending(Context c) {
        return c.getSharedPreferences("signin", Context.MODE_PRIVATE);
    }

    /** True for the hall's sign-in start, on a host of the same house as the app's own page. */
    static boolean isHallStart(Uri uri, String appUrl) {
        return "https".equals(uri.getScheme()) && "/oidc/start".equals(uri.getPath())
            && sameHouse(uri.getHost(), Uri.parse(appUrl).getHost());
    }

    /** The hall may be the app's host, or a name beside it: hall.example.org for app.example.org. */
    static boolean sameHouse(String hall, String app) {
        if (hall == null || app == null) {
            return false;
        }
        if (hall.equalsIgnoreCase(app)) {
            return true;
        }
        String[] parts = app.toLowerCase(java.util.Locale.ROOT).split("\\.");
        if (parts.length < 3) {
            return hall.toLowerCase(java.util.Locale.ROOT).endsWith("." + app.toLowerCase(java.util.Locale.ROOT));
        }
        String house = app.toLowerCase(java.util.Locale.ROOT).substring(parts[0].length() + 1);
        String h = hall.toLowerCase(java.util.Locale.ROOT);
        return h.equals(house) || h.endsWith("." + house);
    }

    /** Open the sign-in in the browser. {@code start} is where the hall sent the window. */
    static boolean begin(Activity activity, Uri start, String appUrl) {
        long now = SystemClock.elapsedRealtime();
        if (begunAt != 0 && now - begunAt < 3000) {
            return true;    // one tab for one redirect, however many callbacks report it
        }
        begunAt = now;
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);
        String verifier = b64(random);
        String back = start.getQueryParameter("rd") == null ? appUrl : start.getQueryParameter("rd");
        String hall = "https://" + start.getEncodedAuthority();
        pending(activity).edit()
            .putString("verifier", verifier).putString("hall", hall).putString("rd", back)
            .putLong("until", System.currentTimeMillis() + WAIT_MS)
            .apply();
        Uri page = Uri.parse(hall + "/oidc/app").buildUpon()
            .appendQueryParameter("app", APP)
            .appendQueryParameter("c", challenge(verifier))
            .appendQueryParameter("for", back)
            .build();
        Intent tab = new Intent(Intent.ACTION_VIEW, page);
        Bundle extras = new Bundle();
        extras.putBinder("android.support.customtabs.extra.SESSION", null);   // asks for a Custom Tab
        tab.putExtras(extras);
        tab.setPackage("com.android.chrome");
        try {
            activity.startActivity(tab);
            return true;
        } catch (ActivityNotFoundException noChrome) {
            tab.setPackage(null);
        }
        try {
            activity.startActivity(tab);
            return true;
        } catch (ActivityNotFoundException noBrowser) {
            return false;
        }
    }

    /** Spend the code the browser handed back. False when this intent is not an answer to a sign-in begun here. */
    static boolean finish(Context c, Intent intent, WebView web) {
        Uri data = intent == null ? null : intent.getData();
        if (data == null || !APP.equals(data.getScheme()) || !"signin".equals(data.getHost())) {
            return false;
        }
        String code = data.getQueryParameter("code");
        SharedPreferences p = pending(c);
        String verifier = p.getString("verifier", "");
        String hall = p.getString("hall", "");
        String back = p.getString("rd", "");
        if (code == null || verifier.isEmpty() || hall.isEmpty()
            || System.currentTimeMillis() > p.getLong("until", 0)) {
            return false;
        }
        p.edit().clear().apply();
        String body = "code=" + enc(code) + "&verifier=" + enc(verifier) + "&rd=" + enc(back);
        web.postUrl(hall + "/oidc/app/redeem", body.getBytes(StandardCharsets.US_ASCII));
        return true;
    }

    private static String challenge(String verifier) {
        try {
            return b64(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException e) {
            throw new AssertionError(e);   // every Android has SHA-256
        }
    }

    private static String b64(byte[] bytes) {
        return Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP);
    }

    private static String enc(String s) {
        try {
            return URLEncoder.encode(s, "UTF-8");
        } catch (UnsupportedEncodingException e) {
            throw new AssertionError(e);
        }
    }
}
