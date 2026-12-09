package java.lang;

public final class Character {
    public static final int MIN_RADIX = 2;
    public static final int MAX_RADIX = 36;
    public static final char MIN_VALUE = '\u0000';
    public static final char MAX_VALUE = '￿';
    private final char value;
    public Character(char v) { value = v; }
    public static Character valueOf(char c) { return new Character(c); }
    public char charValue() { return value; }
    public String toString() { return String.valueOf(value); }
    public int hashCode() { return value; }
    public boolean equals(Object o) { return o instanceof Character && ((Character) o).value == value; }
    public static native boolean isLowerCase(char c);
    public static native boolean isUpperCase(char c);
    public static native boolean isDigit(char c);
    public static native boolean isLetter(char c);
    public static boolean isLetterOrDigit(char c) { return isLetter(c) || isDigit(c); }
    public static boolean isSpace(char c) { return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f'; }
    public static boolean isWhitespace(char c) { return isSpace(c) || c == '\u000b' || (c >= '\u001c' && c <= '\u001f'); }
    public static native char toLowerCase(char c);
    public static native char toUpperCase(char c);
    public static int digit(char c, int radix) {
        int d = -1;
        if (c >= '0' && c <= '9') d = c - '0';
        else if (c >= 'a' && c <= 'z') d = c - 'a' + 10;
        else if (c >= 'A' && c <= 'Z') d = c - 'A' + 10;
        return d < radix ? d : -1;
    }
    public static char forDigit(int d, int radix) {
        if (d < 0 || d >= radix || radix < MIN_RADIX || radix > MAX_RADIX) return '\0';
        return d < 10 ? (char) ('0' + d) : (char) ('a' + d - 10);
    }
}
