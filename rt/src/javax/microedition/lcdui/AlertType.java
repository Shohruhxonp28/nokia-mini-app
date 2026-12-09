package javax.microedition.lcdui;
public class AlertType {
    public static final AlertType INFO = new AlertType(1), WARNING = new AlertType(2), ERROR = new AlertType(3),
        ALARM = new AlertType(4), CONFIRMATION = new AlertType(5);
    int kind;
    protected AlertType() {}
    AlertType(int k) { kind = k; }
    public boolean playSound(Display d) { return true; }
}
