package de.whitegloss.werkstatt.panelnext;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class PanelUpdateRelease {
    static final String VERSION_FEED = "https://panel.white-gloss.de/android/version.json";
    static final int MAX_FEED_BYTES = 8 * 1024;
    private static final long VERSION_CODE_LIMIT = 2_100_000_000L;
    private static final Pattern APK_PATH = Pattern.compile(
        "/android/releases/White-Gloss-Panel-Android-Test-([0-9]+(?:\\.[0-9]+)*)\\.apk");

    final long versionCode;
    final String apkUrl, versionLabel;

    private PanelUpdateRelease(long versionCode, String apkUrl, String versionLabel) {
        this.versionCode = versionCode;
        this.apkUrl = apkUrl;
        this.versionLabel = versionLabel;
    }

    static PanelUpdateRelease fromValues(Object version, Object downloadUrl) {
        if (!(version instanceof Integer) && !(version instanceof Long)) return null;
        long code = ((Number) version).longValue();
        if (code < 1L || code > VERSION_CODE_LIMIT || !(downloadUrl instanceof String)) return null;
        String text = (String) downloadUrl;
        if (text.length() > 200) return null;
        URI uri;
        try { uri = new URI(text); }
        catch (URISyntaxException badUrl) { return null; }
        if (!"https".equalsIgnoreCase(uri.getScheme())
            || !"panel.white-gloss.de".equalsIgnoreCase(uri.getRawAuthority())
            || uri.getRawQuery() != null || uri.getRawFragment() != null || uri.getRawPath() == null) return null;
        Matcher path = APK_PATH.matcher(uri.getRawPath());
        if (!path.matches() || path.group(1).length() > 32) return null;
        // A canonical, fixed origin is passed to the browser. Version text comes from the matched filename only.
        return new PanelUpdateRelease(code, "https://panel.white-gloss.de" + uri.getRawPath(), path.group(1));
    }

    boolean newerThan(long installedVersionCode) {
        return installedVersionCode > 0L && versionCode > installedVersionCode;
    }

    static String readFeed(InputStream source) throws IOException {
        long start = System.nanoTime();
        long bodyBudgetNs = 12_000_000_000L;
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] chunk = new byte[1024];
        int read;
        while ((read = source.read(chunk, 0, Math.min(chunk.length, MAX_FEED_BYTES + 1 - output.size()))) != -1) {
            if (read == 0 || System.nanoTime() - start > bodyBudgetNs) throw new IOException("Incomplete feed read");
            output.write(chunk, 0, read);
            if (output.size() > MAX_FEED_BYTES) throw new IOException("Feed size exceeds limit");
        }
        return new String(output.toByteArray(), StandardCharsets.UTF_8);
    }
}
