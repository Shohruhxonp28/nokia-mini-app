package java.lang;

public final class Long {
    public static final long MIN_VALUE = 0x8000000000000000L;
    public static final long MAX_VALUE = 0x7fffffffffffffffL;
    private final long value;
    public Long(long v) { value = v; }
    public static native long parseLong(String s, int radix) throws NumberFormatException;
    public static long parseLong(String s) throws NumberFormatException { return parseLong(s, 10); }
    public static Long valueOf(long l) { return new Long(l); }
    public static native String toString(long l, int radix);
    public static String toString(long l) { return String.valueOf(l); }
    public static String toHexString(long l) { return toString(l, -16); }
    public long longValue() { return value; }
    public int intValue() { return (int) value; }
    public float floatValue() { return value; }
    public double doubleValue() { return value; }
    public String toString() { return String.valueOf(value); }
    public int hashCode() { return (int) (value ^ (value >>> 32)); }
    public boolean equals(Object o) { return o instanceof Long && ((Long) o).value == value; }
}
