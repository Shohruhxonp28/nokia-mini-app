package java.lang;

public final class StringBuffer {
    public StringBuffer() {}
    public StringBuffer(int capacity) { this(); }
    public StringBuffer(String s) {}
    public native int length();
    public int capacity() { return length() + 16; }
    public void ensureCapacity(int c) {}
    public native void setLength(int n);
    public native char charAt(int i);
    public native void setCharAt(int i, char c);
    public native void getChars(int sb, int se, char[] dst, int db);
    public native StringBuffer append(String s);
    public StringBuffer append(Object o) { return append(String.valueOf(o)); }
    public StringBuffer append(StringBuffer o) { return append(String.valueOf(o)); }
    public StringBuffer append(char[] s) { return append(new String(s)); }
    public StringBuffer append(char[] s, int off, int len) { return append(new String(s, off, len)); }
    public StringBuffer append(boolean b) { return append(b ? "true" : "false"); }
    public native StringBuffer append(char c);
    public native StringBuffer append(int i);
    public StringBuffer append(long l) { return append(String.valueOf(l)); }
    public StringBuffer append(float f) { return append(String.valueOf(f)); }
    public StringBuffer append(double d) { return append(String.valueOf(d)); }
    public native StringBuffer insert(int off, String s);
    public StringBuffer insert(int off, Object o) { return insert(off, String.valueOf(o)); }
    public StringBuffer insert(int off, char[] s) { return insert(off, new String(s)); }
    public StringBuffer insert(int off, boolean b) { return insert(off, b ? "true" : "false"); }
    public StringBuffer insert(int off, char c) { return insert(off, String.valueOf(c)); }
    public StringBuffer insert(int off, int i) { return insert(off, String.valueOf(i)); }
    public StringBuffer insert(int off, long l) { return insert(off, String.valueOf(l)); }
    public StringBuffer insert(int off, float f) { return insert(off, String.valueOf(f)); }
    public StringBuffer insert(int off, double d) { return insert(off, String.valueOf(d)); }
    public native StringBuffer delete(int start, int end);
    public StringBuffer deleteCharAt(int i) { if (i < 0 || i >= length()) throw new StringIndexOutOfBoundsException(i); return delete(i, i + 1); }
    public native StringBuffer replace(int start, int end, String s);
    public native StringBuffer reverse();
    public native int indexOf(String s);
    public native String toString();
    public String substring(int b) { return toString().substring(b); }
    public String substring(int b, int e) { return toString().substring(b, e); }
}
