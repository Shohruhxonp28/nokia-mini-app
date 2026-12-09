package com.nokia.mid.ui;

public class DeviceControl {
    private DeviceControl() {}
    public static void setLights(int num, int level) {}
    public static void flashLights(long duration) {}
    public static void startVibra(int freq, long duration) { vibra0((int) duration); }
    public static void stopVibra() { vibra0(0); }
    private static native void vibra0(int ms);
}
