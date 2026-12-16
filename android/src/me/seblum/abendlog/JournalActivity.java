package me.seblum.abendlog;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Shows the AbendLog website inside the app. Other sites open in the browser. */
public final class JournalActivity extends Activity {
    private static final int PAPER = Color.rgb(252, 253, 255);
    private static final int DARK_PAPER = Color.rgb(20, 31, 48);
    private Uri website;
    private FrameLayout root;
    private WebView web;
    private View offline;
    private TextView offlineText;
    private boolean failed;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        website = Uri.parse(getString(R.string.website));
        web = new WebView(this);
        offline = offlineMessage();
        root = new FrameLayout(this);
        root.addView(web);
        root.addView(offline);
        setContentView(root);
        keepClearOfSystemBars(root);
        applyAppearance(getPreferences(MODE_PRIVATE).getBoolean("dark", false));

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        // The website keeps you signed in between launches when it sees this name.
        settings.setUserAgentString(settings.getUserAgentString() + " AbendLogApp");
        web.addJavascriptInterface(new Appearance(), "AbendLogApp");
        // The default client shows the website's confirmation dialogs.
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new JournalClient());
        web.loadUrl(website.toString());
    }

    private void keepClearOfSystemBars(View root) {
        if (Build.VERSION.SDK_INT < 30) return;
        // Android 15 draws apps behind the system bars and the keyboard.
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View view, WindowInsets insets) {
                Insets edge = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(edge.left, edge.top, edge.right, edge.bottom);
                return WindowInsets.CONSUMED;
            }
        });
    }

    /** Matches the app's own surfaces to the appearance chosen on the website. */
    private void applyAppearance(boolean dark) {
        int paper = dark ? DARK_PAPER : PAPER;
        root.setBackgroundColor(paper);
        web.setBackgroundColor(paper);
        offline.setBackgroundColor(paper);
        offlineText.setTextColor(dark ? Color.rgb(230, 237, 247) : Color.rgb(23, 41, 65));
        if (Build.VERSION.SDK_INT >= 30) {
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(dark ? 0 : light, light);
        } else {
            root.setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(paper);
            if (Build.VERSION.SDK_INT >= 30) getWindow().setNavigationBarColor(paper);
        }
    }

    /** The website calls this whenever its appearance is applied. Only the journal is shown here. */
    private final class Appearance {
        @JavascriptInterface
        public void setDark(final boolean dark) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    getPreferences(MODE_PRIVATE).edit().putBoolean("dark", dark).apply();
                    applyAppearance(dark);
                }
            });
        }
    }

    private View offlineMessage() {
        int space = Math.round(24 * getResources().getDisplayMetrics().density);
        TextView text = new TextView(this);
        offlineText = text;
        text.setText("AbendLog can't be reached. Check your internet connection.");
        text.setTextSize(16);
        text.setGravity(Gravity.CENTER);
        text.setPadding(0, 0, 0, space);
        Button retry = new Button(this);
        retry.setText("Try again");
        retry.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                web.loadUrl(website.toString());
            }
        });
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(space, space, space, space);
        box.addView(text);
        box.addView(retry, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        box.setVisibility(View.GONE);
        return box;
    }

    /** Leaves the app open in the background, so an unsaved entry is still there afterwards. */
    @Override
    public void onBackPressed() {
        moveTaskToBack(true);
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    private final class JournalClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri target = request.getUrl();
            if (website.getScheme().equals(target.getScheme()) && website.getAuthority().equals(target.getAuthority())) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, target).addCategory(Intent.CATEGORY_BROWSABLE));
            } catch (ActivityNotFoundException e) {
                // Nothing on this phone can open the link.
            }
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            failed = false;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (!request.isForMainFrame()) return;
            failed = true;
            offline.setVisibility(View.VISIBLE);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (!failed) offline.setVisibility(View.GONE);
        }

        /** Android may stop the page to free memory while the app is in the background. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            recreate();
            return true;
        }
    }
}
