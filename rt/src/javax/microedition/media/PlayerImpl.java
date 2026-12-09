package javax.microedition.media;

import java.util.Vector;
import javax.microedition.media.control.ToneControl;
import javax.microedition.media.control.VolumeControl;

public class PlayerImpl implements Player, VolumeControl, ToneControl {
    byte[] data;
    String type;
    int state = UNREALIZED;
    int loopCount = 1;
    int level = 100;
    boolean muted;
    Vector listeners = new Vector();
    int handle;

    PlayerImpl(byte[] data, String type) {
        this.data = data;
        this.type = type;
        handle = create0(data, type);
    }
    private static native int create0(byte[] data, String type);
    private native void start0(int h, int loops);
    private native void stop0(int h);
    private native void close0(int h);
    private native void volume0(int h, int level);
    private native long time0(int h);
    private native long duration0(int h);
    private native void seq0(int h, byte[] seq);

    public void realize() throws MediaException { check(); if (state < REALIZED) state = REALIZED; }
    public void prefetch() throws MediaException { realize(); if (state < PREFETCHED) state = PREFETCHED; }
    public void start() throws MediaException {
        prefetch();
        if (state == STARTED) return;
        state = STARTED;
        start0(handle, loopCount);
        fire(PlayerListener.STARTED, new Long(0));
    }
    public void stop() throws MediaException {
        check();
        if (state == STARTED) { state = PREFETCHED; stop0(handle); fire(PlayerListener.STOPPED, new Long(getMediaTime())); }
    }
    public void deallocate() { if (state == STARTED) { try { stop(); } catch (MediaException e) {} } if (state > REALIZED) state = REALIZED; }
    public void close() {
        if (state == CLOSED) return;
        stop0(handle); close0(handle);
        state = CLOSED;
        fire(PlayerListener.CLOSED, null);
    }
    private void check() { if (state == CLOSED) throw new IllegalStateException(); }
    public long setMediaTime(long t) throws MediaException { return 0; }
    public long getMediaTime() { return time0(handle); }
    public int getState() { return state; }
    public long getDuration() { return duration0(handle); }
    public String getContentType() { return type; }
    public void setLoopCount(int c) { if (c == 0) throw new IllegalArgumentException(); loopCount = c; }
    public void addPlayerListener(PlayerListener l) { if (l != null && !listeners.contains(l)) listeners.addElement(l); }
    public void removePlayerListener(PlayerListener l) { listeners.removeElement(l); }
    public void setTimeBase(TimeBase tb) throws MediaException {}
    public TimeBase getTimeBase() { return Manager.getSystemTimeBase(); }
    public Control[] getControls() { return new Control[] { this }; }
    public Control getControl(String t) {
        if (t.endsWith("VolumeControl") || t.endsWith("ToneControl")) return this;
        return null;
    }
    public void setMute(boolean m) { muted = m; volume0(handle, m ? 0 : level); }
    public boolean isMuted() { return muted; }
    public int setLevel(int l) { level = l < 0 ? 0 : (l > 100 ? 100 : l); if (!muted) volume0(handle, level); return level; }
    public int getLevel() { return muted ? 0 : level; }
    public void setSequence(byte[] seq) { seq0(handle, seq); }

    void fire(String ev, Object d) {
        for (int i = 0; i < listeners.size(); i++) {
            try { ((PlayerListener) listeners.elementAt(i)).playerUpdate(this, ev, d); } catch (Throwable t) { t.printStackTrace(); }
        }
    }
    // called by the event thread when the sound finished
    public static void dispatchEvent(Object o, int code) {
        PlayerImpl p = (PlayerImpl) o;
        if (code == 1 && p.state == STARTED) {
            p.state = PREFETCHED;
            p.fire(PlayerListener.END_OF_MEDIA, new Long(p.getDuration()));
        }
    }
}
