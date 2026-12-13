package org.zerwiz.bilskirnir;

public final class HallAddressTest {
    private static int failed;

    private static void is(String want, String got) {
        boolean ok = want == null ? got == null : want.equals(got);
        System.out.println((ok ? "ok   " : "FAIL ") + want + (ok ? "" : " — got " + got));
        if (!ok) {
            failed++;
        }
    }

    public static void main(String[] args) {
        is("https://hall.example.test/", HallAddress.clean("  hall.example.test "));
        is("https://hall.example.test:8443/b/", HallAddress.clean("https://hall.example.test:8443/b/"));
        is(null, HallAddress.clean("http://hall.example.test/"));
        is(null, HallAddress.clean("javascript:alert(1)"));
        is(null, HallAddress.clean("https://someone@hall.example.test/"));
        is(null, HallAddress.clean("two words"));
        is(null, HallAddress.clean(""));
        is("https://sign.example.test/login?rd=https%3A%2F%2Fhall.example.test%2F",
           HallAddress.signInPage("https://sign.example.test/login", "https://hall.example.test/"));
        is("https://sign.example.test/login?rd=kept",
           HallAddress.signInPage("https://sign.example.test/login?rd=kept", "https://hall.example.test/"));
        System.exit(failed == 0 ? 0 : 1);
    }
}
