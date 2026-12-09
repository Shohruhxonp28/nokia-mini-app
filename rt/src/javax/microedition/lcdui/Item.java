package javax.microedition.lcdui;

import java.util.Vector;

public abstract class Item {
    public static final int LAYOUT_DEFAULT = 0, LAYOUT_LEFT = 1, LAYOUT_RIGHT = 2, LAYOUT_CENTER = 3, LAYOUT_TOP = 0x10,
        LAYOUT_BOTTOM = 0x20, LAYOUT_VCENTER = 0x30, LAYOUT_NEWLINE_BEFORE = 0x100, LAYOUT_NEWLINE_AFTER = 0x200,
        LAYOUT_SHRINK = 0x400, LAYOUT_EXPAND = 0x800, LAYOUT_VSHRINK = 0x1000, LAYOUT_VEXPAND = 0x2000, LAYOUT_2 = 0x4000;
    public static final int PLAIN = 0, HYPERLINK = 1, BUTTON = 2;
    String label;
    int layout;
    Screen owner;
    Vector commands = new Vector();
    Command defaultCommand;
    ItemCommandListener itemListener;
    int prefW = -1, prefH = -1;
    Item(String label) { this.label = label; }
    public String getLabel() { return label; }
    public void setLabel(String l) { label = l; changed(); }
    public int getLayout() { return layout; }
    public void setLayout(int l) { layout = l; }
    public void addCommand(Command c) { if (!commands.contains(c)) commands.addElement(c); changed(); }
    public void removeCommand(Command c) { commands.removeElement(c); if (c == defaultCommand) defaultCommand = null; changed(); }
    public void setItemCommandListener(ItemCommandListener l) { itemListener = l; }
    public void setDefaultCommand(Command c) { defaultCommand = c; if (c != null) addCommand(c); }
    public int getPreferredWidth() { return prefW < 0 ? 100 : prefW; }
    public int getPreferredHeight() { return prefH < 0 ? 20 : prefH; }
    public int getMinimumWidth() { return 10; }
    public int getMinimumHeight() { return 10; }
    public void setPreferredSize(int w, int h) { prefW = w; prefH = h; }
    public void notifyStateChanged() {
        if (owner instanceof Form && ((Form) owner).itemStateListener != null) ((Form) owner).itemStateListener.itemStateChanged(this);
    }
    void changed() { if (owner != null) Display.screenChanged(owner); }
    void stateFromUI(int a, int b) {}
}
