package java.util;

public abstract class TimerTask implements Runnable {
    boolean cancelled;
    long nextTime;
    long period;
    boolean fixedRate;
    boolean scheduled;
    protected TimerTask() {}
    public abstract void run();
    public boolean cancel() { boolean r = scheduled && !cancelled; cancelled = true; return r; }
    public long scheduledExecutionTime() { return nextTime - period; }
}
