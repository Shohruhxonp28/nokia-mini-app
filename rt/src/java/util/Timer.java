package java.util;

public class Timer {
    private final Vector queue = new Vector();
    private boolean cancelled;
    private Thread thread;

    public Timer() {
        thread = new Thread(new Runnable() { public void run() { loop(); } }, "Timer");
        thread.start();
    }
    private void add(TimerTask t, long delay, long period, boolean fixed) {
        if (delay < 0) throw new IllegalArgumentException("Negative delay");
        synchronized (queue) {
            if (cancelled) throw new IllegalStateException("Timer cancelled");
            if (t.scheduled) throw new IllegalStateException("Task already scheduled");
            t.scheduled = true;
            t.nextTime = System.currentTimeMillis() + delay;
            t.period = period;
            t.fixedRate = fixed;
            queue.addElement(t);
            queue.notifyAll();
        }
    }
    public void schedule(TimerTask t, long delay) { add(t, delay, 0, false); }
    public void schedule(TimerTask t, Date d) { add(t, Math.max(0, d.getTime() - System.currentTimeMillis()), 0, false); }
    public void schedule(TimerTask t, long delay, long period) { if (period <= 0) throw new IllegalArgumentException(); add(t, delay, period, false); }
    public void schedule(TimerTask t, Date d, long period) { add(t, Math.max(0, d.getTime() - System.currentTimeMillis()), period, false); }
    public void scheduleAtFixedRate(TimerTask t, long delay, long period) { if (period <= 0) throw new IllegalArgumentException(); add(t, delay, period, true); }
    public void scheduleAtFixedRate(TimerTask t, Date d, long period) { add(t, Math.max(0, d.getTime() - System.currentTimeMillis()), period, true); }
    public void cancel() { synchronized (queue) { cancelled = true; queue.removeAllElements(); queue.notifyAll(); } }

    private void loop() {
        while (true) {
            TimerTask task = null;
            synchronized (queue) {
                if (cancelled) return;
                long now = System.currentTimeMillis();
                long wait = -1;
                for (int i = 0; i < queue.size(); i++) {
                    TimerTask t = (TimerTask) queue.elementAt(i);
                    if (t.cancelled) { queue.removeElementAt(i); i--; continue; }
                    long d = t.nextTime - now;
                    if (d <= 0) { task = t; break; }
                    if (wait < 0 || d < wait) wait = d;
                }
                if (task == null) {
                    try { queue.wait(wait < 0 ? 0 : wait); } catch (InterruptedException e) {}
                    continue;
                }
                if (task.period > 0) {
                    task.nextTime = task.fixedRate ? task.nextTime + task.period : now + task.period;
                } else {
                    queue.removeElement(task);
                }
            }
            try { task.run(); } catch (Throwable e) { e.printStackTrace(); }
        }
    }
}
