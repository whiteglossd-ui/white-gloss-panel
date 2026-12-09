package de.whitegloss.werkstatt.panelnext;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.net.Network;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import javax.net.ssl.HttpsURLConnection;

/** Reads only the revision probe, never order, contact or message contents. */
public final class PanelNotificationJob extends JobService {
    private static final String ENDPOINT = PanelRoute.HOME + "api/panel/changes";
    private static final int MAX_BYTES = 4096;
    private static final int TIMEOUT_MS = 6000;
    private static final char[] HEX = "0123456789abcdef".toCharArray();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Map<Integer, Run> running = new HashMap<>();

    @Override public boolean onStartJob(JobParameters parameters) {
        if (!PanelNotifications.enabled(this) || !PanelNotifications.allowed(this)) return false;
        String cookie = PanelNotifications.currentOwnerCookie();
        if (cookie == null) {
            PanelNotifications.resetBaseline(this);
            return false;
        }
        Run run = new Run(parameters);
        Run previous = running.put(parameters.getJobId(), run);
        if (previous != null) previous.cancel();
        run.task = worker.submit(() -> {
            Result result;
            try { result = fetch(cookie, run); }
            catch (IOException | JSONException | RuntimeException unavailable) { result = null; }
            Result completed = result;
            main.post(() -> finish(run, cookie, completed));
        });
        return true;
    }

    @Override public boolean onStopJob(JobParameters parameters) {
        Run run = running.remove(parameters.getJobId());
        if (run != null) run.cancel();
        return false;
    }

    @Override public void onDestroy() {
        for (Run run : running.values()) run.cancel();
        running.clear();
        worker.shutdownNow();
        super.onDestroy();
    }

    private void finish(Run run, String cookie, Result result) {
        int key = run.parameters.getJobId();
        if (running.get(key) != run) return;
        running.remove(key);
        if (result != null && cookie.equals(PanelNotifications.currentOwnerCookie())) {
            if (result.expired) PanelNotifications.resetBaseline(this);
            else PanelNotifications.accept(this, fingerprint(cookie), result.revision);
        }
        jobFinished(run.parameters, false);
    }

    private static Result fetch(String cookie, Run run) throws IOException, JSONException {
        if (Thread.currentThread().isInterrupted()) throw new IOException("Cancelled");
        URL url = new URL(ENDPOINT);
        Network network = Build.VERSION.SDK_INT >= 28 ? run.parameters.getNetwork() : null;
        HttpsURLConnection request = (HttpsURLConnection) (network == null ? url.openConnection() : network.openConnection(url));
        request.setInstanceFollowRedirects(false);
        request.setUseCaches(false);
        request.setConnectTimeout(TIMEOUT_MS);
        request.setReadTimeout(TIMEOUT_MS);
        request.setRequestMethod("GET");
        request.setRequestProperty("Accept", "application/json");
        request.setRequestProperty("Cookie", cookie);
        try {
            int status = request.getResponseCode();
            if (status == 401 || status == 403) return new Result(true, null);
            String mime = request.getContentType();
            if (status != 200 || mime == null || !"application/json".equals(mime.split(";", 2)[0].trim().toLowerCase(Locale.ROOT))
                || request.getContentLengthLong() > MAX_BYTES) return null;
            try (InputStream input = request.getInputStream()) {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] buffer = new byte[512];
                long started = System.nanoTime();
                for (int n; (n = input.read(buffer)) != -1; ) {
                    if (Thread.currentThread().isInterrupted() || n == 0 || bytes.size() + n > MAX_BYTES
                        || System.nanoTime() - started > 12_000_000_000L) throw new IOException("Probe limit");
                    bytes.write(buffer, 0, n);
                }
                return new Result(false, parse(new String(bytes.toByteArray(), StandardCharsets.UTF_8)));
            }
        } finally { request.disconnect(); }
    }

    static PanelChanges parse(String json) throws JSONException {
        JSONObject root = new JSONObject(json);
        Object epoch = root.get("epoch");
        if (!(epoch instanceof String)) throw new JSONException("Not an epoch");
        JSONObject groups = root.getJSONObject("groups");
        long[] counters = new long[PanelChanges.KEYS.length];
        for (int i = 0; i < counters.length; i++) {
            Object value = groups.get(PanelChanges.KEYS[i]);
            if (!(value instanceof Integer) && !(value instanceof Long)) throw new JSONException("Not a counter");
            counters[i] = ((Number) value).longValue();
        }
        return new PanelChanges((String) epoch, counters);
    }

    static String fingerprint(String cookie) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(cookie.getBytes(StandardCharsets.US_ASCII));
            char[] hex = new char[digest.length * 2];
            for (int i = 0; i < digest.length; i++) {
                int n = digest[i] & 255;
                hex[i * 2] = HEX[n >>> 4];
                hex[i * 2 + 1] = HEX[n & 15];
            }
            return new String(hex);
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 unavailable", impossible);
        }
    }

    private static final class Result {
        final boolean expired;
        final PanelChanges revision;
        Result(boolean expired, PanelChanges revision) { this.expired = expired; this.revision = revision; }
    }

    private static final class Run {
        final JobParameters parameters;
        Future<?> task;
        Run(JobParameters parameters) { this.parameters = parameters; }
        void cancel() { if (task != null) task.cancel(true); }
    }
}
