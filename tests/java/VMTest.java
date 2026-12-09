import java.util.*;
import java.io.*;

public class VMTest {
    static int counter;
    static long big = 1234567890123L;
    interface Shape { int area(); }
    static class Rect implements Shape { int w, h; Rect(int w, int h) { this.w = w; this.h = h; } public int area() { return w * h; } public String toString() { return "Rect(" + w + "x" + h + ")"; } }
    static class Sq extends Rect { Sq(int s) { super(s, s); } public String toString() { return "Sq:" + super.toString(); } }
    static synchronized void inc() { counter++; }

    static void check(boolean ok, String what) { System.out.println((ok ? "OK   " : "FAIL ") + what); }

    public static void main() throws Exception {
        check(1 + 2 == 3, "int add");
        check((Integer.MAX_VALUE + 1) == Integer.MIN_VALUE, "int overflow");
        check(-7 / 2 == -3 && -7 % 2 == -1, "int div/rem");
        long l = big * 1000L + 7;
        check(l == 1234567890123007L, "long mul " + l);
        check((l >>> 60) == 0 && (-1L >>> 60) == 15, "long ushr");
        check((int) 3.99 == 3 && (int) -3.99 == -3 && (int) Double.NaN == 0, "d2i");
        check((byte) 200 == -56 && (char) -1 == 65535 && (short) 70000 == 4464, "narrowing");
        check(String.valueOf(1.5f).equals("1.5") && String.valueOf(10.0).equals("10.0") && String.valueOf(1e10).equals("1.0E10"), "float toString " + 1e10 + " " + 0.1f);
        float f = 0.1f; f = f * 3;
        check(f == 0.3f || Math.abs(f - 0.3f) < 0.0001f, "float " + f);
        StringBuffer sb = new StringBuffer();
        for (int i = 0; i < 5; i++) sb.append(i).append(',');
        sb.insert(0, "[").setLength(sb.length() - 1);
        check(sb.toString().equals("[0,1,2,3,4"), "StringBuffer " + sb);
        String s = "Hello, World";
        check(s.substring(7).equals("World") && s.indexOf('W') == 7 && s.toUpperCase().equals("HELLO, WORLD"), "String ops");
        check("abc".hashCode() == 96354, "String hash");
        char[] cs = s.toCharArray();
        check(new String(cs, 0, 5).equals("Hello") && cs.length == 12, "char[]");
        Vector v = new Vector();
        for (int i = 0; i < 100; i++) v.addElement(new Integer(i));
        v.removeElementAt(0);
        check(v.size() == 99 && ((Integer) v.elementAt(0)).intValue() == 1, "Vector");
        Hashtable h = new Hashtable();
        for (int i = 0; i < 50; i++) h.put("k" + i, new Integer(i * i));
        check(((Integer) h.get("k7")).intValue() == 49 && h.size() == 50, "Hashtable");
        Shape[] shapes = { new Rect(2, 3), new Sq(4) };
        int total = 0;
        for (int i = 0; i < shapes.length; i++) total += shapes[i].area();
        check(total == 22 && shapes[1].toString().equals("Sq:Rect(4x4)"), "virtual/interface " + shapes[1]);
        check(shapes[1] instanceof Rect && !(shapes[0] instanceof Sq), "instanceof");
        try { Object o = shapes[0]; Sq q = (Sq) o; check(false, "checkcast"); } catch (ClassCastException e) { check(true, "checkcast"); }
        try { int[] a = new int[2]; a[5] = 1; check(false, "aioobe"); } catch (ArrayIndexOutOfBoundsException e) { check(true, "aioobe"); }
        try { String n = null; n.length(); check(false, "npe"); } catch (NullPointerException e) { check(true, "npe"); }
        try { int z = 0; int x = 5 / z; check(false, "div0"); } catch (ArithmeticException e) { check(true, "div0 " + e.getMessage()); }
        int[][] grid = new int[3][4];
        grid[2][3] = 9;
        check(grid.length == 3 && grid[0].length == 4 && grid[2][3] == 9, "multianewarray");
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        DataOutputStream dos = new DataOutputStream(bo);
        dos.writeInt(-5); dos.writeUTF("Salom дунё"); dos.writeLong(big); dos.writeFloat(2.5f);
        DataInputStream dis = new DataInputStream(new ByteArrayInputStream(bo.toByteArray()));
        check(dis.readInt() == -5 && dis.readUTF().equals("Salom дунё") && dis.readLong() == big && dis.readFloat() == 2.5f, "data streams");
        switch (counter) { case 0: check(true, "tableswitch"); break; default: check(false, "tableswitch"); }
        switch (1000) { case 1: case 1000: check(true, "lookupswitch"); break; default: check(false, "lookupswitch"); }
        Random r = new Random(42);
        check(r.nextInt() == -1170105035, "Random(42)");
        check(Integer.parseInt("-123") == -123 && Integer.toHexString(255).equals("ff") && Long.parseLong("9000000000") == 9000000000L, "parse");
        // threads
        final Object lock = new Object();
        final int[] done = new int[1];
        Thread[] ts = new Thread[4];
        for (int i = 0; i < 4; i++) {
            ts[i] = new Thread() { public void run() { for (int j = 0; j < 1000; j++) inc(); synchronized (lock) { done[0]++; lock.notifyAll(); } } };
            ts[i].start();
        }
        synchronized (lock) { while (done[0] < 4) lock.wait(); }
        check(counter == 4000, "threads+sync " + counter);
        long t0 = System.currentTimeMillis();
        Thread.sleep(50);
        long dt = System.currentTimeMillis() - t0;
        check(dt >= 45, "sleep " + dt);
        ts[0].join();
        Class c = Class.forName("VMTest$Rect");
        check(c.getName().equals("VMTest$Rect"), "Class.forName");
        try { finallyTest(); } catch (RuntimeException e) { check(e.getMessage().equals("boom"), "finally+rethrow"); }
        long s2 = 0;
        long st = System.currentTimeMillis();
        for (int i = 0; i < 3000000; i++) s2 += i & 7;
        System.out.println("loop 3M: " + (System.currentTimeMillis() - st) + "ms sum=" + s2);
        System.out.println("DONE");
    }
    static int fin;
    static void finallyTest() { try { throw new RuntimeException("boom"); } finally { fin = 1; } }
}
