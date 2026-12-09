package javax.microedition.lcdui;
public class TextField extends Item {
    public static final int ANY = 0, EMAILADDR = 1, NUMERIC = 2, PHONENUMBER = 3, URL = 4, DECIMAL = 5,
        PASSWORD = 0x10000, UNEDITABLE = 0x20000, SENSITIVE = 0x40000, NON_PREDICTIVE = 0x80000,
        INITIAL_CAPS_WORD = 0x100000, INITIAL_CAPS_SENTENCE = 0x200000, CONSTRAINT_MASK = 0xFFFF;
    String text;
    int maxSize, constraints;
    public TextField(String label, String text, int maxSize, int constraints) {
        super(label); this.text = text == null ? "" : text; this.maxSize = maxSize; this.constraints = constraints;
    }
    public String getString() { return text; }
    public void setString(String s) { text = s == null ? "" : s; changed(); }
    public int getChars(char[] d) { text.getChars(0, text.length(), d, 0); return text.length(); }
    public void setChars(char[] d, int off, int len) { setString(d == null ? "" : new String(d, off, len)); }
    public void insert(String s, int pos) { text = text.substring(0, pos) + s + text.substring(pos); changed(); }
    public void insert(char[] d, int off, int len, int pos) { insert(new String(d, off, len), pos); }
    public void delete(int off, int len) { text = text.substring(0, off) + text.substring(off + len); changed(); }
    public int getMaxSize() { return maxSize; }
    public int setMaxSize(int m) { maxSize = m; return m; }
    public int size() { return text.length(); }
    public int getCaretPosition() { return text.length(); }
    public void setConstraints(int c) { constraints = c; }
    public int getConstraints() { return constraints; }
    public void setInitialInputMode(String m) {}
    void stateFromUI(int a, int b) { text = TextBox.uiText(); }
}
