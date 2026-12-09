package javax.microedition.lcdui;

import javax.microedition.midlet.MIDlet;

public class Display {
    public static final int LIST_ELEMENT = 1, CHOICE_GROUP_ELEMENT = 2, ALERT = 3;
    public static final int COLOR_BACKGROUND = 0, COLOR_FOREGROUND = 1, COLOR_HIGHLIGHTED_BACKGROUND = 2,
        COLOR_HIGHLIGHTED_FOREGROUND = 3, COLOR_BORDER = 4, COLOR_HIGHLIGHTED_BORDER = 5;

    // event types (shared with JS)
    static final int EV_KEY_PRESSED = 1, EV_KEY_RELEASED = 2, EV_KEY_REPEATED = 3, EV_POINTER_PRESSED = 4,
        EV_POINTER_RELEASED = 5, EV_POINTER_DRAGGED = 6, EV_PAINT = 7, EV_COMMAND = 8, EV_SERIAL = 9,
        EV_SHOW = 10, EV_HIDE = 11, EV_ITEM_COMMAND = 12, EV_ITEM_STATE = 13, EV_PLAYER = 14, EV_ALERT_DONE = 15,
        EV_PAUSE = 16, EV_RESUME = 17, EV_SIZE = 18, EV_LIST_SELECT = 19;

    private static Display instance;
    static Displayable current;
    static Thread eventThread;
    static Graphics screenGraphics;

    private Display() {}

    public static void init() {
        instance = new Display();
        screenGraphics = Graphics.forScreen();
        eventThread = new Thread(new Runnable() { public void run() { loop(); } }, "Event");
        eventThread.start();
    }

    public static Display getDisplay(MIDlet m) { return instance; }
    public Displayable getCurrent() { return current; }

    public void setCurrent(Displayable d) {
        if (d == null) return;
        if (d instanceof Alert) { Alert a = (Alert) d; if (a.next == null) a.next = current; }
        Displayable old = current;
        current = d;
        setCurrent0(d);
        if (old != d) {
            if (old != null) postEvent(EV_HIDE, 0, 0, old);
            postEvent(EV_SHOW, 0, 0, d);
        }
        if (d instanceof Canvas) ((Canvas) d).repaint();
    }
    public void setCurrent(Alert a, Displayable next) { a.next = next; setCurrent((Displayable) a); }
    public void setCurrentItem(Item item) { if (item.owner != null) setCurrent(item.owner); }
    public void callSerially(Runnable r) { postEvent(EV_SERIAL, 0, 0, r); }
    public boolean flashBacklight(int ms) { return true; }
    public boolean vibrate(int ms) { vibrate0(ms); return true; }
    public int numColors() { return 1 << 24; }
    public boolean isColor() { return true; }
    public int numAlphaLevels() { return 256; }
    public int getColor(int c) {
        switch (c) {
            case COLOR_BACKGROUND: return 0xFFFFFF;
            case COLOR_HIGHLIGHTED_BACKGROUND: return 0x2060C0;
            case COLOR_HIGHLIGHTED_FOREGROUND: return 0xFFFFFF;
            case COLOR_BORDER: return 0x808080;
            default: return 0;
        }
    }
    public int getBorderStyle(boolean h) { return h ? Graphics.SOLID : Graphics.DOTTED; }
    public int getBestImageWidth(int t) { return 32; }
    public int getBestImageHeight(int t) { return 32; }

    static native void setCurrent0(Displayable d);
    static native void vibrate0(int ms);
    static native void postEvent(int type, int a, int b, Object o);
    static native void requestRepaint(int x, int y, int w, int h);
    static native boolean isEventThread();
    static native void waitRepaint();
    static native boolean takeRepaint();
    static native int nextEvent(int[] args);
    static native Object eventObject();
    static native void flushScreen();
    static native void paintDone();
    static native void commandsChanged(Displayable d);
    static native void screenChanged(Displayable d);
    static native int screenWidth();
    static native int screenHeight();

    static void serviceRepaints() {
        if (isEventThread()) {
            if (takeRepaint()) paintCurrent();
        } else {
            waitRepaint();
        }
    }

    static void paintCurrent() {
        Displayable d = current;
        if (d instanceof Canvas) {
            Graphics g = screenGraphics;
            g.reset();
            try {
                ((Canvas) d).paint(g);
            } catch (Throwable t) {
                t.printStackTrace();
            }
            flushScreen();
        }
        paintDone();
    }

    private static void loop() {
        int[] a = new int[3];
        while (true) {
            int type = nextEvent(a);
            Object o = eventObject();
            try {
                dispatch(type, a[0], a[1], o);
            } catch (Throwable t) {
                t.printStackTrace();
            }
        }
    }

    private static void dispatch(int type, int p1, int p2, Object o) throws Throwable {
        Displayable d = current;
        switch (type) {
            case EV_PAINT:
                paintCurrent();
                break;
            case EV_KEY_PRESSED:
                if (d instanceof Canvas) { ((Canvas) d).keyState(p1, true); ((Canvas) d).keyPressed(p1); }
                break;
            case EV_KEY_RELEASED:
                if (d instanceof Canvas) { ((Canvas) d).keyState(p1, false); ((Canvas) d).keyReleased(p1); }
                break;
            case EV_KEY_REPEATED:
                if (d instanceof Canvas) ((Canvas) d).keyRepeated(p1);
                break;
            case EV_POINTER_PRESSED:
                if (d instanceof Canvas) ((Canvas) d).pointerPressed(p1, p2);
                break;
            case EV_POINTER_RELEASED:
                if (d instanceof Canvas) ((Canvas) d).pointerReleased(p1, p2);
                break;
            case EV_POINTER_DRAGGED:
                if (d instanceof Canvas) ((Canvas) d).pointerDragged(p1, p2);
                break;
            case EV_COMMAND: {
                Command c = (Command) o;
                if (d != null) {
                    if (d instanceof Alert && ((Alert) d).listener == null) { ((Alert) d).dismiss(); break; }
                    if (d.listener != null) d.listener.commandAction(c, d);
                }
                break;
            }
            case EV_LIST_SELECT:
                if (d instanceof List) ((List) d).selectFromUI(p1);
                break;
            case EV_ITEM_COMMAND: {
                Item it = (Item) o;
                if (it.itemListener != null && it.defaultCommand != null) it.itemListener.commandAction(it.defaultCommand, it);
                break;
            }
            case EV_ITEM_STATE: {
                Item it = (Item) o;
                it.stateFromUI(p1, p2);
                if (it.owner instanceof Form && ((Form) it.owner).itemStateListener != null)
                    ((Form) it.owner).itemStateListener.itemStateChanged(it);
                break;
            }
            case EV_SERIAL:
                ((Runnable) o).run();
                break;
            case EV_SHOW:
                if (o instanceof Canvas) ((Canvas) o).showNotify();
                if (o instanceof Alert) ((Alert) o).shown();
                break;
            case EV_HIDE:
                if (o instanceof Canvas) ((Canvas) o).hideNotify();
                break;
            case EV_ALERT_DONE:
                if (o == d && d instanceof Alert) ((Alert) d).timeout();
                break;
            case EV_PLAYER:
                javax.microedition.media.PlayerImpl.dispatchEvent(o, p1);
                break;
            case EV_PAUSE:
                if (d instanceof Canvas) ((Canvas) d).hideNotify();
                break;
            case EV_RESUME:
                if (d instanceof Canvas) { ((Canvas) d).showNotify(); ((Canvas) d).repaint(); }
                break;
            case EV_SIZE:
                if (d instanceof Canvas) { ((Canvas) d).sizeChanged(p1, p2); ((Canvas) d).repaint(); }
                break;
        }
    }
}
