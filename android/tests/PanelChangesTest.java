package de.whitegloss.werkstatt.panelnext;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import static de.whitegloss.werkstatt.panelnext.PanelChanges.Area.*;

public final class PanelChangesTest {
    private static int cases;
    private static final String COOKIE = "__Host-wg-session=" + repeat('a', 64);

    public static void main(String[] args) {
        PanelChanges initial = revision("first-2", 3, 7, 4, 10, 4, 21);
        check(compare(null, initial).isEmpty(), "first run is silent");
        check(compare(initial, null).isEmpty(), "failed fetch is silent");
        check(compare(initial, revision("second-2", 3, 7, 4, 10, 4, 21)).isEmpty(), "server restart is silent");
        check(compare(initial, revision("first-3", 4, 7, 4, 10, 4, 21)).isEmpty(), "external database commit establishes baseline");
        check(compare(initial, revision("first-2", 3, 7, 4, 10, 4, 21)).isEmpty(), "identical revisions do not repeat notices");
        check(compare(initial, revision("first-2", 5, 9, 4, 10, 4, 21)).equals(Collections.singletonList(ORDERS)), "order and portal group dedupe");
        check(compare(initial, revision("first-2", 3, 7, 5, 10, 4, 21)).equals(Collections.singletonList(CALENDAR)), "calendar routes to calendar");
        check(compare(initial, revision("first-2", 3, 7, 4, 11, 5, 21)).equals(Collections.singletonList(CHAT)), "chat/WhatsApp group dedupe");
        check(compare(initial, revision("first-2", 3, 7, 4, 10, 4, 22)).equals(Collections.singletonList(MAIL)), "mail routes to mailbox");
        check(compare(initial, revision("first-2", 5, 7, 5, 11, 4, 24)).equals(Arrays.asList(ORDERS, CALENDAR, CHAT, MAIL)), "combine changed areas");
        check(compare(initial, revision("first-2", 2, 7, 4, 10, 4, 22)).isEmpty(), "out-of-order sample is silent");
        invalid(() -> revision("first-2", -1, 0, 0, 0, 0, 0), "negative revision counter");
        invalid(() -> revision("first-2", Long.MAX_VALUE, 0, 0, 0, 0, 0), "unsafe JavaScript counter");
        invalid(() -> revision("first-2", 0, 0), "missing group counters");
        invalid(() -> revision("first\n2", 0, 0, 0, 0, 0, 0), "malformed epoch");
        long[] input = {3, 7, 4, 10, 4, 21};
        PanelChanges immutable = revision("first-2", input);
        input[0]++;
        check(compare(initial, immutable).isEmpty(), "source counters cannot mutate baseline");
        check(COOKIE.equals(PanelChanges.ownerCookie(COOKIE)), "owner cookie accepted");
        check(COOKIE.equals(PanelChanges.ownerCookie("theme=dark; " + COOKIE + "; other=data")), "forwards only owner cookie");
        check(PanelChanges.ownerCookie(null) == null, "logout/no cookie");
        check(PanelChanges.ownerCookie(COOKIE + "; " + COOKIE) == null, "duplicate session is ambiguous");
        check(PanelChanges.ownerCookie("customer=" + repeat('a', 64)) == null, "no customer sessions");
        check(PanelChanges.ownerCookie(COOKIE + "0") == null, "invalid token length");
        check(PanelChanges.ownerCookie(COOKIE + "\r\nX-Test: forged") == null, "invalid cookie contents");
        check(ORDERS.destination == PanelRoute.Destination.ORDERS, "orders destination");
        check(CALENDAR.destination == PanelRoute.Destination.CALENDAR, "calendar destination");
        check(CHAT.destination == PanelRoute.Destination.CHAT, "chat destination");
        check(MAIL.destination == PanelRoute.Destination.MAIL, "mail destination");
        System.out.println(cases + " notification checks passed");
    }

    private static PanelChanges revision(String epoch, long... values) { return new PanelChanges(epoch, values); }
    private static List<PanelChanges.Area> compare(PanelChanges a, PanelChanges b) { return PanelChanges.compare(a, b); }
    private static String repeat(char ch, int count) { char[] result = new char[count]; Arrays.fill(result, ch); return new String(result); }
    private static void invalid(Runnable operation, String name) {
        try { operation.run(); }
        catch (IllegalArgumentException expected) { check(true, name); return; }
        check(false, name);
    }
    private static void check(boolean outcome, String name) { cases++; if (!outcome) throw new AssertionError(name); }
}
