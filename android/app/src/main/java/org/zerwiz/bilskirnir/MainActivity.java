package org.zerwiz.bilskirnir;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.provider.Settings;
import android.text.InputType;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

/**
 * Bilskirnir on the phone: one window over the live hall, with the microphone a page cannot grant
 * itself. It is Rödd's shell (plan 420), pointed at Bilskirnir, with one addition: a link the hall
 * opens in a new tab goes to the phone's browser instead of replacing the hall in this window.
 *
 * <p>What this shell must not do, and therefore does not:
 *
 * <ul>
 *   <li>It keeps no record of its own: no log, no upload. What survives a close is the hall address
 *       built in by whoever made this APK or typed by the person (never in the source) and the hall's own sign-in cookie,
 *       which the WebView keeps so the person does not sign in again.
 *   <li>It never asks for a permission before the page asks for it: the microphone is requested at
 *       the moment Bilskirnir's own interface wants to listen, so the prompt arrives with a reason.
 *   <li>It loads nothing but https, and it opens no second window: a new tab goes to the browser.
 * </ul>
 *
 * <p>Plan 420 chose this shape over a Trusted Web Activity and over Capacitor; the reasons are in
 * android/README.md. In short: the later phases need a bridge into the page (text into a focused
 * field, screen frames into the voice session), and a plain WebView is the only shell that grants
 * one without asking the page to adopt somebody else's client library.
 */
public class MainActivity extends Activity {

    /** The page's microphone request, held while Android's own permission dialog is answered. */
    private static final int ASK_MIC = 11;

    private WebView web;
    private ProgressBar progress;
    private TextView note;
    private PermissionRequest heldMicAsk;

    /** The two addresses the person typed; where none is typed, the build's own stand in. */
    private static final String HALL = "hall";
    private static final String SIGN_IN = "signIn";
    private SharedPreferences addresses;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.main);

        web = findViewById(R.id.web);
        progress = findViewById(R.id.progress);
        note = findViewById(R.id.note);
        addresses = getSharedPreferences("hall", MODE_PRIVATE);

        configure(web.getSettings());

        // The hall's sign-in lives in this WebView's cookie jar: accept them, accept the ones a
        // sign-in flow sets from another host on the way, and write them to disk on every page end
        // so a closed app still remembers the person.
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, true);

        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setWebViewClient(new Page());
        web.setWebChromeClient(new Chrome());
        // The page's settings show "this app: <version>" beside the download link, so the person
        // can see when a newer build is out. The bridge answers that one question and nothing else.
        web.addJavascriptInterface(new Bridge(), "BilskirnirAndroid");
        if (BuildConfig.DEBUG) {
            // Only in a debug build, and only so the window can be inspected while it is proved.
            WebView.setWebContentsDebuggingEnabled(true);
        }

        note.setOnClickListener(v -> load());

        if (hall().isEmpty()) {
            askAddress();
        } else if (takeSignIn(getIntent())) {
            // The app was closed while the browser signed in: the code it brought back opens the hall.
        } else if (state != null && web.restoreState(state) != null) {
            // The window was recreated, not opened: leave it where the person had it.
        } else {
            load();
        }
    }

    private void configure(WebSettings s) {
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        // A new tab never opens in this window: onCreateWindow below hands its address to the
        // phone's browser, so a pull request or a citation does not replace the hall.
        s.setSupportMultipleWindows(true);
        s.setJavaScriptCanOpenWindowsAutomatically(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        // A call's voice must start on the page's own cue, not on a second tap.
        s.setMediaPlaybackRequiresUserGesture(false);
        if (BuildConfig.CHROME_LIKE_UA) {
            // An embedded WebView announces itself with "; wv" and "Version/4.0", and Google's
            // sign-in refuses exactly that marker. The hall signs in through Google, so the shell
            // presents the same engine without the marker it objects to (README, "the sign-in").
            String ua = s.getUserAgentString();
            if (ua != null) {
                s.setUserAgentString(ua.replace("; wv", "").replace(" Version/4.0", ""));
            }
        }
    }

    private void load() {
        if (hall().isEmpty()) {
            askAddress();
            return;
        }
        note.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        web.loadUrl(hall());
    }

    // ---- the hall's address ----------------------------------------------------------------

    private String hall() {
        return addresses.getString(HALL, BuildConfig.HALL_URL);
    }

    private String signInPage() {
        String typed = addresses.getString(SIGN_IN, "");
        // The built-in sign-in page belongs to the built-in hall only, never to one the person chose.
        if (!typed.isEmpty() || BuildConfig.HALL_LOGIN_URL.isEmpty() || !hall().equals(BuildConfig.HALL_URL)) {
            return typed;
        }
        return HallAddress.signInPage(BuildConfig.HALL_LOGIN_URL, hall());
    }

    private EditText addressField(int hint, String value) {
        EditText field = new EditText(this);
        field.setHint(hint);
        field.setText(value);
        field.setSingleLine(true);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        return field;
    }

    /** Asked on first run when the build names no hall, and from the menu (Change hall). Closed without an answer, the window says how to return. */
    private void askAddress() {
        EditText hallField = addressField(R.string.hint_hall, hall());
        EditText signInField = addressField(R.string.hint_signin, signInPage());
        LinearLayout form = new LinearLayout(this);
        form.setOrientation(LinearLayout.VERTICAL);
        int pad = Math.round(20 * getResources().getDisplayMetrics().density);
        form.setPadding(pad, pad / 2, pad, 0);
        form.addView(hallField);
        form.addView(signInField);

        AlertDialog ask = new AlertDialog.Builder(this)
            .setTitle(R.string.address_title)
            .setView(form)
            .setPositiveButton(R.string.address_open, null)
            .setNegativeButton(R.string.address_cancel, null)
            .create();
        ask.setOnDismissListener(d -> {
            if (hall().isEmpty()) {
                note.setText(R.string.no_address);
                note.setVisibility(View.VISIBLE);
                web.setVisibility(View.GONE);
            }
        });
        ask.show();
        // Set after show(), so a mistyped address keeps the dialog open instead of closing it.
        ask.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String hall = HallAddress.clean(hallField.getText().toString());
            if (hall == null) {
                hallField.setError(getString(R.string.address_bad));
                return;
            }
            String typed = signInField.getText().toString().trim();
            String page = typed.isEmpty() ? "" : HallAddress.clean(typed);
            if (page == null) {
                signInField.setError(getString(R.string.address_bad));
                return;
            }
            addresses.edit()
                .putString(HALL, hall)
                .putString(SIGN_IN, page.isEmpty() ? "" : HallAddress.signInPage(page, hall))
                .apply();
            invalidateOptionsMenu();
            ask.dismiss();
            load();
        });
    }

    // ---- the window ------------------------------------------------------------------------

    private final class Page extends WebViewClient {

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String scheme = uri.getScheme() == null ? "" : uri.getScheme();
            if (AppSignIn.isHallStart(uri, hall())) {
                signInInBrowser(uri);
                return true;
            }
            if (scheme.equals("http") || scheme.equals("https")) {
                // Every host on the way — the hall, the identity provider, the page itself — stays
                // in this window, because that is how one sign-in is carried.
                return false;
            }
            return handToSystem(uri);
        }

        /** Some WebViews report a redirect only here; the same road, and one tab either way. */
        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            if (url != null && AppSignIn.isHallStart(Uri.parse(url), hall())) {
                view.stopLoading();
                signInInBrowser(Uri.parse(url));
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            CookieManager.getInstance().flush();
            progress.setVisibility(View.GONE);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) {
                return;   // one picture that failed is not the page failing
            }
            CookieManager.getInstance().flush();
            progress.setVisibility(View.GONE);
            note.setText(online() ? R.string.out_of_reach : R.string.out_of_reach_offline);
            note.setVisibility(View.VISIBLE);
            web.setVisibility(View.GONE);
        }
    }

    private final class Chrome extends WebChromeClient {

        @Override
        public void onProgressChanged(WebView view, int percent) {
            if (percent >= 100) {
                progress.setVisibility(View.GONE);
                return;
            }
            progress.setVisibility(View.VISIBLE);
            progress.setProgress(percent);
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            for (String resource : request.getResources()) {
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                    askMicrophone(request);
                    return;
                }
            }
            // The camera and the screen are later phases; until they are built, a page asking
            // for them is answered honestly rather than silently granted.
            request.deny();
        }

        /**
         * The hall opened a new tab (a link with target=_blank, or window.open). Its address
         * arrives on a throwaway window's first load, and the phone's browser gets it; this
         * window stays on the hall.
         */
        @Override
        public boolean onCreateWindow(WebView view, boolean dialog, boolean gesture, Message result) {
            WebView carrier = new WebView(MainActivity.this);
            carrier.setWebViewClient(new WebViewClient() {
                private boolean handed;

                private void hand(WebView v, Uri uri) {
                    String scheme = uri.getScheme() == null ? "" : uri.getScheme();
                    if (handed || scheme.equals("about")) {
                        return;     // window.open('') loads about:blank before its real address
                    }
                    handed = true;
                    v.stopLoading();
                    handToSystem(uri);
                    v.post(v::destroy);
                }

                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                    hand(v, request.getUrl());
                    return true;
                }

                @Override
                public void onPageStarted(WebView v, String url, Bitmap icon) {
                    if (url != null) {
                        hand(v, Uri.parse(url));
                    }
                }
            });
            WebView.WebViewTransport transport = (WebView.WebViewTransport) result.obj;
            transport.setWebView(carrier);
            result.sendToTarget();
            return true;
        }
    }

    /** What the page may ask the shell: its own version. Nothing that reads or changes the phone. */
    static final class Bridge {
        @JavascriptInterface
        public String version() {
            return BuildConfig.VERSION_NAME;
        }
    }

    // ---- the microphone --------------------------------------------------------------------

    /** The hall wants to listen. Android is asked once, and the page's request is answered after. */
    private void askMicrophone(PermissionRequest request) {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
            return;
        }
        if (heldMicAsk != null) {
            heldMicAsk.deny();     // a second ask replaces the first; nobody is left waiting
        }
        heldMicAsk = request;
        requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, ASK_MIC);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] granted) {
        if (code != ASK_MIC || heldMicAsk == null) {
            return;
        }
        PermissionRequest request = heldMicAsk;
        heldMicAsk = null;
        if (granted.length > 0 && granted[0] == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
            return;
        }
        request.deny();
        if (!shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)) {
            // Refused for good: the dialog will not appear again, so the only road left is the
            // app's own settings page. Says so, and opens it.
            new AlertDialog.Builder(this)
                .setTitle(R.string.app_name)
                .setMessage("Bilskirnir cannot hear you without the microphone.\n\n"
                          + "Turn it on for Bilskirnir in Settings, then speak again.")
                .setPositiveButton("Open settings", (d, w) -> {
                    Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                          Uri.fromParts("package", getPackageName(), null));
                    startActivity(i);
                })
                .setNegativeButton("Not now", null)
                .show();
        }
    }

    // ---- the sign-in -----------------------------------------------------------------------

    /** Google will not sign a person in inside this window, so the hall's sign-in opens in the browser. */
    private void signInInBrowser(Uri start) {
        boolean opened = AppSignIn.begin(this, start, hall());
        progress.setVisibility(View.GONE);
        note.setText(opened ? R.string.signin_in_browser : R.string.signin_no_browser);
        note.setVisibility(View.VISIBLE);
        web.setVisibility(View.GONE);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        takeSignIn(intent);
    }

    private boolean takeSignIn(Intent intent) {
        if (!AppSignIn.finish(this, intent, web)) {
            return false;
        }
        note.setVisibility(View.GONE);
        web.setVisibility(View.VISIBLE);
        return true;
    }

    // ---- the menu --------------------------------------------------------------------------

    @Override
    public boolean onCreateOptionsMenu(Menu menu) {
        getMenuInflater().inflate(R.menu.main, menu);
        return true;
    }

    @Override
    public boolean onPrepareOptionsMenu(Menu menu) {
        // The password road exists only where the person typed its page.
        menu.findItem(R.id.action_signin).setVisible(!signInPage().isEmpty());
        return true;
    }

    @Override
    public boolean onOptionsItemSelected(MenuItem item) {
        int id = item.getItemId();
        if (id == R.id.action_reload) {
            load();
            return true;
        }
        if (id == R.id.action_signin) {
            // The hall's own password road, in this window, so the cookie it sets is the one the
            // page will be answered with. A Google sign-in begun here is what the marker above is
            // for; this is the road that needs no identity provider at all.
            note.setVisibility(View.GONE);
            web.setVisibility(View.VISIBLE);
            web.loadUrl(signInPage());
            return true;
        }
        if (id == R.id.action_address) {
            askAddress();
            return true;
        }
        if (id == R.id.action_browser) {
            String url = web.getUrl() == null ? hall() : web.getUrl();
            return handToSystem(Uri.parse(url));
        }
        if (id == R.id.action_about) {
            new AlertDialog.Builder(this)
                .setTitle(R.string.app_name)
                .setMessage("Bilskirnir " + BuildConfig.VERSION_NAME + ", the hall on this phone.\n\n"
                          + "It opens " + (hall().isEmpty() ? "the hall whose address you type" : hall()) + " and adds one thing a page "
                          + "cannot have: permission to use the microphone.\n\n"
                          + "It keeps the address you typed and the hall's sign-in, and no copy of your "
                          + "voice, your screen or your conversations.")
                .setPositiveButton("Close", null)
                .show();
            return true;
        }
        return super.onOptionsItemSelected(item);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) {
            web.goBack();
            return;
        }
        super.onBackPressed();
    }

    // ---- the window's own life -------------------------------------------------------------

    @Override
    protected void onPause() {
        web.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    // ---- small hands -----------------------------------------------------------------------

    private boolean online() {
        ConnectivityManager cm = getSystemService(ConnectivityManager.class);
        if (cm == null) {
            return true;
        }
        NetworkInfo info = cm.getActiveNetworkInfo();
        return info != null && info.isConnected();
    }

    /** A link or a number the window cannot answer itself: the phone's own app gets it. */
    private boolean handToSystem(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) {
            // Nothing on this phone claims the scheme. The window stays where it was.
        }
        return true;
    }
}
