package java.util;

public abstract class Calendar {
    public static final int ERA = 0, YEAR = 1, MONTH = 2, WEEK_OF_YEAR = 3, WEEK_OF_MONTH = 4, DATE = 5, DAY_OF_MONTH = 5,
        DAY_OF_YEAR = 6, DAY_OF_WEEK = 7, DAY_OF_WEEK_IN_MONTH = 8, AM_PM = 9, HOUR = 10, HOUR_OF_DAY = 11, MINUTE = 12,
        SECOND = 13, MILLISECOND = 14, ZONE_OFFSET = 15, DST_OFFSET = 16;
    public static final int SUNDAY = 1, MONDAY = 2, TUESDAY = 3, WEDNESDAY = 4, THURSDAY = 5, FRIDAY = 6, SATURDAY = 7;
    public static final int JANUARY = 0, FEBRUARY = 1, MARCH = 2, APRIL = 3, MAY = 4, JUNE = 5, JULY = 6, AUGUST = 7,
        SEPTEMBER = 8, OCTOBER = 9, NOVEMBER = 10, DECEMBER = 11;
    public static final int AM = 0, PM = 1;
    protected int[] fields = new int[17];
    protected boolean[] isSet = new boolean[17];
    protected long time;
    private TimeZone zone;
    protected Calendar() { zone = TimeZone.getDefault(); setTimeInMillis(System.currentTimeMillis()); }
    public static synchronized Calendar getInstance() { return new Greg(); }
    public static synchronized Calendar getInstance(TimeZone z) { Calendar c = new Greg(); c.setTimeZone(z); return c; }
    public final Date getTime() { return new Date(getTimeInMillis()); }
    public final void setTime(Date d) { setTimeInMillis(d.getTime()); }
    protected long getTimeInMillis() { return time; }
    protected void setTimeInMillis(long t) { time = t; computeFields(); }
    public final int get(int f) { return fields[f]; }
    public final void set(int f, int v) { fields[f] = v; computeTime(); computeFields(); }
    public void setTimeZone(TimeZone z) { zone = z; computeFields(); }
    public TimeZone getTimeZone() { return zone; }
    protected abstract void computeFields();
    protected abstract void computeTime();
    public boolean equals(Object o) { return o instanceof Calendar && ((Calendar) o).time == time; }
    public boolean before(Object o) { return o instanceof Calendar && time < ((Calendar) o).time; }
    public boolean after(Object o) { return o instanceof Calendar && time > ((Calendar) o).time; }
    static class Greg extends Calendar {
        protected void computeFields() { fields0(time, getTimeZone() == null ? 0 : getTimeZone().getRawOffset(), fields); }
        protected void computeTime() { time = time0(fields, getTimeZone() == null ? 0 : getTimeZone().getRawOffset()); }
    }
    static native void fields0(long t, int off, int[] f);
    static native long time0(int[] f, int off);
}
