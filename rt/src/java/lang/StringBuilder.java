package java.lang;

public final class StringBuilder {
    public StringBuilder() {}
    public StringBuilder(int capacity) { this(); }
    public StringBuilder(String s) {}
    public native int length();
    public int capacity() { return length() + 16; }
    public void ensureCapacity(int c) {}
    public native void setLength(int n);
    public native char charAt(int i);
    public native void setCharAt(int i, char c);
    public native void getChars(int sb, int se, char[] dst, int db);
    public native StringBuilder append(String s);
    public StringBuilder append(Object o) { return append(String.valueOf(o)); }
    public StringBuilder append(StringBuffer o) { return append(String.valueOf(o)); }
    public StringBuilder append(char[] s) { return append(new String(s)); }
    public StringBuilder append(char[] s, int off, int len) { return append(new String(s, off, len)); }
    public StringBuilder append(boolean b) { return append(b ? "true" : "false"); }
    public native StringBuilder append(char c);
    public native StringBuilder append(int i);
    public StringBuilder append(long l) { return append(String.valueOf(l)); }
    public StringBuilder append(float f) { return append(String.valueOf(f)); }
    public StringBuilder append(double d) { return append(String.valueOf(d)); }
    public native StringBuilder insert(int off, String s);
    public StringBuilder insert(int off, Object o) { return insert(off, String.valueOf(o)); }
    public StringBuilder insert(int off, char[] s) { return insert(off, new String(s)); }
    public StringBuilder insert(int off, boolean b) { return insert(off, b ? "true" : "false"); }
    public StringBuilder insert(int off, char c) { return insert(off, String.valueOf(c)); }
    public StringBuilder insert(int off, int i) { return insert(off, String.valueOf(i)); }
    public StringBuilder insert(int off, long l) { return insert(off, String.valueOf(l)); }
    public StringBuilder insert(int off, float f) { return insert(off, String.valueOf(f)); }
    public StringBuilder insert(int off, double d) { return insert(off, String.valueOf(d)); }
    public native StringBuilder delete(int start, int end);
    public StringBuilder deleteCharAt(int i) { if (i < 0 || i >= length()) throw new StringIndexOutOfBoundsException(i); return delete(i, i + 1); }
    public native StringBuilder replace(int start, int end, String s);
    public native StringBuilder reverse();
    public native int indexOf(String s);
    public native String toString();
    public String substring(int b) { return toString().substring(b); }
    public String substring(int b, int e) { return toString().substring(b, e); }
}
