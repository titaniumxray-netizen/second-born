package com.secondborn.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    private static final String PREFS_NAME = "second_born_prefs";
    private static final String KEY_STATE = "app_state_json";
    private static final String KEY_LIVE_URL = "live_dashboard_url";

    private WebView webView;
    private SharedPreferences prefs;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#09090b"));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUserAgentString(settings.getUserAgentString() + " SecondBornAndroid/1.0");

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient());
        webView.addJavascriptInterface(new SecondBornBridge(), "SecondBornBridge");

        setContentView(webView);

        String savedLiveUrl = prefs.getString(KEY_LIVE_URL, "");
        if (savedLiveUrl != null && (savedLiveUrl.startsWith("https://") || savedLiveUrl.startsWith("http://"))) {
            webView.loadUrl(savedLiveUrl);
        } else {
            webView.loadUrl("file:///android_asset/index.html");
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else if (webView != null && webView.getUrl() != null && !webView.getUrl().startsWith("file:///android_asset/")) {
            webView.loadUrl("file:///android_asset/index.html");
        } else {
            super.onBackPressed();
        }
    }

    public class SecondBornBridge {
        @JavascriptInterface
        public String loadState() {
            return prefs.getString(KEY_STATE, "");
        }

        @JavascriptInterface
        public void saveState(String json) {
            prefs.edit().putString(KEY_STATE, json).apply();
        }

        @JavascriptInterface
        public String getLiveUrl() {
            return prefs.getString(KEY_LIVE_URL, "");
        }

        @JavascriptInterface
        public void openLiveUrl(String url) {
            final String clean = url == null ? "" : url.trim();
            prefs.edit().putString(KEY_LIVE_URL, clean).apply();
            runOnUiThread(() -> {
                if (clean.startsWith("https://") || clean.startsWith("http://")) {
                    webView.loadUrl(clean);
                } else {
                    webView.loadUrl("file:///android_asset/index.html");
                }
            });
        }
    }
}
