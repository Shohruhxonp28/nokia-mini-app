package javax.microedition.lcdui.game;

import javax.microedition.lcdui.Graphics;
import javax.microedition.lcdui.Image;

public class TiledLayer extends Layer {
    Image image;
    int cellW, cellH, rows, cols, tileCols, tileCount;
    int[] cells;
    int[] anim = new int[4];
    int animCount;
    public TiledLayer(int cols, int rows, Image img, int tw, int th) {
        super(cols * tw, rows * th);
        if (cols < 1 || rows < 1) throw new IllegalArgumentException();
        this.cols = cols; this.rows = rows;
        cells = new int[cols * rows];
        setStaticTileSet(img, tw, th);
    }
    public int createAnimatedTile(int st) {
        if (st < 0 || st > tileCount) throw new IndexOutOfBoundsException();
        if (animCount == anim.length) { int[] n = new int[anim.length * 2]; System.arraycopy(anim, 0, n, 0, animCount); anim = n; }
        anim[animCount++] = st;
        return -animCount;
    }
    public void setAnimatedTile(int idx, int st) {
        int i = -idx - 1;
        if (i < 0 || i >= animCount) throw new IndexOutOfBoundsException();
        if (st < 0 || st > tileCount) throw new IndexOutOfBoundsException();
        anim[i] = st;
    }
    public int getAnimatedTile(int idx) { int i = -idx - 1; if (i < 0 || i >= animCount) throw new IndexOutOfBoundsException(); return anim[i]; }
    public void setCell(int c, int r, int t) {
        if (c < 0 || c >= cols || r < 0 || r >= rows) throw new IndexOutOfBoundsException();
        if (t > tileCount || -t > animCount) throw new IndexOutOfBoundsException();
        cells[r * cols + c] = t;
    }
    public int getCell(int c, int r) {
        if (c < 0 || c >= cols || r < 0 || r >= rows) throw new IndexOutOfBoundsException();
        return cells[r * cols + c];
    }
    public void fillCells(int c, int r, int nc, int nr, int t) {
        if (nc < 0 || nr < 0) throw new IllegalArgumentException();
        if (c < 0 || r < 0 || c + nc > cols || r + nr > rows) throw new IndexOutOfBoundsException();
        for (int y = r; y < r + nr; y++) for (int x = c; x < c + nc; x++) cells[y * cols + x] = t;
    }
    public final int getCellWidth() { return cellW; }
    public final int getCellHeight() { return cellH; }
    public final int getColumns() { return cols; }
    public final int getRows() { return rows; }
    public void setStaticTileSet(Image img, int tw, int th) {
        if (tw < 1 || th < 1 || img.getWidth() % tw != 0 || img.getHeight() % th != 0) throw new IllegalArgumentException();
        int newCount = (img.getWidth() / tw) * (img.getHeight() / th);
        boolean keep = newCount >= tileCount && image != null;
        image = img; cellW = tw; cellH = th;
        tileCols = img.getWidth() / tw;
        tileCount = newCount;
        width = cols * tw; height = rows * th;
        if (!keep) { for (int i = 0; i < cells.length; i++) cells[i] = 0; animCount = 0; }
    }
    public final void paint(Graphics g) {
        if (!visible) return;
        paint0(g, image, x, y, cols, rows, cellW, cellH, tileCols, cells, anim);
    }
    private static native void paint0(Graphics g, Image img, int x, int y, int cols, int rows, int cw, int ch, int tileCols, int[] cells, int[] anim);
    boolean opaqueAt(int px, int py) {
        int c = (px - x) / cellW, r = (py - y) / cellH;
        if (c < 0 || r < 0 || c >= cols || r >= rows) return false;
        int t = cells[r * cols + c];
        if (t < 0) t = anim[-t - 1];
        if (t == 0) return false;
        t--;
        int[] p = new int[1];
        image.getRGB(p, 0, 1, (t % tileCols) * cellW + (px - x) % cellW, (t / tileCols) * cellH + (py - y) % cellH, 1, 1);
        return (p[0] >>> 24) != 0;
    }
}
