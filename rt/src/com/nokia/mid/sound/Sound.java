package com.nokia.mid.sound;

import javax.microedition.media.Manager;
import javax.microedition.media.Player;

public class Sound {
    public static final int FORMAT_TONE = 1, FORMAT_WAV = 5, SOUND_PLAYING = 0, SOUND_STOPPED = 1, SOUND_UNINITIALIZED = 3;
    private Player player;
    private int state = SOUND_UNINITIALIZED;
    private int gain = 255;
    private SoundListener listener;
    public Sound(byte[] data, int type) { init(data, type); }
    public Sound(int freq, long duration) { init(freq, duration); }
    public void init(byte[] data, int type) {
        release();
        try {
            player = Manager.createPlayer(new java.io.ByteArrayInputStream(data), type == FORMAT_TONE ? "audio/x-nokia-ott" : "audio/x-wav");
            state = SOUND_STOPPED;
        } catch (Exception e) { player = null; }
    }
    public void init(int freq, long duration) {
        release();
        byte[] d = new byte[12];
        d[0] = 'T'; d[1] = 'O'; d[2] = 'N'; d[3] = 'E';
        d[4] = (byte) (freq >> 24); d[5] = (byte) (freq >> 16); d[6] = (byte) (freq >> 8); d[7] = (byte) freq;
        int dur = (int) duration;
        d[8] = (byte) (dur >> 24); d[9] = (byte) (dur >> 16); d[10] = (byte) (dur >> 8); d[11] = (byte) dur;
        try { player = Manager.createPlayer(new java.io.ByteArrayInputStream(d), "audio/x-freq-tone"); state = SOUND_STOPPED; } catch (Exception e) {}
    }
    public static int getConcurrentSoundCount(int type) { return 1; }
    public static int[] getSupportedFormats() { return new int[] { FORMAT_TONE, FORMAT_WAV }; }
    public int getState() { return state; }
    public int getGain() { return gain; }
    public void setGain(int g) { gain = g; }
    public void play(int loop) {
        if (player == null) return;
        try { player.stop(); player.setLoopCount(loop == 0 ? -1 : loop); player.start(); state = SOUND_PLAYING; } catch (Exception e) {}
        if (listener != null) listener.soundStateChanged(this, SOUND_PLAYING);
    }
    public void resume() { play(1); }
    public void stop() {
        if (player == null) return;
        try { player.stop(); } catch (Exception e) {}
        state = SOUND_STOPPED;
        if (listener != null) listener.soundStateChanged(this, SOUND_STOPPED);
    }
    public void release() { if (player != null) player.close(); player = null; state = SOUND_UNINITIALIZED; }
    public void setSoundListener(SoundListener l) { listener = l; }
}
