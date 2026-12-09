package java.lang;

public final class String {
    public String() {}
    public String(String s) {}
    public String(char[] v) {}
    public String(char[] v, int off, int len) {}
    public String(byte[] b) {}
    public String(byte[] b, int off, int len) {}
    public String(byte[] b, String enc) throws java.io.UnsupportedEncodingException {}
    public String(byte[] b, int off, int len, String enc) throws java.io.UnsupportedEncodingException {}
    public String(StringBuffer sb) {}
    public String(StringBuilder sb) {}

    public native int length();
    public native char charAt(int i);
    public native void getChars(int srcBegin, int srcEnd, char[] dst, int dstBegin);
    public native byte[] getBytes();
    public native byte[] getBytes(String enc) throws java.io.UnsupportedEncodingException;
    public native boolean equals(Object o);
    public native boolean equalsIgnoreCase(String s);
    public native int compareTo(String s);
    public native boolean regionMatches(boolean ignoreCase, int toffset, String other, int ooffset, int len);
    public boolean regionMatches(int toffset, String other, int ooffset, int len) { return regionMatches(false, toffset, other, ooffset, len); }
    public native boolean startsWith(String p, int off);
    public boolean startsWith(String p) { return startsWith(p, 0); }
    public native boolean endsWith(String s);
    public native int hashCode();
    public native int indexOf(int ch);
    public native int indexOf(int ch, int from);
    public native int lastIndexOf(int ch);
    public native int lastIndexOf(int ch, int from);
    public native int indexOf(String s);
    public native int indexOf(String s, int from);
    public native int lastIndexOf(String s);
    public native int lastIndexOf(String s, int from);
    public native String substring(int b);
    public native String substring(int b, int e);
    public native String concat(String s);
    public native String replace(char a, char b);
    public native String toLowerCase();
    public native String toUpperCase();
    public native String trim();
    public native char[] toCharArray();
    public native String intern();
    public native boolean isEmpty();
    public boolean contains(String s) { return indexOf(s) >= 0; }
    public String toString() { return this; }

    public static String valueOf(Object o) { return o == null ? "null" : o.toString(); }
    public static String valueOf(char[] v) { return new String(v); }
    public static String valueOf(char[] v, int off, int n) { return new String(v, off, n); }
    public static String copyValueOf(char[] v) { return new String(v); }
    public static String copyValueOf(char[] v, int off, int n) { return new String(v, off, n); }
    public static String valueOf(boolean b) { return b ? "true" : "false"; }
    public static native String valueOf(char c);
    public static native String valueOf(int i);
    public static native String valueOf(long l);
    public static native String valueOf(float f);
    public static native String valueOf(double d);
}
