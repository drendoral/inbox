package io.github.drendoral.inbox;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;
import java.util.ArrayList;

/**
 * Inbox: shows https://drendoral.github.io/inbox/ full screen. Unlike the
 * Chrome-based version, this app draws its own status-bar area, so it can
 * match the page's background on every device.
 */
public class MainActivity extends Activity {

    private static final String HOME = "https://drendoral.github.io/inbox/";
    private static final String HOST = "drendoral.github.io";
    private static final int REQ_MIC = 1;

    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private SpeechRecognizer recognizer;
    private boolean sessionOpen;   // a speech session is running (one "end" per session)

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        // The root's background shows behind the status and navigation bars;
        // its padding keeps the page out from under them and the keyboard.
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.bg));
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsets.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            return WindowInsets.CONSUMED;
        });

        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        // Dark status-bar icons on the light page, light icons in dark mode.
        boolean night = (getResources().getConfiguration().uiMode
                & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        WindowInsetsController bars = getWindow().getInsetsController();
        if (bars != null) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            bars.setSystemBarsAppearance(night ? 0 : light, light);
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);

        web.addJavascriptInterface(new SpeechBridge(), "AndroidSpeech");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith("/inbox")) {
                    return false;                          // stay inside the app
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u)); // anything else: the browser
                } catch (Exception ignored) { }
                return true;
            }
        });

        if (state != null) web.restoreState(state);
        else web.loadUrl(urlFor(getIntent()));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (Intent.ACTION_SEND.equals(intent.getAction())) web.loadUrl(urlFor(intent));
    }

    /** The start page, or the page with shared text filled in (the app reads ?text=). */
    private String urlFor(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return HOME;
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        String title = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        StringBuilder url = new StringBuilder(HOME).append('?');
        if (text != null) url.append("text=").append(enc(text)).append('&');
        if (title != null) url.append("title=").append(enc(title));
        return url.toString();
    }

    private static String enc(String s) {
        try { return URLEncoder.encode(s, "UTF-8"); }
        catch (UnsupportedEncodingException e) { return ""; }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (recognizer != null) recognizer.cancel();
        if (sessionOpen) emit("error", "aborted");
        endSession();
    }

    @Override
    protected void onDestroy() {
        if (recognizer != null) recognizer.destroy();
        web.destroy();
        super.onDestroy();
    }

    // ------------------------------------------------------------ speech

    /**
     * Called from the page (see speech-bridge.js). Android's WebView has no
     * working voice typing, so the page's SpeechRecognition is backed by this.
     */
    private class SpeechBridge {
        @JavascriptInterface public void start(String lang) { main.post(() -> startListening(lang)); }
        @JavascriptInterface public void stop() { main.post(() -> { if (recognizer != null) recognizer.stopListening(); }); }
    }

    private void startListening(String lang) {
        sessionOpen = true;
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, REQ_MIC);
            return;
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            emit("error", "not-supported");
            endSession();
            return;
        }
        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer.setRecognitionListener(listener);
        }
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang == null || lang.isEmpty() ? "en-US" : lang);
        i.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        i.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());
        recognizer.startListening(i);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        if (code != REQ_MIC) return;
        boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        // The finger has usually left the button while the question was shown:
        // end this press quietly; the next press records.
        emit("error", granted ? "aborted" : "not-allowed");
        endSession();
    }

    private final RecognitionListener listener = new RecognitionListener() {
        @Override public void onPartialResults(Bundle b) { sendText(b); }
        @Override public void onResults(Bundle b) { sendText(b); endSession(); }
        @Override public void onError(int error) {
            String e;
            switch (error) {
                case SpeechRecognizer.ERROR_NO_MATCH:
                case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: e = "no-speech"; break;
                case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: e = "not-allowed"; break;
                case SpeechRecognizer.ERROR_NETWORK:
                case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                case SpeechRecognizer.ERROR_SERVER: e = "network"; break;
                default: e = "aborted";
            }
            emit("error", e);
            endSession();
        }
        @Override public void onReadyForSpeech(Bundle b) { }
        @Override public void onBeginningOfSpeech() { }
        @Override public void onRmsChanged(float v) { }
        @Override public void onBufferReceived(byte[] b) { }
        @Override public void onEndOfSpeech() { }
        @Override public void onEvent(int t, Bundle b) { }
    };

    private void sendText(Bundle b) {
        ArrayList<String> r = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (r != null && !r.isEmpty() && r.get(0) != null) emit("result", r.get(0));
    }

    private void endSession() {
        if (!sessionOpen) return;
        sessionOpen = false;
        emit("end", "");
    }

    /** Calls window.__androidSpeech(type, text) in the page. */
    private void emit(String type, String text) {
        String js = "window.__androidSpeech && window.__androidSpeech("
                + JSONObject.quote(type) + "," + JSONObject.quote(text) + ")";
        web.evaluateJavascript(js, null);
    }
}
