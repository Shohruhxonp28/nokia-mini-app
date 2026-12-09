package java.io;

public class InputStreamReader extends Reader {
    private InputStream in;
    private boolean utf8;
    public InputStreamReader(InputStream in) { this.in = in; utf8 = true; }
    public InputStreamReader(InputStream in, String enc) throws UnsupportedEncodingException {
        this.in = in;
        String e = enc.toUpperCase();
        if (e.equals("UTF-8") || e.equals("UTF8")) utf8 = true;
        else if (e.equals("ISO-8859-1") || e.equals("ISO8859_1") || e.equals("US-ASCII") || e.equals("ASCII")) utf8 = false;
        else throw new UnsupportedEncodingException(enc);
    }
    public int read() throws IOException {
        int a = in.read();
        if (a < 0) return -1;
        if (!utf8 || a < 0x80) return a;
        if ((a & 0xE0) == 0xC0) { int b = in.read(); return ((a & 0x1F) << 6) | (b & 0x3F); }
        if ((a & 0xF0) == 0xE0) { int b = in.read(), c = in.read(); return ((a & 0x0F) << 12) | ((b & 0x3F) << 6) | (c & 0x3F); }
        return '?';
    }
    public int read(char[] c, int off, int len) throws IOException {
        int i = 0;
        for (; i < len; i++) {
            int ch = read();
            if (ch < 0) return i == 0 ? -1 : i;
            c[off + i] = (char) ch;
        }
        return i;
    }
    public boolean ready() throws IOException { return in.available() > 0; }
    public void close() throws IOException { in.close(); }
}
