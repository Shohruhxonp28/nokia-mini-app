package java.io;

public class PrintStream extends OutputStream {
    private boolean err;
    private OutputStream out;
    private boolean error;
    public PrintStream(OutputStream out) { this.out = out; }
    public PrintStream(boolean err) { this.err = err; }
    private native void print0(String s, boolean err);
    public void write(int b) { if (out != null) { try { out.write(b); } catch (IOException e) { error = true; } } else print0(String.valueOf((char) b), err); }
    public void flush() {}
    public void close() {}
    public boolean checkError() { return error; }
    public void print(String s) { if (s == null) s = "null"; if (out != null) { byte[] b = s.getBytes(); try { out.write(b, 0, b.length); } catch (IOException e) { error = true; } } else print0(s, err); }
    public void print(Object o) { print(String.valueOf(o)); }
    public void print(char[] c) { print(new String(c)); }
    public void print(char c) { print(String.valueOf(c)); }
    public void print(int i) { print(String.valueOf(i)); }
    public void print(long l) { print(String.valueOf(l)); }
    public void print(float f) { print(String.valueOf(f)); }
    public void print(double d) { print(String.valueOf(d)); }
    public void print(boolean b) { print(b ? "true" : "false"); }
    public void println() { print("\n"); }
    public void println(String s) { print(s + "\n"); }
    public void println(Object o) { println(String.valueOf(o)); }
    public void println(char[] c) { println(new String(c)); }
    public void println(char c) { println(String.valueOf(c)); }
    public void println(int i) { println(String.valueOf(i)); }
    public void println(long l) { println(String.valueOf(l)); }
    public void println(float f) { println(String.valueOf(f)); }
    public void println(double d) { println(String.valueOf(d)); }
    public void println(boolean b) { println(b ? "true" : "false"); }
}
