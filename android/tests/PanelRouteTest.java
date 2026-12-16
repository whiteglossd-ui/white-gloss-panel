package de.whitegloss.werkstatt.panelnext;

import java.util.HashSet;
import java.util.Set;

public final class PanelRouteTest {
    private static int cases;
    private static void check(boolean value, String name) {
        cases++;
        if (!value) throw new AssertionError(name);
    }

    public static void main(String[] args) {
        check(PanelRoute.trusted(PanelRoute.HOME), "home HTTPS");
        check(PanelRoute.trusted("https://PANEL.WHITE-GLOSS.DE:443/api/document"), "canonical port and case");
        check(!PanelRoute.trusted(null), "null URL");
        check(!PanelRoute.trusted("https://panel.white-gloss.de:444/"), "unexpected port");
        check(!PanelRoute.trusted("http://panel.white-gloss.de/"), "HTTP");
        check(!PanelRoute.trusted("https://white-gloss.de/"), "website is not panel origin");
        check(!PanelRoute.trusted("https://panel.white-gloss.de.example.com/"), "host suffix");
        check(!PanelRoute.trusted("https://example.com@panel.white-gloss.de/"), "userinfo forbidden");
        check(!PanelRoute.trusted("https://panel.white-gloss.de@example.com/"), "misleading authority");
        check(!PanelRoute.trusted("https://panel.white-gloss.de\\@example.com/"), "malformed URL");
        check(!PanelRoute.trusted("file:///sdcard/test.pdf"), "file is not an app page");
        check(!PanelRoute.trusted("//panel.white-gloss.de"), "scheme-relative URL");
        check(PanelRoute.operatorPage("https://panel.white-gloss.de/#orders"), "operator fragment");
        check(!PanelRoute.operatorPage("https://panel.white-gloss.de/auth/login"), "login not operator workspace");
        check(!PanelRoute.operatorPage("https://panel.white-gloss.de/kunde"), "customer portal not operator workspace");
        check(!PanelRoute.operatorPage("https://panel.white-gloss.de/vor-ort"), "field app not operator workspace");
        check(PanelRoute.external("https://white-gloss.de/"), "website in external browser");
        check(PanelRoute.external("mailto:test@example.invalid"), "explicit email handoff");
        check(PanelRoute.external("geo:0,0?q=Test"), "explicit map handoff");
        check(!PanelRoute.external("https://panel.white-gloss.de:444/"), "reject nonstandard port even externally");
        check(!PanelRoute.external("https://name:secret@example.invalid/"), "external URL with credentials");
        check(!PanelRoute.external("intent://host/#Intent;end"), "intent URI prohibited");
        check(!PanelRoute.external("javascript:alert(1)"), "script scheme prohibited");
        check(!PanelRoute.external("content://files/abc"), "external content scheme prohibited");
        check(PanelRoute.Destination.fromId("https://example.invalid") == null, "shortcut cannot carry a URL");
        Set<String> seen = new HashSet<>();
        for (PanelRoute.Destination d : PanelRoute.Destination.values()) {
            check(PanelRoute.Destination.fromId(d.id) == d, "stable shortcut ID " + d.id);
            check(PanelRoute.Destination.fromFragment(d.route) == d, "stable route " + d.route);
            check(seen.add(d.route), "unique route " + d.route);
            check(PanelRoute.operatorPage(d.url()), "allowlisted shortcut " + d.id);
            check(d.route.matches("[a-z-]+"), "route safe in fixed JavaScript literal " + d.id);
        }
        System.out.println(cases + " route checks passed");
    }
}
