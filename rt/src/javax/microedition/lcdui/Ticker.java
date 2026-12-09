package javax.microedition.lcdui;
public class Ticker {
    String text;
    public Ticker(String s) { if (s == null) throw new NullPointerException(); text = s; }
    public String getString() { return text; }
    public void setString(String s) { if (s == null) throw new NullPointerException(); text = s; }
}
