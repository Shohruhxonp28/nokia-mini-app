package javax.microedition.lcdui;

public class Graphics {
    public static final int HCENTER = 1, VCENTER = 2, LEFT = 4, RIGHT = 8, TOP = 16, BOTTOM = 32, BASELINE = 64;
    public static final int SOLID = 0, DOTTED = 1;
    Image target;
    Graphics() {}
    static native Graphics forScreen();
    static native Graphics forImage(Image img);
    native void reset();

    public native void translate(int x, int y);
    public native int getTranslateX();
    public native int getTranslateY();
    public native int getColor();
    public int getRedComponent() { return (getColor() >> 16) & 0xFF; }
    public int getGreenComponent() { return (getColor() >> 8) & 0xFF; }
    public int getBlueComponent() { return getColor() & 0xFF; }
    public int getGrayScale() { return (getRedComponent() + getGreenComponent() + getBlueComponent()) / 3; }
    public void setColor(int r, int g, int b) {
        if (r < 0 || r > 255 || g < 0 || g > 255 || b < 0 || b > 255) throw new IllegalArgumentException();
        setColor((r << 16) | (g << 8) | b);
    }
    public native void setColor(int rgb);
    public void setGrayScale(int v) { setColor(v, v, v); }
    public native Font getFont();
    public native void setFont(Font f);
    public native void setStrokeStyle(int s);
    public native int getStrokeStyle();
    public native int getClipX();
    public native int getClipY();
    public native int getClipWidth();
    public native int getClipHeight();
    public native void clipRect(int x, int y, int w, int h);
    public native void setClip(int x, int y, int w, int h);
    public native void drawLine(int x1, int y1, int x2, int y2);
    public native void fillRect(int x, int y, int w, int h);
    public native void drawRect(int x, int y, int w, int h);
    public native void drawRoundRect(int x, int y, int w, int h, int aw, int ah);
    public native void fillRoundRect(int x, int y, int w, int h, int aw, int ah);
    public native void fillArc(int x, int y, int w, int h, int sa, int aa);
    public native void drawArc(int x, int y, int w, int h, int sa, int aa);
    public native void drawString(String s, int x, int y, int anchor);
    public void drawSubstring(String s, int off, int len, int x, int y, int anchor) { drawString(s.substring(off, off + len), x, y, anchor); }
    public void drawChar(char c, int x, int y, int anchor) { drawString(String.valueOf(c), x, y, anchor); }
    public void drawChars(char[] d, int off, int len, int x, int y, int anchor) { drawString(new String(d, off, len), x, y, anchor); }
    public native void drawImage(Image img, int x, int y, int anchor);
    public native void drawRegion(Image src, int xs, int ys, int w, int h, int transform, int xd, int yd, int anchor);
    public native void copyArea(int xs, int ys, int w, int h, int xd, int yd, int anchor);
    public native void fillTriangle(int x1, int y1, int x2, int y2, int x3, int y3);
    public native void drawRGB(int[] rgb, int offset, int scan, int x, int y, int w, int h, boolean alpha);
    public int getDisplayColor(int c) { return c & 0xFFFFFF; }
}
