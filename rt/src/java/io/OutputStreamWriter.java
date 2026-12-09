package java.io;

public class OutputStreamWriter extends Writer {
    private OutputStream out;
    private boolean utf8;
    public OutputStreamWriter(OutputStream out) { this.out = out; utf8 = true; }
    public OutputStreamWriter(OutputStream out, String enc) throws UnsupportedEncodingException {
        this.out = out;
        String e = enc.toUpperCase();
        utf8 = e.equals("UTF-8") || e.equals("UTF8");
    }
    public void write(char[] c, int off, int len) throws IOException {
        for (int i = 0; i < len; i++) {
            int ch = c[off + i];
            if (!utf8 || ch < 0x80) out.write(ch);
            else if (ch < 0x800) { out.write(0xC0 | (ch >> 6)); out.write(0x80 | (ch & 0x3F)); }
            else { out.write(0xE0 | (ch >> 12)); out.write(0x80 | ((ch >> 6) & 0x3F)); out.write(0x80 | (ch & 0x3F)); }
        }
    }
    public void flush() throws IOException { out.flush(); }
    public void close() throws IOException { out.close(); }
}
