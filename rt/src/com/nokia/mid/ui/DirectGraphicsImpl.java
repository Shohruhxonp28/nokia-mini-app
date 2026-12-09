package com.nokia.mid.ui;

import javax.microedition.lcdui.Graphics;
import javax.microedition.lcdui.Image;

class DirectGraphicsImpl implements DirectGraphics {
    Graphics g;
    int alpha = 255;
    DirectGraphicsImpl(Graphics g) { this.g = g; }
    public void setARGBColor(int argb) { alpha = (argb >>> 24); setARGB0(g, argb); }
    public void drawImage(Image img, int x, int y, int anchor, int manip) { drawImage0(g, img, x, y, anchor, manip); }
    public void drawTriangle(int x1, int y1, int x2, int y2, int x3, int y3, int argb) {
        drawPolygon(new int[] { x1, x2, x3 }, 0, new int[] { y1, y2, y3 }, 0, 3, argb);
    }
    public void fillTriangle(int x1, int y1, int x2, int y2, int x3, int y3, int argb) {
        fillPolygon(new int[] { x1, x2, x3 }, 0, new int[] { y1, y2, y3 }, 0, 3, argb);
    }
    public void drawPolygon(int[] xp, int xo, int[] yp, int yo, int n, int argb) { poly0(g, xp, xo, yp, yo, n, argb, false); }
    public void fillPolygon(int[] xp, int xo, int[] yp, int yo, int n, int argb) { poly0(g, xp, xo, yp, yo, n, argb, true); }
    public void drawPixels(int[] pix, boolean trans, int off, int scan, int x, int y, int w, int h, int manip, int format) {
        pixelsI0(g, pix, trans, off, scan, x, y, w, h, manip, format);
    }
    public void drawPixels(byte[] pix, byte[] mask, int off, int scan, int x, int y, int w, int h, int manip, int format) {
        pixelsB0(g, pix, mask, off, scan, x, y, w, h, manip, format);
    }
    public void drawPixels(short[] pix, boolean trans, int off, int scan, int x, int y, int w, int h, int manip, int format) {
        pixelsS0(g, pix, trans, off, scan, x, y, w, h, manip, format);
    }
    public void getPixels(int[] pix, int off, int scan, int x, int y, int w, int h, int format) { getI0(g, pix, off, scan, x, y, w, h, format); }
    public void getPixels(byte[] pix, byte[] mask, int off, int scan, int x, int y, int w, int h, int format) {}
    public void getPixels(short[] pix, int off, int scan, int x, int y, int w, int h, int format) { getS0(g, pix, off, scan, x, y, w, h, format); }
    public int getNativePixelFormat() { return TYPE_INT_8888_ARGB; }
    public int getAlphaComponent() { return alpha; }

    static native void setARGB0(Graphics g, int argb);
    static native void drawImage0(Graphics g, Image img, int x, int y, int anchor, int manip);
    static native void poly0(Graphics g, int[] xp, int xo, int[] yp, int yo, int n, int argb, boolean fill);
    static native void pixelsI0(Graphics g, int[] pix, boolean trans, int off, int scan, int x, int y, int w, int h, int manip, int format);
    static native void pixelsB0(Graphics g, byte[] pix, byte[] mask, int off, int scan, int x, int y, int w, int h, int manip, int format);
    static native void pixelsS0(Graphics g, short[] pix, boolean trans, int off, int scan, int x, int y, int w, int h, int manip, int format);
    static native void getI0(Graphics g, int[] pix, int off, int scan, int x, int y, int w, int h, int format);
    static native void getS0(Graphics g, short[] pix, int off, int scan, int x, int y, int w, int h, int format);
}
