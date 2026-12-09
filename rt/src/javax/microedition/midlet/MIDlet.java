package javax.microedition.midlet;

import javax.microedition.lcdui.Display;

public abstract class MIDlet {
    static MIDlet current;
    protected MIDlet() { current = this; }
    protected abstract void startApp() throws MIDletStateChangeException;
    protected abstract void pauseApp();
    protected abstract void destroyApp(boolean unconditional) throws MIDletStateChangeException;
    public final void notifyDestroyed() { exit0(); }
    public final void notifyPaused() {}
    public final void resumeRequest() {}
    public final native String getAppProperty(String key);
    public final boolean platformRequest(String url) { return platformRequest0(url); }
    public final int checkPermission(String p) { return 1; }
    private static native void exit0();
    private static native boolean platformRequest0(String url);

    // Entry point called by the emulator
    static void start(String className) throws Throwable {
        Display.init();
        Class c = Class.forName(className);
        MIDlet m = (MIDlet) c.newInstance();
        started0();
        m.startApp();
    }
    static void pause() { if (current != null) current.pauseApp(); }
    static void resume() throws Throwable { if (current != null) current.startApp(); }
    static void destroy() { try { if (current != null) current.destroyApp(true); } catch (Throwable t) {} }
    private static native void started0();
}
