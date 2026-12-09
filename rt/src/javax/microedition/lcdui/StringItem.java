package javax.microedition.lcdui;
public class StringItem extends Item {
    String text;
    int appearance;
    Font font;
    public StringItem(String label, String text) { this(label, text, PLAIN); }
    public StringItem(String label, String text, int appearance) { super(label); this.text = text; this.appearance = appearance; }
    public String getText() { return text; }
    public void setText(String t) { text = t; changed(); }
    public int getAppearanceMode() { return appearance; }
    public void setFont(Font f) { font = f; }
    public Font getFont() { return font == null ? Font.getDefaultFont() : font; }
}
