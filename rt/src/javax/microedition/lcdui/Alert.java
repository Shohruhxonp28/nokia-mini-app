package javax.microedition.lcdui;

public class Alert extends Screen {
    public static final int FOREVER = -2;
    public static final Command DISMISS_COMMAND = new Command("OK", Command.OK, 0);
    String text;
    Image image;
    AlertType type;
    int timeout = 2000;
    Displayable next;
    Gauge indicator;
    public Alert(String title) { this(title, null, null, null); }
    public Alert(String title, String text, Image img, AlertType type) { this.title = title; this.text = text; this.image = img; this.type = type; }
    public int getDefaultTimeout() { return 2000; }
    public int getTimeout() { return timeout; }
    public void setTimeout(int t) { timeout = t; }
    public AlertType getType() { return type; }
    public void setType(AlertType t) { type = t; }
    public String getString() { return text; }
    public void setString(String s) { text = s; Display.screenChanged(this); }
    public Image getImage() { return image; }
    public void setImage(Image i) { image = i; Display.screenChanged(this); }
    public void setIndicator(Gauge g) { indicator = g; }
    public Gauge getIndicator() { return indicator; }
    public void addCommand(Command c) { super.addCommand(c); }
    void shown() { if (timeout != FOREVER && commands.size() == 0) timer0(this, timeout); }
    void timeout() { dismiss(); }
    void dismiss() {
        Displayable n = next;
        next = null;
        if (n == null || n == this) return;
        if (listener != null && commands.size() == 0) { listener.commandAction(DISMISS_COMMAND, this); return; }
        Display.getDisplay(null).setCurrent(n);
    }
    private static native void timer0(Alert a, int ms);
}
