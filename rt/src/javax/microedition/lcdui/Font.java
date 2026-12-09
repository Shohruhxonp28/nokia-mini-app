package javax.microedition.lcdui;

public final class Font {
    public static final int STYLE_PLAIN = 0, STYLE_BOLD = 1, STYLE_ITALIC = 2, STYLE_UNDERLINED = 4;
    public static final int SIZE_SMALL = 8, SIZE_MEDIUM = 0, SIZE_LARGE = 16;
    public static final int FACE_SYSTEM = 0, FACE_MONOSPACE = 32, FACE_PROPORTIONAL = 64;
    public static final int FONT_STATIC_TEXT = 0, FONT_INPUT_TEXT = 1;
    private static Font def;
    int face, style, size, height, baseline;
    private Font() {}
    public static Font getDefaultFont() { if (def == null) def = getFont(FACE_SYSTEM, STYLE_PLAIN, SIZE_MEDIUM); return def; }
    public static Font getFont(int spec) { return getDefaultFont(); }
    public static Font getFont(int face, int style, int size) {
        Font f = new Font();
        f.face = face; f.style = style; f.size = size;
        init0(f);
        return f;
    }
    private static native void init0(Font f);
    public int getStyle() { return style; }
    public int getSize() { return size; }
    public int getFace() { return face; }
    public boolean isPlain() { return style == 0; }
    public boolean isBold() { return (style & STYLE_BOLD) != 0; }
    public boolean isItalic() { return (style & STYLE_ITALIC) != 0; }
    public boolean isUnderlined() { return (style & STYLE_UNDERLINED) != 0; }
    public int getHeight() { return height; }
    public int getBaselinePosition() { return baseline; }
    public native int charWidth(char c);
    public int charsWidth(char[] ch, int off, int len) { return stringWidth(new String(ch, off, len)); }
    public native int stringWidth(String s);
    public int substringWidth(String s, int off, int len) { return stringWidth(s.substring(off, off + len)); }
    public boolean equals(Object o) { return o instanceof Font && ((Font) o).face == face && ((Font) o).style == style && ((Font) o).size == size; }
    public int hashCode() { return face | (style << 8) | (size << 16); }
}
