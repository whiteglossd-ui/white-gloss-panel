package de.whitegloss.werkstatt.panelnext;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

public final class PanelUpdateReleaseTest {
    private static final String APK = "https://panel.white-gloss.de/android/releases/White-Gloss-Panel-Android-Test-0.5.0.apk";
    private static int cases;

    private static void check(boolean value, String name) {
        cases++;
        if (!value) throw new AssertionError(name);
    }

    public static void main(String[] args) throws IOException {
        PanelUpdateRelease next = PanelUpdateRelease.fromValues(2, APK);
        check(next != null, "valid update");
        check(next.versionCode == 2, "integer version");
        check("0.5.0".equals(next.versionLabel), "numeric display label");
        check(APK.equals(next.apkUrl), "exact release URL");
        check(next.newerThan(1), "available above installed version");
        check(!next.newerThan(2), "no same-version prompt");
        check(!next.newerThan(3), "no downgrade prompt");
        check(!next.newerThan(-1), "unknown local version is not an update");
        check(PanelUpdateRelease.fromValues(2L, APK) != null, "long integer allowed");
        check(PanelUpdateRelease.fromValues("2", APK) == null, "no string coercion");
        check(PanelUpdateRelease.fromValues(2.0, APK) == null, "no float coercion");
        check(PanelUpdateRelease.fromValues(true, APK) == null, "no bool coercion");
        check(PanelUpdateRelease.fromValues(0, APK) == null, "zero invalid");
        check(PanelUpdateRelease.fromValues(-3, APK) == null, "negative invalid");
        check(PanelUpdateRelease.fromValues(Long.MAX_VALUE, APK) == null, "unbounded code invalid");
        check(PanelUpdateRelease.fromValues(2, false) == null, "URL must be string");
        String path = APK.substring("https://panel.white-gloss.de".length());
        check(PanelUpdateRelease.fromValues(2, "https://PANEL.WHITE-GLOSS.DE" + path).apkUrl.equals(APK), "canonical origin");
        String[] unsafe = {
            "http://panel.white-gloss.de" + path,
            "https://other.invalid" + path,
            "https://panel.white-gloss.de.other.invalid" + path,
            "https://other.invalid@panel.white-gloss.de" + path,
            "https://panel.white-gloss.de@other.invalid" + path,
            "https://panel.white-gloss.de:444" + path,
            "https://panel.white-gloss.de:443" + path,
            "https://panel.white-gloss.de" + path + "?from=elsewhere",
            APK + "#suffix",
            APK + ".zip",
            APK.replace("/releases/", "/releases/../other/"),
            APK.replace("/releases/", "/releases/%2e%2e/other/"),
            APK.replace("/releases/", "/releases%2F"),
            APK.replace("0.5.0", ".."),
            APK.replace("0.5.0", "latest"),
            APK.replace("0.5.0", "0..1"),
            "file:///storage/0/Download/app.apk",
            "https://panel.white-gloss.de/android/version.json"
        };
        for (String invalid : unsafe) check(PanelUpdateRelease.fromValues(2, invalid) == null, "reject " + invalid);
        String json = "{\"versionCode\":2}";
        check(json.equals(PanelUpdateRelease.readFeed(new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8)))), "read body losslessly");
        check(PanelUpdateRelease.readFeed(new ByteArrayInputStream(new byte[PanelUpdateRelease.MAX_FEED_BYTES])).length()
            == PanelUpdateRelease.MAX_FEED_BYTES, "bound is inclusive");
        boolean tooBig = false;
        try { PanelUpdateRelease.readFeed(new ByteArrayInputStream(new byte[PanelUpdateRelease.MAX_FEED_BYTES + 1])); }
        catch (IOException expected) { tooBig = true; }
        check(tooBig, "reject body one byte over limit");
        System.out.println(cases + " update checks passed");
    }
}
