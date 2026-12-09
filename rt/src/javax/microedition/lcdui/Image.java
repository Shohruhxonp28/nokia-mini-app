package javax.microedition.lcdui;

import java.io.IOException;
import java.io.InputStream;

public class Image {
    int width, height;
    boolean mutable;
    Image() {}
    public static native Image createImage(int w, int h);
    public static Image createImage(Image src) {
        if (!src.mutable) return src;
        return createImage(src, 0, 0, src.width, src.height, 0);
    }
    public static Image createImage(String name) throws IOException {
        if (name == null) throw new NullPointerException();
        String n = name.startsWith("/") ? name.substring(1) : name;
        Image img = createImage0(n);
        if (img == null) throw new IOException(name);
        return img;
    }
    public static Image createImage(byte[] data, int off, int len) {
        if (off < 0 || len < 0 || off + len > data.length) throw new ArrayIndexOutOfBoundsException();
        Image img = decode0(data, off, len);
        if (img == null) throw new IllegalArgumentException("Image decode failed");
        return img;
    }
    public static native Image createImage(Image src, int x, int y, int w, int h, int transform);
    public static Image createImage(InputStream in) throws IOException {
        if (in == null) throw new NullPointerException();
        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(4096);
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf, 0, buf.length)) > 0) bo.write(buf, 0, n);
        byte[] b = bo.toByteArray();
        Image img = decode0(b, 0, b.length);
        if (img == null) throw new IOException("Image decode failed");
        return img;
    }
    public static native Image createRGBImage(int[] rgb, int w, int h, boolean alpha);
    static native Image createImage0(String name);
    static native Image decode0(byte[] data, int off, int len);
    public Graphics getGraphics() {
        if (!mutable) throw new IllegalStateException();
        return Graphics.forImage(this);
    }
    public int getWidth() { return width; }
    public int getHeight() { return height; }
    public boolean isMutable() { return mutable; }
    public native void getRGB(int[] rgb, int offset, int scan, int x, int y, int w, int h);
}
