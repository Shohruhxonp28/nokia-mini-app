package javax.microedition.media;

import java.io.IOException;
import java.io.InputStream;

public final class Manager {
    public static final String TONE_DEVICE_LOCATOR = "device://tone";
    public static final String MIDI_DEVICE_LOCATOR = "device://midi";
    private Manager() {}
    public static String[] getSupportedContentTypes(String p) { return new String[] { "audio/midi", "audio/x-wav", "audio/mpeg", "audio/x-tone-seq", "audio/amr" }; }
    public static String[] getSupportedProtocols(String c) { return new String[] { "device", "resource" }; }
    public static Player createPlayer(String locator) throws IOException, MediaException {
        if (locator == null) throw new IllegalArgumentException();
        if (locator.startsWith("device://")) return new PlayerImpl(null, locator.equals(TONE_DEVICE_LOCATOR) ? "audio/x-tone-seq" : "audio/midi");
        if (locator.startsWith("resource:")) {
            String n = locator.substring(9);
            InputStream in = Manager.class.getResourceAsStream(n.startsWith("/") ? n : "/" + n);
            if (in == null) throw new MediaException("Resource not found: " + n);
            return createPlayer(in, null);
        }
        throw new MediaException("Unsupported locator: " + locator);
    }
    public static Player createPlayer(InputStream in, String type) throws IOException, MediaException {
        if (in == null) throw new IllegalArgumentException();
        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream(4096);
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf, 0, buf.length)) > 0) bo.write(buf, 0, n);
        return new PlayerImpl(bo.toByteArray(), type);
    }
    public static native void playTone(int note, int duration, int volume) throws MediaException;
    public static TimeBase getSystemTimeBase() { return new TimeBase() { public long getTime() { return System.currentTimeMillis() * 1000; } }; }
}
