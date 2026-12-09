package b;
/** Same workload, but frame pacing by busy-waiting with Thread.yield() like many games do. */
public class BusyMIDlet extends BenchMIDlet { boolean busy() { return true; } }
