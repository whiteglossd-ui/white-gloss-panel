package de.whitegloss.werkstatt.panelnext;

import java.net.URI;
import java.net.URISyntaxException;

final class PanelRoute {
    static final String HOME = "https://panel.white-gloss.de/";
    static final String HOST = "panel.white-gloss.de";
    static final String EXTRA_DESTINATION = "de.whitegloss.werkstatt.panelnext.destination";

    enum Destination {
        START("start", "Übersicht", "overview"),
        CALENDAR("calendar", "Kalender", "calendar"),
        TASKS("tasks", "Aufgaben", "tasks"),
        ORDERS("orders", "Aufträge", "orders"),
        MAIL("mail", "E-Mail", "mailbox"),
        CHAT("chat", "Nachrichten", "inbox"),
        CUSTOMERS("customers", "Kunden", "customers"),
        INVOICES("invoices", "Rechnungen", "finance-invoices");

        final String id, label, route;
        Destination(String id, String label, String route) {
            this.id = id;
            this.label = label;
            this.route = route;
        }
        String url() { return HOME + "#" + route; }
        static Destination fromId(String id) {
            for (Destination value : values()) if (value.id.equals(id)) return value;
            return null;
        }
        static Destination fromFragment(String fragment) {
            for (Destination value : values()) if (value.route.equals(fragment)) return value;
            return null;
        }
    }

    static URI parse(String value) {
        if (value == null || value.length() > 4096) return null;
        try { return new URI(value); }
        catch (URISyntaxException ignored) { return null; }
    }

    static boolean trusted(String value) {
        URI uri = parse(value);
        return uri != null && "https".equalsIgnoreCase(uri.getScheme())
            && HOST.equalsIgnoreCase(uri.getHost()) && uri.getRawUserInfo() == null
            && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    static boolean operatorPage(String value) {
        if (!trusted(value)) return false;
        URI uri = parse(value);
        return "/".equals(uri.getPath()) || "".equals(uri.getPath());
    }

    static boolean external(String value) {
        URI uri = parse(value);
        if (uri == null) return false;
        if ("https".equalsIgnoreCase(uri.getScheme())) {
            return uri.getHost() != null && !HOST.equalsIgnoreCase(uri.getHost()) && uri.getRawUserInfo() == null;
        }
        return "tel".equalsIgnoreCase(uri.getScheme()) || "mailto".equalsIgnoreCase(uri.getScheme())
            || "geo".equalsIgnoreCase(uri.getScheme());
    }
}
