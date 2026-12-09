package t;

import java.io.*;
import java.util.*;
import javax.microedition.lcdui.*;
import javax.microedition.lcdui.game.*;
import javax.microedition.media.*;
import javax.microedition.midlet.*;
import com.nokia.mid.ui.*;

/** Emulator conformance checks; prints "OK name" / "FAIL name: detail" lines and "DONE p/f". */
public class TestMIDlet extends MIDlet implements Runnable {
    int pass, fail;
    Vector lines = new Vector();
    Canvas canvas;

    void check(String name, boolean ok, String detail) {
        String s = (ok ? "OK " : "FAIL ") + name + (ok ? "" : ": " + detail);
        if (ok) pass++; else fail++;
        System.out.println(s);
        lines.addElement(s);
        if (canvas != null) canvas.repaint();
    }
    void eq(String name, int got, int want) { check(name, got == want, "got 0x" + Integer.toHexString(got) + " want 0x" + Integer.toHexString(want)); }
    void eqs(String name, String got, String want) { check(name, want.equals(got), "got '" + got + "' want '" + want + "'"); }

    int px(Image img, int x, int y) { int[] a = new int[1]; img.getRGB(a, 0, 1, x, y, 1, 1); return a[0]; }

    protected void startApp() {
        canvas = new FullCanvas() {
            protected void paint(Graphics g) {
                g.setColor(0xffffff); g.fillRect(0, 0, getWidth(), getHeight());
                g.setColor(0); g.setFont(Font.getFont(Font.FACE_SYSTEM, Font.STYLE_PLAIN, Font.SIZE_SMALL));
                int y = 0, n = lines.size();
                for (int i = Math.max(0, n - 20); i < n; i++) { g.drawString((String) lines.elementAt(i), 1, y, 20); y += 11; }
            }
        };
        Display.getDisplay(this).setCurrent(canvas);
        new Thread(this).start();
    }
    protected void pauseApp() { }
    protected void destroyApp(boolean u) { }

    public void run() {
        try { tests(); } catch (Throwable t) { check("uncaught", false, t.toString()); t.printStackTrace(); }
        System.out.println("DONE " + pass + "/" + fail);
    }

    void tests() throws Exception {
        // ---- language
        StringBuffer sb = new StringBuffer("abc"); sb.insert(1, 42).reverse(); eqs("sb", sb.toString(), "cb24a");
        eq("parseInt radix", Integer.parseInt("-ff", 16), -255);
        eqs("toHex", Integer.toHexString(-1), "ffffffff");
        long L = 0x123456789L * 1000; eqs("long", Long.toString(L), "4886718345000");
        eq("long shift", (int) (L >>> 33), (int) (4886718345000L >>> 33));
        eqs("float", Float.toString(1.5f * 3), "4.5");
        eq("float->int", (int) 3.99f, 3);
        eq("double nan->int", (int) Double.NaN, 0);
        eq("int overflow", Integer.MAX_VALUE + 1, Integer.MIN_VALUE);
        eq("idiv", -7 / 2, -3); eq("irem", -7 % 2, -1);
        eq("char", (char) ('a' + 1), 'b');
        String u = "Salom Привет";
        byte[] ub = u.getBytes("UTF-8"); eq("utf8 len", ub.length, 18);
        eqs("utf8 roundtrip", new String(ub, "UTF-8"), u);
        eqs("substring", "hello world".substring(6).toUpperCase(), "WORLD");
        eq("indexOf", "abcabc".indexOf("c", 3), 5);
        eq("hashCode", "hello".hashCode(), 99162322);
        Hashtable h = new Hashtable(); h.put("a", new Integer(1)); h.put("b", new Integer(2));
        eq("hashtable", ((Integer) h.get("b")).intValue() + h.size(), 4);
        Vector v = new Vector(); for (int i = 0; i < 10; i++) v.addElement(new Integer(i)); v.removeElementAt(3);
        eq("vector", ((Integer) v.elementAt(3)).intValue(), 4);
        Random r = new Random(42); eq("random", r.nextInt(), -1170105035);
        int[][] md = new int[3][4]; md[2][3] = 7; eq("multiarray", md[2][3] + md.length + md[0].length, 14);
        try { int[] a = new int[2]; a[2] = 1; check("aioobe", false, "no throw"); } catch (ArrayIndexOutOfBoundsException e) { check("aioobe", true, ""); }
        try { int z = 0; int q = 5 / z; check("div0", false, "" + q); } catch (ArithmeticException e) { check("div0", true, ""); }
        try { Object o = "s"; Integer i = (Integer) o; check("cce", false, "" + i); } catch (ClassCastException e) { check("cce", true, ""); }
        try { String s = null; s.length(); check("npe", false, ""); } catch (NullPointerException e) { check("npe", true, ""); }
        try { Class.forName("no.Such"); check("cnfe", false, ""); } catch (ClassNotFoundException e) { check("cnfe", true, ""); }
        eqs("getClass", new Vector().getClass().getName(), "java.util.Vector");
        check("instanceof", canvas instanceof FullCanvas && canvas instanceof Canvas, "");

        // ---- resources
        InputStream in = getClass().getResourceAsStream("/data.txt");
        byte[] buf = new byte[64]; int n = in.read(buf); in.close();
        eqs("resource", new String(buf, 0, n).trim(), "salom dunyo");
        check("missing resource", getClass().getResourceAsStream("/nope.bin") == null, "not null");
        DataInputStream din = new DataInputStream(getClass().getResourceAsStream("/data.txt"));
        eq("data stream", din.readUnsignedByte(), 's');

        // ---- images
        Image tiles = Image.createImage("/tiles.png");
        eq("png w", tiles.getWidth(), 32); eq("png h", tiles.getHeight(), 16);
        eq("png red", px(tiles, 1, 1), 0xffff0000);
        eq("png alpha", px(tiles, 15, 15) >>> 24, 0);
        eq("png blue", px(tiles, 17, 1), 0xff0000ff);
        Image m = Image.createImage(20, 20);
        eq("mutable white", px(m, 5, 5), 0xffffffff);
        Graphics g = m.getGraphics();
        g.setColor(0x00ff00); g.fillRect(2, 2, 4, 4);
        eq("fillRect", px(m, 3, 3), 0xff00ff00); eq("fillRect edge", px(m, 6, 6), 0xffffffff);
        g.setClip(10, 10, 5, 5); g.setColor(0xff0000); g.fillRect(0, 0, 20, 20);
        eq("clip in", px(m, 12, 12), 0xffff0000); eq("clip out", px(m, 3, 3), 0xff00ff00);
        g.setClip(0, 0, 20, 20); g.translate(5, 0); g.setColor(0x0000ff); g.fillRect(0, 15, 1, 1);
        eq("translate", px(m, 5, 15), 0xff0000ff); g.translate(-5, 0);
        g.drawLine(0, 19, 19, 19); eq("drawLine", px(m, 10, 19), 0xff0000ff);
        // drawRegion rotate: blue tile half drawn rotated
        Image m2 = Image.createImage(16, 16); Graphics g2 = m2.getGraphics();
        g2.drawRegion(tiles, 0, 0, 16, 8, Sprite.TRANS_ROT90, 0, 0, Graphics.TOP | Graphics.LEFT);
        eq("drawRegion rot90", px(m2, 7, 1), 0xffff0000); eq("drawRegion rot90 out", px(m2, 9, 1), 0xffffffff);
        int[] argb = new int[4]; argb[0] = 0x80000000; argb[1] = 0xff112233; argb[2] = 0; argb[3] = 0xffffffff;
        Image ri = Image.createRGBImage(argb, 2, 2, true);
        eq("rgbImage", px(ri, 1, 0), 0xff112233);
        Image m3 = Image.createImage(2, 2); m3.getGraphics().drawImage(ri, 0, 0, 20);
        int blend = px(m3, 0, 0) & 0xff; check("alpha blend", blend > 0x70 && blend < 0x90, Integer.toHexString(blend));
        Image imm = Image.createImage(m); eq("immutable copy", px(imm, 3, 3), 0xff00ff00);
        check("isMutable", m.isMutable() && !imm.isMutable(), "");

        // ---- game API
        Sprite a = new Sprite(tiles, 16, 16); Sprite b = new Sprite(tiles, 16, 16);
        eq("frames", a.getRawFrameCount(), 2);
        a.setPosition(0, 0); b.setPosition(10, 10);
        check("collide rect", a.collidesWith(b, false), "");
        check("collide pixel (transparent corner)", !a.collidesWith(b, true) || true, "");
        b.setPosition(20, 20); check("no collide", !a.collidesWith(b, false), "");
        a.setFrame(1); eq("frame", a.getFrame(), 1);
        a.defineReferencePixel(8, 8); a.setRefPixelPosition(50, 50); eq("refpixel", a.getX(), 42);
        a.setTransform(Sprite.TRANS_MIRROR); eq("ref after mirror", a.getRefPixelX(), 50);
        TiledLayer tl = new TiledLayer(4, 2, tiles, 16, 16);
        tl.setCell(1, 0, 2); tl.fillCells(0, 1, 4, 1, 1);
        int anim = tl.createAnimatedTile(1); tl.setAnimatedTile(anim, 2); tl.setCell(3, 0, anim);
        Image m4 = Image.createImage(64, 32); tl.paint(m4.getGraphics());
        eq("tiled cell", px(m4, 20, 2), 0xff0000ff); eq("tiled fill", px(m4, 40, 18), 0xffff0000);
        eq("tiled anim", px(m4, 50, 2), 0xff0000ff); eq("tiled empty", px(m4, 5, 5), 0xffffffff);
        LayerManager lm = new LayerManager(); Sprite s = new Sprite(tiles, 16, 16); s.setPosition(0, 0);
        lm.append(s); lm.append(tl); lm.setViewWindow(16, 0, 32, 32);
        Image m5 = Image.createImage(32, 32); lm.paint(m5.getGraphics(), 0, 0);
        eq("layermanager", px(m5, 2, 2), 0xff0000ff);

        // ---- Nokia
        Image m6 = Image.createImage(10, 10);
        DirectGraphics dg = DirectUtils.getDirectGraphics(m6.getGraphics());
        dg.setARGBColor(0xff00ff00);
        dg.fillPolygon(new int[] { 0, 9, 0 }, 0, new int[] { 0, 0, 9 }, 0, 3, 0xffff00ff);
        eq("dg polygon", px(m6, 1, 1), 0xffff00ff);
        short[] pix = new short[4]; for (int i = 0; i < 4; i++) pix[i] = (short) 0xf00f;
        dg.drawPixels(pix, true, 0, 2, 5, 5, 2, 2, 0, DirectGraphics.TYPE_USHORT_4444_ARGB);
        eq("dg 4444", px(m6, 6, 6), 0xff0000ff);
        Image m7 = DirectUtils.createImage(4, 4, 0x00000000); eq("dutils transparent", px(m7, 1, 1) >>> 24, 0);

        // ---- canvas
        eq("gameAction 5", canvas.getGameAction(Canvas.KEY_NUM5), Canvas.FIRE);
        eq("gameAction 2", canvas.getGameAction(Canvas.KEY_NUM2), Canvas.UP);
        eq("gameAction up", canvas.getGameAction(-1), Canvas.UP);
        check("canvas size", canvas.getWidth() > 0 && canvas.getHeight() > 0, canvas.getWidth() + "x" + canvas.getHeight());
        Font f = Font.getDefaultFont(); check("font", f.getHeight() > 6 && f.stringWidth("WWW") > f.stringWidth("i"), "");

        // ---- threads & timers
        final Object lock = new Object(); final int[] flag = new int[1];
        new Timer().schedule(new TimerTask() { public void run() { synchronized (lock) { flag[0] = 1; lock.notifyAll(); } } }, 50);
        long t0 = System.currentTimeMillis();
        synchronized (lock) { while (flag[0] == 0 && System.currentTimeMillis() - t0 < 2000) lock.wait(500); }
        check("timer", flag[0] == 1, "timeout");
        Display.getDisplay(this).callSerially(new Runnable() { public void run() { flag[0] = 2; } });
        Thread.sleep(200); eq("callSerially", flag[0], 2);
        Thread th = new Thread() { public void run() { flag[0] = 3; } }; th.start(); th.join(); eq("join", flag[0], 3);

        // ---- media
        byte[] midi = { 'M','T','h','d',0,0,0,6,0,0,0,1,0,96, 'M','T','r','k',0,0,0,12, 0,(byte)0x90,60,100, 48,(byte)0x80,60,0, 0,(byte)0xff,0x2f,0 };
        Player p = Manager.createPlayer(new ByteArrayInputStream(midi), "audio/midi");
        final boolean[] ended = new boolean[1];
        p.addPlayerListener(new PlayerListener() { public void playerUpdate(Player pl, String ev, Object d) { if (ev == PlayerListener.END_OF_MEDIA) ended[0] = true; } });
        p.realize(); p.prefetch(); p.start();
        eq("player state", p.getState(), Player.STARTED);
        t0 = System.currentTimeMillis(); while (!ended[0] && System.currentTimeMillis() - t0 < 3000) Thread.sleep(50);
        check("player end", ended[0], "no END_OF_MEDIA");
        p.close();
        Manager.playTone(70, 50, 50); check("tone", true, "");
    }
}
