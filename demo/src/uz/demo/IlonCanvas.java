package uz.demo;

import java.util.Random;
import javax.microedition.lcdui.*;
import javax.microedition.lcdui.game.GameCanvas;
import javax.microedition.media.Manager;

class IlonCanvas extends GameCanvas implements Runnable {
    private static final int CELL = 8;
    private final IlonMIDlet midlet;
    private final int cols, rows, top;
    private final int[] xs, ys;
    private int len, dir, nextDir, appleX, appleY, score;
    private final int delay;
    private final Random rnd = new Random();
    private volatile Thread thread;
    boolean over;
    private Image apple;

    IlonCanvas(IlonMIDlet m, int level) {
        super(false);
        midlet = m;
        setFullScreenMode(true);
        top = 14;
        cols = getWidth() / CELL;
        rows = (getHeight() - top) / CELL;
        xs = new int[cols * rows];
        ys = new int[cols * rows];
        len = 4;
        for (int i = 0; i < len; i++) { xs[i] = cols / 2 - i; ys[i] = rows / 2; }
        dir = nextDir = RIGHT;
        delay = 220 - level * 35;
        apple = makeApple();
        placeApple();
    }

    private Image makeApple() {
        Image img = Image.createImage(CELL, CELL);
        Graphics g = img.getGraphics();
        g.setColor(0x9bbc0f);
        g.fillRect(0, 0, CELL, CELL);
        g.setColor(0xd02020);
        g.fillArc(0, 1, CELL - 1, CELL - 1, 0, 360);
        g.setColor(0x206020);
        g.drawLine(CELL / 2, 0, CELL / 2 + 1, 1);
        return img;
    }

    private void placeApple() {
        while (true) {
            int x = rnd.nextInt(cols), y = rnd.nextInt(rows);
            boolean hit = false;
            for (int i = 0; i < len; i++) if (xs[i] == x && ys[i] == y) { hit = true; break; }
            if (!hit) { appleX = x; appleY = y; return; }
        }
    }

    void start() {
        if (thread == null && !over) { thread = new Thread(this); thread.start(); }
    }

    void stop() { thread = null; }

    protected void keyPressed(int key) {
        int a = getGameAction(key);
        if (key == KEY_NUM2) a = UP; else if (key == KEY_NUM8) a = DOWN; else if (key == KEY_NUM4) a = LEFT; else if (key == KEY_NUM6) a = RIGHT;
        if (a == UP && dir != DOWN) nextDir = UP;
        else if (a == DOWN && dir != UP) nextDir = DOWN;
        else if (a == LEFT && dir != RIGHT) nextDir = LEFT;
        else if (a == RIGHT && dir != LEFT) nextDir = RIGHT;
    }

    protected void pointerPressed(int x, int y) {
        int hx = xs[0] * CELL + CELL / 2, hy = top + ys[0] * CELL + CELL / 2;
        int dx = x - hx, dy = y - hy;
        if (dir == UP || dir == DOWN) nextDir = dx < 0 ? LEFT : RIGHT;
        else nextDir = dy < 0 ? UP : DOWN;
    }

    public void run() {
        Graphics g = getGraphics();
        Thread me = Thread.currentThread();
        while (thread == me) {
            long t0 = System.currentTimeMillis();
            step();
            draw(g);
            flushGraphics();
            if (over) {
                thread = null;
                try { Thread.sleep(600); } catch (InterruptedException e) { }
                midlet.gameOver(score);
                return;
            }
            long dt = System.currentTimeMillis() - t0;
            try { Thread.sleep(Math.max(10, delay - dt)); } catch (InterruptedException e) { }
        }
    }

    private void step() {
        dir = nextDir;
        int nx = xs[0], ny = ys[0];
        if (dir == UP) ny--; else if (dir == DOWN) ny++; else if (dir == LEFT) nx--; else nx++;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) { over = true; beep(40); return; }
        for (int i = 0; i < len - 1; i++) if (xs[i] == nx && ys[i] == ny) { over = true; beep(40); return; }
        boolean eat = nx == appleX && ny == appleY;
        if (eat) len++;
        System.arraycopy(xs, 0, xs, 1, len - 1);
        System.arraycopy(ys, 0, ys, 1, len - 1);
        xs[0] = nx; ys[0] = ny;
        if (eat) { score += 10; beep(84); placeApple(); }
    }

    private void beep(int note) {
        try { Manager.playTone(note, 80, 60); } catch (Exception e) { }
    }

    private void draw(Graphics g) {
        int w = getWidth(), h = getHeight();
        g.setColor(0x9bbc0f);
        g.fillRect(0, 0, w, h);
        g.setColor(0x306230);
        g.fillRect(0, 0, w, top - 2);
        g.setColor(0x9bbc0f);
        Font f = Font.getFont(Font.FACE_MONOSPACE, Font.STYLE_BOLD, Font.SIZE_SMALL);
        g.setFont(f);
        g.drawString("Ochko: " + score, 2, 0, Graphics.TOP | Graphics.LEFT);
        g.drawString("Rekord: " + Math.max(midlet.best, score), w - 2, 0, Graphics.TOP | Graphics.RIGHT);
        g.setColor(0x306230);
        g.drawRect(0, top - 1, cols * CELL, rows * CELL + 1);
        g.drawImage(apple, appleX * CELL, top + appleY * CELL, Graphics.TOP | Graphics.LEFT);
        for (int i = len - 1; i >= 0; i--) {
            g.setColor(i == 0 ? 0x0f380f : 0x306230);
            g.fillRect(xs[i] * CELL + 1, top + ys[i] * CELL + 1, CELL - 2, CELL - 2);
        }
        if (over) {
            g.setColor(0x0f380f);
            g.setFont(Font.getFont(Font.FACE_SYSTEM, Font.STYLE_BOLD, Font.SIZE_LARGE));
            g.drawString("O'YIN TUGADI", w / 2, h / 2, Graphics.BASELINE | Graphics.HCENTER);
        }
    }
}
