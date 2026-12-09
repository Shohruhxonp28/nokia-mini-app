package java.lang;

public class Runtime {
    private static Runtime instance = new Runtime();
    private Runtime() {}
    public static Runtime getRuntime() { return instance; }
    public native void exit(int code);
    public long freeMemory() { return 2L * 1024 * 1024; }
    public long totalMemory() { return 4L * 1024 * 1024; }
    public long maxMemory() { return 4L * 1024 * 1024; }
    public void gc() {}
}
