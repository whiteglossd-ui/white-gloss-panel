package de.whitegloss.werkstatt.panelnext;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.Icon;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.net.URI;
import java.util.ArrayList;
import java.util.List;

public final class MainActivity extends Activity {
    private static final int MIC_REQUEST = 702;
    private static final int NOTICE_REQUEST = 703;
    private static final int BG = 0xff05060a, SURFACE = 0xff101218;
    private static final int TEXT = 0xffeef0f3, MUTED = 0xffb9c1cb, LINE = 0xff313641;
    private static final int MAX_WAIT_MS = 22_000;
    private static final String WORKSPACE_GUARD = "location.origin === 'https://panel.white-gloss.de'"
        + " && location.pathname === '/' && document.querySelector('.workspace[data-screen]')";

    private final Handler timer = new Handler(Looper.getMainLooper());
    private WebView web;
    private FrameLayout content;
    private LinearLayout loading, error;
    private ProgressBar progress;
    private TextView section, errorTitle, errorDetail;
    private PanelFiles files;
    private PanelUpdates updates;
    private PermissionRequest pendingMic;
    private AlertDialog activeDialog;
    private Runnable timeout, shortcutRetry;
    private PanelRoute.Destination requestedShortcut;
    private String lastRequested = PanelRoute.HOME;
    private boolean failed, shown;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        configureWindow();
        buildUi();
        files = new PanelFiles(this);
        updates = new PanelUpdates(this);
        requestedShortcut = shortcutFrom(getIntent());
        String pushRoute=getIntent().getStringExtra("wgPushRoute");
        if(pushRoute!=null)lastRequested=PanelRoute.HOME+NativePush.route(pushRoute).substring(1);
        setIntent(new Intent(this, MainActivity.class));
        if (state != null && PanelRoute.trusted(state.getString("requested"))) {
            lastRequested = state.getString("requested");
        }
        if (createWebView()) {
            Bundle saved = state == null ? null : state.getBundle("web");
            if (saved == null || web.restoreState(saved) == null) {
                load(requestedShortcut == null ? lastRequested : requestedShortcut.url());
            } else {
                armTimeout(web);
            }
        }
        registerShortcuts();
        updates.check(false);
    }

    private void configureWindow() {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) c.setSystemBarsAppearance(0,
                WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
        }
    }

    private void buildUi() {
        LinearLayout shell = vertical(BG);
        setContentView(shell);
        if (Build.VERSION.SDK_INT >= 30) {
            shell.setOnApplyWindowInsetsListener((v, inset) -> {
                Insets vis = inset.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets ime = inset.getInsets(WindowInsets.Type.ime());
                v.setPadding(vis.left, vis.top, vis.right, Math.max(vis.bottom, ime.bottom));
                return WindowInsets.CONSUMED;
            });
            shell.requestApplyInsets();
        }

        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(13), 0, dp(7), 0);
        bar.setBackgroundColor(BG);
        shell.addView(bar, new LinearLayout.LayoutParams(-1, dp(54)));

        TextView mark = label("WG", 12, BG, true);
        mark.setGravity(Gravity.CENTER);
        mark.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        mark.setBackground(box(MUTED, MUTED, 8));
        bar.addView(mark, new LinearLayout.LayoutParams(dp(31), dp(31)));

        LinearLayout brand = vertical(BG);
        LinearLayout.LayoutParams brandParams = new LinearLayout.LayoutParams(0, -2, 1);
        brandParams.leftMargin = dp(10);
        bar.addView(brand, brandParams);
        TextView name = label("WHITE-GLOSS", 10, MUTED, true);
        name.setLetterSpacing(0.10f);
        brand.addView(name);
        section = label("Panel", 15, TEXT, true);
        section.setSingleLine(true);
        section.setEllipsize(TextUtils.TruncateAt.END);
        brand.addView(section);

        Button menu = button("Schnellzugriff", false);
        menu.setOnClickListener(v -> showCommands());
        bar.addView(menu, new LinearLayout.LayoutParams(-2, dp(48)));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgressTintList(ColorStateList.valueOf(MUTED));
        progress.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        progress.setVisibility(View.INVISIBLE);
        shell.addView(progress, new LinearLayout.LayoutParams(-1, dp(2)));
        content = new FrameLayout(this);
        shell.addView(content, new LinearLayout.LayoutParams(-1, 0, 1));

        loading = messagePanel();
        TextView loadingText = label("Panel wird geladen", 20, TEXT, true);
        loadingText.setGravity(Gravity.CENTER);
        loading.addView(loadingText, row(-2, 0));
        TextView loadingHint = label("Dein bestehendes White-Gloss-Panel", 14, MUTED, false);
        loadingHint.setGravity(Gravity.CENTER);
        loading.addView(loadingHint, row(-2, 8));
        content.addView(loading, match());

        error = messagePanel();
        errorTitle = label("Panel gerade nicht erreichbar", 23, TEXT, true);
        errorTitle.setGravity(Gravity.CENTER);
        error.addView(errorTitle, row(-2, 0));
        errorDetail = label("Prüfe deine Verbindung und lade erneut.", 15, MUTED, false);
        errorDetail.setGravity(Gravity.CENTER);
        error.addView(errorDetail, row(-2, 9));
        Button retry = button("Erneut versuchen", true);
        retry.setOnClickListener(v -> retry());
        error.addView(retry, row(dp(50), 22));
        error.setVisibility(View.GONE);
        content.addView(error, match());
    }

    private boolean createWebView() {
        try { web = new WebView(this); }
        catch (RuntimeException unavailable) {
            web = null;
            showError("Android WebView fehlt", "Aktualisiere Android System WebView oder Chrome und versuche es erneut.");
            return false;
        }
        web.setBackgroundColor(BG);
        web.setWebViewClient(new PanelClient());
        web.setWebChromeClient(new PanelChrome());
        web.setDownloadListener((url, agent, disposition, type, length) -> {
            if (web != null && PanelRoute.trusted(web.getUrl())) {
                files.download(url, agent, disposition, type, length);
            }
        });
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setSafeBrowsingEnabled(true);
        settings.setGeolocationEnabled(false);
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, false);
        content.addView(web, 0, match());
        return true;
    }

    private final class PanelClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            if (PanelRoute.trusted(url)) return false;
            if (request.isForMainFrame() && PanelRoute.external(url)
                && (request.hasGesture() || (request.isRedirect() && PanelRoute.trusted(view.getUrl())))) {
                askExternal(url);
            }
            return true;
        }

        @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            if (view != web || !PanelRoute.trusted(url)) return;
            lastRequested = url;
            failed = false;
            error.setVisibility(View.GONE);
            progress.setVisibility(View.VISIBLE);
            progress.setProgress(8);
            armTimeout(view);
        }

        @Override public void onPageCommitVisible(WebView view, String url) { pageReady(view, url); }
        @Override public void onPageFinished(WebView view, String url) { pageReady(view, url); }

        @Override public void doUpdateVisitedHistory(WebView view, String url, boolean reload) {
            if (view != web || !PanelRoute.trusted(url)) return;
            lastRequested = url;
            updateSection(url);
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError problem) {
            if (view == web && request.isForMainFrame() && PanelRoute.trusted(request.getUrl().toString())) {
                showError("Panel gerade nicht erreichbar", "Prüfe WLAN oder mobile Daten und versuche es erneut.");
            }
        }

        @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (view == web && request.isForMainFrame() && PanelRoute.trusted(request.getUrl().toString())
                && response.getStatusCode() >= 500) {
                showError("Der Panel-Server antwortet nicht", "Deine gespeicherten Daten bleiben im Panel. Versuche es gleich noch einmal.");
            }
        }

        @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError ssl) {
            handler.cancel();
            if (view == web && (lastRequested.equals(ssl.getUrl()) || PanelRoute.HOME.equals(ssl.getUrl()))) {
                showError("Sichere Verbindung fehlgeschlagen", "Die App hat die Verbindung zum Schutz deiner Daten beendet.");
            }
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            content.removeView(view);
            if (view == web) {
                web = null;
                pendingMic = null;
                shown = false;
                showError("Panel-Ansicht wurde beendet", "Du kannst die Ansicht erneut öffnen.");
            }
            view.destroy();
            return true;
        }
    }

    private final class PanelChrome extends WebChromeClient {
        @Override public void onProgressChanged(WebView view, int value) {
            if (view != web || failed) return;
            progress.setProgress(value);
            progress.setVisibility(value >= 100 ? View.INVISIBLE : View.VISIBLE);
        }

        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (view == web && PanelRoute.trusted(view.getUrl())) return files.choose(callback, params);
            callback.onReceiveValue(null);
            return true;
        }

        @Override public void onPermissionRequest(PermissionRequest request) {
            if (!mayUseMic(request) || pendingMic != null) { request.deny(); return; }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
            } else {
                pendingMic = request;
                requestPermissions(new String[] { Manifest.permission.RECORD_AUDIO }, MIC_REQUEST);
            }
        }

        @Override public void onPermissionRequestCanceled(PermissionRequest request) {
            if (request == pendingMic) pendingMic = null;
        }
    }

    private boolean mayUseMic(PermissionRequest request) {
        if (request == null || request.getOrigin() == null || web == null || !hasWindowFocus()
            || !PanelRoute.trusted(web.getUrl()) || !PanelRoute.trusted(request.getOrigin().toString())) return false;
        String[] permissions = request.getResources();
        return permissions.length == 1 && PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(permissions[0]);
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] grants) {
        super.onRequestPermissionsResult(code, names, grants);
        if (code == NOTICE_REQUEST) {
            if (grants.length == 1 && grants[0] == PackageManager.PERMISSION_GRANTED) enableNotifications();
            else showNotificationSettings();
            return;
        }
        if (code != MIC_REQUEST || pendingMic == null) return;
        PermissionRequest request = pendingMic;
        pendingMic = null;
        // The permission dialog can still hold window focus on some Android versions.
        if (grants.length == 1 && grants[0] == PackageManager.PERMISSION_GRANTED && web != null
            && PanelRoute.trusted(web.getUrl()) && PanelRoute.trusted(request.getOrigin().toString())) {
            request.grant(new String[] { PermissionRequest.RESOURCE_AUDIO_CAPTURE });
        } else request.deny();
    }

    private void pageReady(WebView view, String url) {
        if (view != web || failed || !PanelRoute.trusted(url) || !url.equals(view.getUrl())) return;
        cancelTimeout();
        shown = true;
        loading.setVisibility(View.GONE);
        updateSection(url);
        if (PanelRoute.operatorPage(url)) { PanelNotifications.sync(this);NativePush.connect(this,false); }
        else if (url.startsWith(PanelRoute.HOME + "auth/")) PanelNotifications.resetBaseline(this);
        if (requestedShortcut != null && PanelRoute.operatorPage(url)) {
            PanelRoute.Destination target = requestedShortcut;
            if (url.endsWith("#" + target.route)) requestedShortcut = null;
            else scheduleShortcut(view, 8);
        }
    }

    private void scheduleShortcut(WebView view, int attempts) {
        if (shortcutRetry != null || attempts == 0) return;
        shortcutRetry = () -> {
            shortcutRetry = null;
            PanelRoute.Destination target = requestedShortcut;
            if (view != web || failed || target == null || !PanelRoute.operatorPage(view.getUrl())) return;
            view.evaluateJavascript(navigationScript(target), result -> {
                if (requestedShortcut != target) return;
                if ("true".equals(result)) requestedShortcut = null;
                else scheduleShortcut(view, attempts - 1);
            });
        };
        timer.postDelayed(shortcutRetry, 500);
    }

    private void load(String url) {
        if (web == null || !PanelRoute.trusted(url)) return;
        lastRequested = url;
        failed = false;
        error.setVisibility(View.GONE);
        if (!shown) loading.setVisibility(View.VISIBLE);
        armTimeout(web);
        web.loadUrl(url);
    }

    private void retry() {
        if (web == null && !createWebView()) return;
        web.stopLoading();
        load(lastRequested);
    }

    private void armTimeout(WebView awaited) {
        cancelTimeout();
        timeout = () -> {
            if (web != awaited || failed) return;
            awaited.stopLoading();
            showError("Verbindung dauert zu lange", "Das Panel hat noch nicht geantwortet. Versuche es erneut.");
        };
        timer.postDelayed(timeout, MAX_WAIT_MS);
    }

    private void cancelTimeout() {
        if (timeout != null) timer.removeCallbacks(timeout);
        timeout = null;
    }

    private void showError(String title, String detail) {
        cancelTimeout();
        failed = true;
        section.setText("Verbindung");
        progress.setVisibility(View.INVISIBLE);
        loading.setVisibility(View.GONE);
        errorTitle.setText(title);
        errorDetail.setText(detail);
        error.setVisibility(View.VISIBLE);
        error.announceForAccessibility(title);
    }

    private void updateSection(String url) {
        if (failed) return;
        URI uri = PanelRoute.parse(url);
        PanelRoute.Destination d = uri == null ? null : PanelRoute.Destination.fromFragment(uri.getFragment());
        section.setText(d == null ? "Panel" : d.label);
    }

    private void showCommands() {
        ScrollView scroll = new ScrollView(this);
        LinearLayout list = vertical(SURFACE);
        list.setPadding(dp(18), dp(6), dp(18), dp(12));
        scroll.addView(list);
        TextView help = label("Direkt zu deinem Arbeitsbereich", 14, MUTED, false);
        list.addView(help, row(-2, 4));
        for (PanelRoute.Destination d : PanelRoute.Destination.values()) {
            Button action = button(d.label, false);
            action.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
            action.setOnClickListener(v -> { dismissDialog(); navigateInPanel(d); });
            list.addView(action, row(dp(48), 3));
        }
        Button ai = button("KI-Assistent öffnen", true);
        ai.setOnClickListener(v -> { dismissDialog(); openAi(); });
        list.addView(ai, row(dp(50), 12));
        Button alerts = button("Benachrichtigungen", false);
        alerts.setOnClickListener(v -> { dismissDialog(); showNotifications(); });
        list.addView(alerts, row(dp(48), 12));
        Button update = button("Auf Android-Updates prüfen", false);
        update.setOnClickListener(v -> { dismissDialog(); updates.check(true); });
        list.addView(update, row(dp(48), 3));
        TextView version = label("Android-Version " + updates.currentVersionLabel(), 12, MUTED, false);
        list.addView(version, row(-2, 8));
        dismissDialog();
        activeDialog = new AlertDialog.Builder(this).setTitle("Schnellzugriff").setView(scroll)
            .setNegativeButton("Schließen", (dialog, which) -> {}).create();
        activeDialog.show();
    }

    private void showNotifications() {
        boolean enabled = PanelNotifications.enabled(this);
        String message = NativePush.summary(this)+"\n\nAnfragen, Nachrichten und Erinnerungen können direkt vom Panel eintreffen. Android verwaltet Ton und Vibration je Kategorie.";
        AlertDialog.Builder builder = new AlertDialog.Builder(this).setTitle("Benachrichtigungen")
            .setMessage(message).setNegativeButton("Schließen", null);
        if (enabled) {
            builder.setPositiveButton("Deaktivieren", (dialog, which) -> {
                PanelNotifications.setEnabled(this, false); NativePush.disconnect(this);
                toast("Panel-Benachrichtigungen deaktiviert.");
            });
            if(PanelNotifications.allowed(this)) builder.setNeutralButton("Testmeldung jetzt",(d,w)->{NativePush.connect(this,true);toast("Test angefordert. Eingang in der Benachrichtigungsleiste prüfen.");});
            else builder.setNeutralButton("Android-Einstellungen", (dialog, which) -> showNotificationSettings());
        } else {
            builder.setPositiveButton("Aktivieren", (dialog, which) -> {
                PanelNotifications.ensureChannel(this);
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, NOTICE_REQUEST);
                } else enableNotifications();
            });
        }
        activeDialog = builder.create();
        activeDialog.show();
    }

    private void enableNotifications() {
        if (!PanelNotifications.allowed(this)) { showNotificationSettings(); return; }
        boolean enabled=PanelNotifications.setEnabled(this,true);
        if(enabled)NativePush.connect(this,false);
        toast(enabled ? "Panel-Benachrichtigungen aktiviert."
            : "Die Hintergrundprüfung konnte nicht eingerichtet werden.");
    }

    private void showNotificationSettings() {
        dismissDialog();
        activeDialog = new AlertDialog.Builder(this).setTitle("Android-Benachrichtigungen sind gesperrt")
            .setMessage("Erlaube Benachrichtigungen für White-Gloss Panel Test in den Android-Einstellungen. "
                + "Wenn sie noch nicht aktiviert waren, tippe danach erneut auf Aktivieren.")
            .setNegativeButton("Später", null)
            .setPositiveButton("Einstellungen", (dialog, which) -> {
                try { startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())); }
                catch (ActivityNotFoundException unavailable) { toast("Android-Einstellungen konnten nicht geöffnet werden."); }
            }).create();
        activeDialog.show();
    }

    private void navigateInPanel(PanelRoute.Destination dest) {
        requestedShortcut = null;
        if (web == null || failed || !PanelRoute.operatorPage(web.getUrl())) {
            toast(failed ? "Verbinde dich zuerst wieder mit dem Panel." : "Öffne zuerst das angemeldete Panel.");
            return;
        }
        web.evaluateJavascript(navigationScript(dest), result -> {
            if (!"true".equals(result)) toast("Öffne zuerst das angemeldete Panel.");
        });
    }

    private String navigationScript(PanelRoute.Destination dest) {
        // Fixed enum destinations only. The existing hashchange handler keeps its own draft confirmation.
        return "(() => { if (!(" + WORKSPACE_GUARD + ")) return false;"
            + " location.hash = '" + dest.route + "'; return true; })()";
    }

    private void openAi() {
        if (web == null || failed || !PanelRoute.operatorPage(web.getUrl())) {
            toast("Öffne zuerst das angemeldete Panel.");
            return;
        }
        web.evaluateJavascript("(() => { if (!(" + WORKSPACE_GUARD + ")) return false;"
            + " const b = document.querySelector('button.ki-fab[aria-label=\"KI-Assistent öffnen\"]');"
            + " if (!b || b.disabled || !b.getClientRects().length) return false; b.click(); return true; })()", result -> {
                if (!"true".equals(result)) toast("Der KI-Assistent ist in dieser Ansicht nicht verfügbar.");
            });
    }

    private void askExternal(String url) {
        if (activeDialog != null && activeDialog.isShowing()) return;
        URI target = PanelRoute.parse(url);
        if (target == null) return;
        String name = target.getHost() == null ? "einer anderen App" : target.getHost();
        activeDialog = new AlertDialog.Builder(this).setTitle("Außerhalb des Panels öffnen?")
            .setMessage("Der Link wird in " + name + " geöffnet. Das Panel bleibt hier geöffnet.")
            .setNegativeButton("Abbrechen", null)
            .setPositiveButton("Öffnen", (dialog, which) -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE)); }
                catch (ActivityNotFoundException | SecurityException unavailable) { toast("Keine passende App gefunden."); }
            }).create();
        activeDialog.show();
    }

    private void registerShortcuts() {
        ShortcutManager manager = getSystemService(ShortcutManager.class);
        if (manager == null || manager.isRateLimitingActive()) return;
        PanelRoute.Destination[] items = { PanelRoute.Destination.CALENDAR, PanelRoute.Destination.TASKS,
            PanelRoute.Destination.ORDERS, PanelRoute.Destination.MAIL };
        List<ShortcutInfo> shortcuts = new ArrayList<>();
        int limit = Math.min(items.length, manager.getMaxShortcutCountPerActivity());
        for (int i = 0; i < limit; i++) {
            PanelRoute.Destination d = items[i];
            Intent open = new Intent(this, MainActivity.class).setAction(Intent.ACTION_VIEW)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra(PanelRoute.EXTRA_DESTINATION, d.id);
            shortcuts.add(new ShortcutInfo.Builder(this, d.id).setShortLabel(d.label)
                .setIcon(Icon.createWithResource(this, R.mipmap.ic_launcher)).setIntent(open).setRank(i).build());
        }
        try { manager.setDynamicShortcuts(shortcuts); }
        catch (IllegalArgumentException | IllegalStateException ignored) { /* Launcher shortcut support varies. */ }
    }

    private static PanelRoute.Destination shortcutFrom(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return null;
        try { return PanelRoute.Destination.fromId(intent.getStringExtra(PanelRoute.EXTRA_DESTINATION)); }
        catch (RuntimeException invalidIntent) { return null; }
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String path=intent.getStringExtra("wgPushRoute");
        if(path!=null){load(PanelRoute.HOME+NativePush.route(path).substring(1));return;}
        PanelRoute.Destination target = shortcutFrom(intent);
        if (target == null) return;
        if (web != null && !failed && PanelRoute.operatorPage(web.getUrl())) navigateInPanel(target);
        else {
            requestedShortcut = target;
            toast(failed ? "Der Schnellzugriff ist nach der Verbindung bereit." : "Melde dich zuerst im Panel an.");
        }
    }

    @Override public void onBackPressed() {
        if (activeDialog != null && activeDialog.isShowing()) { dismissDialog(); return; }
        if (web != null && web.canGoBack()) {
            cancelTimeout();
            failed = false;
            error.setVisibility(View.GONE);
            web.goBack();
        } else super.onBackPressed();
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (!files.onActivityResult(requestCode, resultCode, data)) super.onActivityResult(requestCode, resultCode, data);
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putString("requested", lastRequested);
        if (web != null) {
            Bundle saved = new Bundle();
            if (web.saveState(saved) != null) state.putBundle("web", saved);
        }
    }

    @Override protected void onPause() {
        PanelNotifications.setForeground(false);
        if (web != null) {
            web.onPause();
            CookieManager.getInstance().flush();
        }
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        PanelNotifications.setForeground(true);
        if (web != null) web.onResume();
        PanelNotifications.sync(this);
    }

    @Override protected void onDestroy() {
        cancelTimeout();
        if (shortcutRetry != null) timer.removeCallbacks(shortcutRetry);
        dismissDialog();
        if (pendingMic != null && web != null) pendingMic.deny();
        pendingMic = null;
        if (files != null) files.close();
        if (updates != null) updates.close();
        if (web != null) {
            content.removeView(web);
            web.stopLoading();
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    private void dismissDialog() {
        if (activeDialog != null) activeDialog.dismiss();
        activeDialog = null;
    }

    private LinearLayout messagePanel() {
        LinearLayout view = vertical(BG);
        view.setGravity(Gravity.CENTER);
        view.setPadding(dp(28), dp(20), dp(28), dp(20));
        view.setClickable(true);
        return view;
    }

    private LinearLayout vertical(int color) {
        LinearLayout v = new LinearLayout(this);
        v.setOrientation(LinearLayout.VERTICAL);
        v.setBackgroundColor(color);
        return v;
    }

    private TextView label(String words, int size, int color, boolean bold) {
        TextView label = new TextView(this);
        label.setText(words);
        label.setTextSize(size);
        label.setTextColor(color);
        if (bold) label.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return label;
    }

    private Button button(String text, boolean filled) {
        Button v = new Button(this);
        v.setAllCaps(false);
        v.setText(text);
        v.setTextSize(14);
        v.setTextColor(filled ? BG : TEXT);
        v.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        v.setMinHeight(dp(48));
        v.setMinimumHeight(dp(48));
        v.setPadding(dp(12), 0, dp(12), 0);
        v.setBackground(new RippleDrawable(ColorStateList.valueOf(filled ? 0x30000000 : 0x30ffffff),
            box(filled ? MUTED : SURFACE, filled ? MUTED : LINE, 10), null));
        return v;
    }

    private GradientDrawable box(int color, int border, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setStroke(dp(1), border);
        shape.setCornerRadius(dp(radius));
        return shape;
    }

    private int dp(int px) { return Math.round(px * getResources().getDisplayMetrics().density); }
    private FrameLayout.LayoutParams match() { return new FrameLayout.LayoutParams(-1, -1); }
    private LinearLayout.LayoutParams row(int height, int margin) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, height);
        p.topMargin = dp(margin);
        return p;
    }
    private void toast(String message) { Toast.makeText(this, message, Toast.LENGTH_SHORT).show(); }
}
