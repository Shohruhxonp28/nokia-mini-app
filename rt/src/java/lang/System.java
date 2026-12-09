package java.lang;

import java.io.PrintStream;

public final class System {
    public static final PrintStream out = new PrintStream(false);
    public static final PrintStream err = new PrintStream(true);
    private System() {}
    public static native long currentTimeMillis();
    public static native long nanoTime();
    public static native void arraycopy(Object src, int srcPos, Object dst, int dstPos, int len);
    public static native int identityHashCode(Object o);
    public static native String getProperty(String key);
    public static String getProperty(String key, String def) { String v = getProperty(key); return v == null ? def : v; }
    public static void exit(int code) { Runtime.getRuntime().exit(code); }
    public static void gc() {}
}
