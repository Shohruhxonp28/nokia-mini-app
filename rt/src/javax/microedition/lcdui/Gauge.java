package javax.microedition.lcdui;
public class Gauge extends Item {
    public static final int INDEFINITE = -1, CONTINUOUS_IDLE = 0, INCREMENTAL_IDLE = 1, CONTINUOUS_RUNNING = 2, INCREMENTAL_UPDATING = 3;
    boolean interactive;
    int max, value;
    public Gauge(String label, boolean interactive, int max, int value) { super(label); this.interactive = interactive; this.max = max; this.value = value; }
    public void setValue(int v) { value = v; changed(); }
    public int getValue() { return value; }
    public void setMaxValue(int m) { max = m; changed(); }
    public int getMaxValue() { return max; }
    public boolean isInteractive() { return interactive; }
    void stateFromUI(int a, int b) { value = a; }
}
