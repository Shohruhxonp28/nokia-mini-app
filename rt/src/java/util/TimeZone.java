package java.util;

public abstract class TimeZone {
    private static TimeZone def;
    public TimeZone() {}
    public abstract int getOffset(int era, int year, int month, int day, int dayOfWeek, int millis);
    public abstract int getRawOffset();
    public abstract boolean useDaylightTime();
    public String getID() { return "GMT"; }
    public static synchronized TimeZone getDefault() { if (def == null) def = new SimpleTZ(defaultOffset(), "Local"); return def; }
    public static TimeZone getTimeZone(String id) { return id != null && (id.equals("GMT") || id.equals("UTC")) ? new SimpleTZ(0, id) : getDefault(); }
    public static String[] getAvailableIDs() { return new String[] { "GMT", "UTC" }; }
    static native int defaultOffset();
    static class SimpleTZ extends TimeZone {
        int off; String id;
        SimpleTZ(int off, String id) { this.off = off; this.id = id; }
        public int getOffset(int era, int year, int month, int day, int dow, int ms) { return off; }
        public int getRawOffset() { return off; }
        public boolean useDaylightTime() { return false; }
        public String getID() { return id; }
    }
}
