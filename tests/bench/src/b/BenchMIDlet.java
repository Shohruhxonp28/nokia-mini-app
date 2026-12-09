package b;

import javax.microedition.lcdui.*;
import javax.microedition.lcdui.game.*;
import javax.microedition.midlet.*;

/** Typical-game workload: tiled background, sprites, text, game logic; prints fps and frame cost. */
public class BenchMIDlet extends MIDlet implements Runnable {
    Cv c;
    static class Cv extends GameCanvas { Cv() { super(false); } Graphics gfx() { return getGraphics(); } }
    protected void startApp() {
        c = new Cv();
        c.setFullScreenMode(true);
        Display.getDisplay(this).setCurrent(c);
        new Thread(this).start();
    }
    boolean busy() { return false; }
    protected void pauseApp() { }
    protected void destroyApp(boolean u) { }

    public void run() {
        Image tiles = Image.createImage(64, 16);
        Graphics tg = tiles.getGraphics();
        int[] cols = { 0x228822, 0x2266aa, 0xaa8833, 0x884488 };
        for (int i = 0; i < 4; i++) { tg.setColor(cols[i]); tg.fillRect(i * 16, 0, 16, 16); tg.setColor(0xffffff); tg.drawRect(i * 16 + 2, 2, 11, 11); }
        int[] argb = new int[16 * 16 * 2];
        for (int i = 0; i < argb.length; i++) { int x = i % 32, y = i / 32; int dx = (x % 16) - 8, dy = y - 8; argb[i] = dx * dx + dy * dy < 50 ? (x < 16 ? 0xffff3030 : 0xff30ff30) : 0; }
        Image spr = Image.createRGBImage(argb, 32, 16, true);
        TiledLayer bg = new TiledLayer(30, 30, tiles, 16, 16);
        for (int y = 0; y < 30; y++) for (int x = 0; x < 30; x++) bg.setCell(x, y, 1 + ((x * 7 + y * 3) % 4));
        LayerManager lm = new LayerManager();
        Sprite[] ss = new Sprite[30];
        int[] vx = new int[30], vy = new int[30];
        for (int i = 0; i < ss.length; i++) { ss[i] = new Sprite(spr, 16, 16); ss[i].setPosition(i * 13 % 200, i * 29 % 280); vx[i] = 1 + i % 3; vy[i] = 2 - i % 4; lm.append(ss[i]); }
        lm.append(bg);
        Graphics g = c.gfx();
        int w = c.getWidth(), h = c.getHeight();
        long t0 = System.currentTimeMillis(), work = 0; int frames = 0, sx = 0;
        int[] grid = new int[1000];
        while (true) {
            long f0 = System.currentTimeMillis();
            // logic
            for (int k = 0; k < 4000; k++) { int i = k % 1000; grid[i] = (grid[i] * 31 + k) ^ (grid[(i + 7) % 1000] >> 3); }
            for (int i = 0; i < ss.length; i++) {
                Sprite s = ss[i]; int x = s.getX() + vx[i], y = s.getY() + vy[i];
                if (x < 0 || x > 400) vx[i] = -vx[i]; if (y < 0 || y > 440) vy[i] = -vy[i];
                s.setPosition(x, y); s.setFrame(frames / 4 % 2);
                for (int j = 0; j < i; j += 5) if (s.collidesWith(ss[j], false)) s.setTransform(Sprite.TRANS_MIRROR);
            }
            sx = (sx + 1) % 200;
            lm.setViewWindow(sx, sx / 2, w, h);
            lm.paint(g, 0, 0);
            g.setColor(0); g.fillRect(0, 0, w, 14);
            g.setColor(0xffffff);
            for (int i = 0; i < 4; i++) g.drawString("Score " + (frames * 10 + i), 2 + i * 50, 1, 20);
            c.flushGraphics();
            frames++;
            work += System.currentTimeMillis() - f0;
            long now = System.currentTimeMillis();
            if (now - t0 >= 2000) {
                System.out.println("BENCH fps=" + (frames * 1000 / (now - t0)) + " work_ms=" + (work / frames));
                frames = 0; work = 0; t0 = now;
            }
            if (busy()) { while (System.currentTimeMillis() - f0 < 40) Thread.yield(); }
            else { long d = 40 - (System.currentTimeMillis() - f0); try { Thread.sleep(d > 1 ? d : 1); } catch (InterruptedException e) { } }
        }
    }
}
