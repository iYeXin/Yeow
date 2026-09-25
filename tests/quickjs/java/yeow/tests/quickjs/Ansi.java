package yeow.tests.quickjs;

/**
 * 终端配色（与 Node 侧 {@code tests/lib/theme.mjs} 的判定口径一致）：
 * {@code NO_COLOR} 关闭；{@code FORCE_COLOR} 开启；否则仅在交互式终端开启。
 */
final class Ansi {

    private static final boolean ON = detect();

    private Ansi() {}

    private static boolean detect() {
        if (System.getenv("NO_COLOR") != null) return false;
        if (System.getenv("FORCE_COLOR") != null) return true;
        if (System.console() == null) return false;
        String term = System.getenv("TERM");
        return term == null || !"dumb".equals(term);
    }

    static boolean enabled() { return ON; }

    private static String wrap(String code, String s) {
        return ON ? "\u001b[" + code + "m" + s + "\u001b[0m" : s;
    }

    static String green(String s) { return wrap("32", s); }
    static String red(String s) { return wrap("31", s); }
    static String yellow(String s) { return wrap("33", s); }
    static String cyan(String s) { return wrap("36", s); }
    static String bold(String s) { return wrap("1", s); }
    static String dim(String s) { return wrap("2", s); }
}
