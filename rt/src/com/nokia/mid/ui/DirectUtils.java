package com.nokia.mid.ui;

import javax.microedition.lcdui.Graphics;
import javax.microedition.lcdui.Image;

public class DirectUtils {
    private DirectUtils() {}
    public static DirectGraphics getDirectGraphics(Graphics g) { return new DirectGraphicsImpl(g); }
    public static Image createImage(byte[] data, int off, int len) { return Image.createImage(data, off, len); }
    public static Image createImage(int w, int h, int argb) { return create0(w, h, argb); }
    private static native Image create0(int w, int h, int argb);
}
