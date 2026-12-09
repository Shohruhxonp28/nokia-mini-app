package javax.microedition.lcdui.game;

import javax.microedition.lcdui.Graphics;
import javax.microedition.lcdui.Image;

public class Sprite extends Layer {
    public static final int TRANS_NONE = 0, TRANS_ROT90 = 5, TRANS_ROT180 = 3, TRANS_ROT270 = 6, TRANS_MIRROR = 2,
        TRANS_MIRROR_ROT90 = 7, TRANS_MIRROR_ROT180 = 1, TRANS_MIRROR_ROT270 = 4;
    Image image;
    int frameW, frameH, cols, rawFrames;
    int[] sequence;
    int seqIndex;
    int refX, refY;
    int transform;
    int colX, colY, colW, colH;

    public Sprite(Image img) { this(img, img.getWidth(), img.getHeight()); }
    public Sprite(Image img, int fw, int fh) {
        super(fw, fh);
        setImage(img, fw, fh);
    }
    public Sprite(Sprite s) {
        super(s.width, s.height);
        image = s.image; frameW = s.frameW; frameH = s.frameH; cols = s.cols; rawFrames = s.rawFrames;
        sequence = new int[s.sequence.length];
        System.arraycopy(s.sequence, 0, sequence, 0, sequence.length);
        seqIndex = s.seqIndex; refX = s.refX; refY = s.refY; transform = s.transform;
        colX = s.colX; colY = s.colY; colW = s.colW; colH = s.colH;
        x = s.x; y = s.y; visible = s.visible;
    }
    public void setImage(Image img, int fw, int fh) {
        if (img == null) throw new NullPointerException();
        if (fw < 1 || fh < 1 || img.getWidth() % fw != 0 || img.getHeight() % fh != 0) throw new IllegalArgumentException();
        int oldRaw = rawFrames;
        int rx = 0, ry = 0;
        boolean had = image != null;
        if (had) { rx = getRefPixelX(); ry = getRefPixelY(); }
        image = img;
        frameW = fw; frameH = fh;
        cols = img.getWidth() / fw;
        rawFrames = cols * (img.getHeight() / fh);
        if (!had || rawFrames < oldRaw || sequence == null) {
            sequence = new int[rawFrames];
            for (int i = 0; i < rawFrames; i++) sequence[i] = i;
            seqIndex = 0;
        }
        if (!had) { colX = 0; colY = 0; colW = fw; colH = fh; }
        else if (fw != colW || fh != colH) { colX = 0; colY = 0; colW = fw; colH = fh; }
        updateSize();
        if (had) setRefPixelPosition(rx, ry);
    }
    private void updateSize() {
        if (transform >= 4) { width = frameH; height = frameW; } else { width = frameW; height = frameH; }
    }
    public void defineReferencePixel(int rx, int ry) { refX = rx; refY = ry; }
    private int tx(int px, int py) {
        switch (transform) {
            case TRANS_NONE: case TRANS_MIRROR_ROT180: return px;
            case TRANS_MIRROR: case TRANS_ROT180: return frameW - 1 - px;
            case TRANS_ROT90: case TRANS_MIRROR_ROT90: return frameH - 1 - py;
            default: return py; // ROT270, MIRROR_ROT270
        }
    }
    private int ty(int px, int py) {
        switch (transform) {
            case TRANS_NONE: case TRANS_MIRROR: return py;
            case TRANS_MIRROR_ROT180: case TRANS_ROT180: return frameH - 1 - py;
            case TRANS_ROT90: case TRANS_MIRROR_ROT270: return px;
            default: return frameW - 1 - px; // ROT270, MIRROR_ROT90
        }
    }
    public void setRefPixelPosition(int px, int py) { x = px - tx(refX, refY); y = py - ty(refX, refY); }
    public int getRefPixelX() { return x + tx(refX, refY); }
    public int getRefPixelY() { return y + ty(refX, refY); }
    public void setFrame(int i) { if (i < 0 || i >= sequence.length) throw new IndexOutOfBoundsException(); seqIndex = i; }
    public final int getFrame() { return seqIndex; }
    public int getRawFrameCount() { return rawFrames; }
    public int getFrameSequenceLength() { return sequence.length; }
    public void nextFrame() { seqIndex = (seqIndex + 1) % sequence.length; }
    public void prevFrame() { seqIndex = seqIndex == 0 ? sequence.length - 1 : seqIndex - 1; }
    public void setFrameSequence(int[] seq) {
        if (seq == null) {
            sequence = new int[rawFrames];
            for (int i = 0; i < rawFrames; i++) sequence[i] = i;
        } else {
            if (seq.length < 1) throw new IllegalArgumentException();
            for (int i = 0; i < seq.length; i++) if (seq[i] < 0 || seq[i] >= rawFrames) throw new ArrayIndexOutOfBoundsException();
            sequence = new int[seq.length];
            System.arraycopy(seq, 0, sequence, 0, seq.length);
        }
        seqIndex = 0;
    }
    public void setTransform(int t) {
        int rx = getRefPixelX(), ry = getRefPixelY();
        transform = t;
        updateSize();
        setRefPixelPosition(rx, ry);
    }
    public void defineCollisionRectangle(int cx, int cy, int cw, int ch) {
        if (cw < 0 || ch < 0) throw new IllegalArgumentException();
        colX = cx; colY = cy; colW = cw; colH = ch;
    }
    public final void paint(Graphics g) {
        if (!visible) return;
        int f = sequence[seqIndex];
        int sx = (f % cols) * frameW, sy = (f / cols) * frameH;
        g.drawRegion(image, sx, sy, frameW, frameH, transform, x, y, Graphics.TOP | Graphics.LEFT);
    }
    // collision rectangle in screen coordinates
    int cl() { int a = tx(colX, colY), b = tx(colX + colW - 1, colY + colH - 1); return x + Math.min(a, b); }
    int ct() { int a = ty(colX, colY), b = ty(colX + colW - 1, colY + colH - 1); return y + Math.min(a, b); }
    int cr() { int a = tx(colX, colY), b = tx(colX + colW - 1, colY + colH - 1); return x + Math.max(a, b) + 1; }
    int cb() { int a = ty(colX, colY), b = ty(colX + colW - 1, colY + colH - 1); return y + Math.max(a, b) + 1; }

    public final boolean collidesWith(Sprite s, boolean pixelLevel) {
        if (!visible || !s.visible) return false;
        int l = Math.max(cl(), s.cl()), t = Math.max(ct(), s.ct());
        int r = Math.min(cr(), s.cr()), b = Math.min(cb(), s.cb());
        if (l >= r || t >= b) return false;
        if (!pixelLevel) return true;
        for (int py = t; py < b; py++)
            for (int px = l; px < r; px++)
                if (opaqueAt(px, py) && s.opaqueAt(px, py)) return true;
        return false;
    }
    public final boolean collidesWith(TiledLayer tl, boolean pixelLevel) {
        if (!visible || !tl.visible) return false;
        int l = Math.max(cl(), tl.x), t = Math.max(ct(), tl.y);
        int r = Math.min(cr(), tl.x + tl.width), b = Math.min(cb(), tl.y + tl.height);
        if (l >= r || t >= b) return false;
        int c0 = (l - tl.x) / tl.cellW, c1 = (r - 1 - tl.x) / tl.cellW;
        int r0 = (t - tl.y) / tl.cellH, r1 = (b - 1 - tl.y) / tl.cellH;
        for (int row = r0; row <= r1; row++)
            for (int col = c0; col <= c1; col++)
                if (tl.getCell(col, row) != 0) {
                    if (!pixelLevel) return true;
                    int cx0 = Math.max(l, tl.x + col * tl.cellW), cx1 = Math.min(r, tl.x + (col + 1) * tl.cellW);
                    int cy0 = Math.max(t, tl.y + row * tl.cellH), cy1 = Math.min(b, tl.y + (row + 1) * tl.cellH);
                    for (int py = cy0; py < cy1; py++)
                        for (int px = cx0; px < cx1; px++)
                            if (opaqueAt(px, py) && tl.opaqueAt(px, py)) return true;
                }
        return false;
    }
    public final boolean collidesWith(Image img, int ix, int iy, boolean pixelLevel) {
        if (!visible) return false;
        int l = Math.max(cl(), ix), t = Math.max(ct(), iy);
        int r = Math.min(cr(), ix + img.getWidth()), b = Math.min(cb(), iy + img.getHeight());
        if (l >= r || t >= b) return false;
        if (!pixelLevel) return true;
        int[] p = new int[1];
        for (int py = t; py < b; py++)
            for (int px = l; px < r; px++) {
                img.getRGB(p, 0, 1, px - ix, py - iy, 1, 1);
                if ((p[0] >>> 24) != 0 && opaqueAt(px, py)) return true;
            }
        return false;
    }
    private int[] pix = new int[1];
    boolean opaqueAt(int px, int py) {
        // invert the transform to find the frame pixel
        int lx = px - x, ly = py - y;
        int fx, fy;
        switch (transform) {
            case TRANS_NONE: fx = lx; fy = ly; break;
            case TRANS_MIRROR: fx = frameW - 1 - lx; fy = ly; break;
            case TRANS_MIRROR_ROT180: fx = lx; fy = frameH - 1 - ly; break;
            case TRANS_ROT180: fx = frameW - 1 - lx; fy = frameH - 1 - ly; break;
            case TRANS_ROT90: fx = ly; fy = frameH - 1 - lx; break;
            case TRANS_MIRROR_ROT90: fx = frameW - 1 - ly; fy = frameH - 1 - lx; break;
            case TRANS_ROT270: fx = frameW - 1 - ly; fy = lx; break;
            default: fx = ly; fy = lx; break;
        }
        if (fx < 0 || fy < 0 || fx >= frameW || fy >= frameH) return false;
        int f = sequence[seqIndex];
        image.getRGB(pix, 0, 1, (f % cols) * frameW + fx, (f / cols) * frameH + fy, 1, 1);
        return (pix[0] >>> 24) != 0;
    }
}
