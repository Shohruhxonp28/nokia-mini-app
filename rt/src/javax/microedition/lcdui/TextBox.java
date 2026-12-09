package javax.microedition.lcdui;
public class TextBox extends Screen {
    String text;
    int maxSize, constraints;
    public TextBox(String title, String text, int maxSize, int constraints) {
        this.title = title; this.text = text == null ? "" : text; this.maxSize = maxSize; this.constraints = constraints;
    }
    public String getString() { syncFromUI(); return text; }
    public void setString(String s) { text = s == null ? "" : s; Display.screenChanged(this); }
    public int getChars(char[] d) { String t = getString(); t.getChars(0, t.length(), d, 0); return t.length(); }
    public void setChars(char[] d, int off, int len) { setString(d == null ? "" : new String(d, off, len)); }
    public void insert(String s, int pos) { String t = getString(); setString(t.substring(0, pos) + s + t.substring(pos)); }
    public void insert(char[] d, int off, int len, int pos) { insert(new String(d, off, len), pos); }
    public void delete(int off, int len) { String t = getString(); setString(t.substring(0, off) + t.substring(off + len)); }
    public int getMaxSize() { return maxSize; }
    public int setMaxSize(int m) { maxSize = m; return m; }
    public int size() { return getString().length(); }
    public int getCaretPosition() { return size(); }
    public void setConstraints(int c) { constraints = c; }
    public int getConstraints() { return constraints; }
    public void setInitialInputMode(String m) {}
    void syncFromUI() { String s = uiTextFor(this); if (s != null) text = s; }
    static native String uiText();
    static native String uiTextFor(Object o);
}
