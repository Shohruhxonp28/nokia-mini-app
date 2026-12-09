package javax.microedition.lcdui;
import java.util.Date;
import java.util.TimeZone;
public class DateField extends Item {
    public static final int DATE = 1, TIME = 2, DATE_TIME = 3;
    Date date; int mode;
    public DateField(String label, int mode) { this(label, mode, null); }
    public DateField(String label, int mode, TimeZone tz) { super(label); this.mode = mode; }
    public Date getDate() { return date; }
    public void setDate(Date d) { date = d; changed(); }
    public int getInputMode() { return mode; }
    public void setInputMode(int m) { mode = m; }
}
