package org.zerwiz.bilskirnir;

import java.io.UnsupportedEncodingException;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLEncoder;

/** What the person typed on first run, turned into an address the window may load. No Android here: it is tested bare. */
final class HallAddress {

    private HallAddress() {
    }

    /** The https address for what was typed (a bare host is enough), or null when it is not one. */
    static String clean(String typed) {
        String s = typed == null ? "" : typed.trim();
        if (s.isEmpty()) {
            return null;
        }
        if (!s.contains("://")) {
            s = "https://" + s;
        }
        try {
            URI u = new URI(s);
            if (!"https".equalsIgnoreCase(u.getScheme()) || u.getHost() == null || u.getRawUserInfo() != null) {
                return null;
            }
            String path = u.getRawPath() == null || u.getRawPath().isEmpty() ? "/" : u.getRawPath();
            String query = u.getRawQuery() == null ? "" : "?" + u.getRawQuery();
            return "https://" + u.getRawAuthority() + path + query;
        } catch (URISyntaxException e) {
            return null;
        }
    }

    /** The password sign-in page, told to come back to the hall when the typed address names no way back. */
    static String signInPage(String page, String hall) {
        String query = URI.create(page).getRawQuery();
        if (query != null && (query.startsWith("rd=") || query.contains("&rd="))) {
            return page;
        }
        try {
            return page + (query == null ? "?" : "&") + "rd=" + URLEncoder.encode(hall, "UTF-8");
        } catch (UnsupportedEncodingException e) {
            throw new AssertionError(e);   // every Java has UTF-8
        }
    }
}
