package de.whitegloss.werkstatt.panelnext;

import java.util.ArrayList;
import java.util.List;

/** A server revision is not a new-booking/message counter. */
final class PanelChanges {
    static final String[] KEYS = {"state", "portal", "calendar", "chat", "whatsapp", "mail"};
    static final long MAX_JS_INTEGER = 9_007_199_254_740_991L;
    final String epoch;
    private final long[] values;

    enum Area {
        ORDERS("Aufträge und Anfragen", PanelRoute.Destination.ORDERS),
        CALENDAR("Kalender", PanelRoute.Destination.CALENDAR),
        CHAT("Nachrichten", PanelRoute.Destination.CHAT),
        MAIL("E-Mail", PanelRoute.Destination.MAIL);

        final String label;
        final PanelRoute.Destination destination;
        Area(String label, PanelRoute.Destination destination) {
            this.label = label;
            this.destination = destination;
        }
    }

    PanelChanges(String epoch, long[] values) {
        if (epoch == null || !epoch.matches("[a-zA-Z0-9._-]{1,128}") || values == null || values.length != KEYS.length) {
            throw new IllegalArgumentException("Invalid revision");
        }
        for (long value : values) {
            if (value < 0 || value > MAX_JS_INTEGER) throw new IllegalArgumentException("Invalid counter");
        }
        this.epoch = epoch;
        this.values = values.clone();
    }

    long at(int i) { return values[i]; }

    static List<Area> compare(PanelChanges before, PanelChanges after) {
        List<Area> result = new ArrayList<>();
        if (before == null || after == null || !before.epoch.equals(after.epoch)) return result;
        for (int i = 0; i < KEYS.length; i++) if (after.at(i) < before.at(i)) return result;
        if (increased(before, after, 0) || increased(before, after, 1)) result.add(Area.ORDERS);
        if (increased(before, after, 2)) result.add(Area.CALENDAR);
        if (increased(before, after, 3) || increased(before, after, 4)) result.add(Area.CHAT);
        if (increased(before, after, 5)) result.add(Area.MAIL);
        return result;
    }

    private static boolean increased(PanelChanges a, PanelChanges b, int i) { return b.at(i) > a.at(i); }

    static String ownerCookie(String header) {
        if (header == null || header.length() > 8192) return null;
        String found = null;
        for (String part : header.split(";")) {
            String possible = part.trim();
            if (!possible.startsWith("__Host-wg-session=")) continue;
            if (found != null || !possible.matches("__Host-wg-session=[a-f0-9]{64}")) return null;
            found = possible;
        }
        return found;
    }
}
