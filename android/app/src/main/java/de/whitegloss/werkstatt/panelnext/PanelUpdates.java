package de.whitegloss.werkstatt.panelnext;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.IOException;
import java.io.InputStream;
import java.net.CookieHandler;
import java.net.URI;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.net.ssl.HttpsURLConnection;

/** Read-only release check. Installation is always handed off to Android through the browser. */
final class PanelUpdates {
    private static final int NETWORK_TIMEOUT_MS = 6_000;
    private static final String LAST_SHOWN = "last-noticed-version";
    private final Activity activity;
    private final SharedPreferences preferences;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final long installedVersion;
    private final String installedLabel;
    private boolean closed, inFlight, manualRequested;
    private AlertDialog dialog;

    @SuppressWarnings("deprecation")
    PanelUpdates(Activity activity) {
        this.activity = activity;
        preferences = activity.getSharedPreferences("panel-updates", Activity.MODE_PRIVATE);
        long code = -1;
        String label = "";
        try {
            PackageInfo app = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0);
            code = Build.VERSION.SDK_INT >= 28 ? app.getLongVersionCode() : app.versionCode;
            if (app.versionName != null) label = app.versionName;
        } catch (PackageManager.NameNotFoundException ignored) {
            // A failed installed-version lookup cannot safely classify the update.
        }
        installedVersion = code;
        installedLabel = label;
    }

    String currentVersionLabel() { return installedLabel; }

    /** Called on the activity thread. A manual request joins any running automatic check. */
    void check(boolean manual) {
        if (closed) return;
        if (installedVersion < 1L) {
            if (manual) toast("Die installierte App-Version konnte nicht bestimmt werden.");
            return;
        }
        if (manual) manualRequested = true;
        if (inFlight) return;
        inFlight = true;
        worker.execute(() -> {
            Result result = readVersion();
            activity.runOnUiThread(() -> show(result));
        });
    }

    private Result readVersion() {
        HttpsURLConnection connection = null;
        try {
            // HttpsURLConnection can consult a global Java cookie handler if one has been installed.
            // The updater never needs a session: fail closed rather than using ambient cookies.
            if (CookieHandler.getDefault() != null) return Result.unknown();
            connection = (HttpsURLConnection) URI.create(PanelUpdateRelease.VERSION_FEED).toURL().openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(NETWORK_TIMEOUT_MS);
            connection.setReadTimeout(NETWORK_TIMEOUT_MS);
            connection.setRequestMethod("GET");
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("User-Agent", "White-Gloss-Android-Updater");
            // No WebView session or credentials are accessed or sent for this public manifest.
            int status = connection.getResponseCode();
            if (status == 404 || status == 410) return Result.missing();
            if (status != 200) return Result.unknown();
            String contentType = connection.getContentType();
            if (contentType == null || !"application/json".equals(contentType.split(";", 2)[0].trim().toLowerCase(Locale.ROOT))
                || connection.getContentLengthLong() > PanelUpdateRelease.MAX_FEED_BYTES) return Result.unknown();
            try (InputStream stream = connection.getInputStream()) {
                JSONTokener parser = new JSONTokener(PanelUpdateRelease.readFeed(stream));
                Object decoded = parser.nextValue();
                if (!(decoded instanceof JSONObject) || parser.nextClean() != '\0') return Result.unknown();
                JSONObject manifest = (JSONObject) decoded;
                PanelUpdateRelease release = PanelUpdateRelease.fromValues(manifest.opt("versionCode"), manifest.opt("apkUrl"));
                return release == null ? Result.unknown() : Result.valid(release);
            }
        } catch (IOException | JSONException | RuntimeException ignored) {
            return Result.unknown();
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void show(Result result) {
        boolean manual = manualRequested;
        manualRequested = false;
        inFlight = false;
        if (closed || activity.isFinishing() || activity.isDestroyed()) return;
        PanelUpdateRelease release = result.release;
        if (release == null) {
            if (manual) toast(result.missing ? "Der Update-Kanal ist noch nicht eingerichtet." : "Update-Prüfung gerade nicht möglich.");
            return;
        }
        if (!release.newerThan(installedVersion)) {
            if (manual) toast("Kein neueres Android-Update verfügbar.");
            return;
        }
        if (dialog != null && dialog.isShowing()) return;
        if (!manual && release.versionCode <= preferences.getLong(LAST_SHOWN, 0L)) return;
        dialog = new AlertDialog.Builder(activity)
            .setTitle("Android-Update verfügbar")
            .setMessage("Version " + release.versionLabel + " ist verfügbar. Der Download öffnet sich außerhalb der App. "
                + "Du bestätigst die Installation in Android.")
            .setNegativeButton("Später", null)
            .setPositiveButton("Download öffnen", (view, which) -> openBrowser(release))
            .create();
        dialog.show();
        preferences.edit().putLong(LAST_SHOWN, Math.max(release.versionCode, preferences.getLong(LAST_SHOWN, 0L))).apply();
    }

    private void openBrowser(PanelUpdateRelease release) {
        if (closed || activity.isFinishing()) return;
        try {
            Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(release.apkUrl));
            open.addCategory(Intent.CATEGORY_BROWSABLE);
            activity.startActivity(open);
        } catch (ActivityNotFoundException | SecurityException cannotOpen) {
            toast("Kein Browser für den APK-Download verfügbar.");
        }
    }

    private void toast(String message) { Toast.makeText(activity, message, Toast.LENGTH_LONG).show(); }

    void close() {
        closed = true;
        if (dialog != null) dialog.dismiss();
        dialog = null;
        worker.shutdownNow();
    }

    private static final class Result {
        final PanelUpdateRelease release;
        final boolean missing;

        private Result(PanelUpdateRelease release, boolean missing) {
            this.release = release;
            this.missing = missing;
        }

        static Result valid(PanelUpdateRelease release) { return new Result(release, false); }
        static Result missing() { return new Result(null, true); }
        static Result unknown() { return new Result(null, false); }
    }
}
