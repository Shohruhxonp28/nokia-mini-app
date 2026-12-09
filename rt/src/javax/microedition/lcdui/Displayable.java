package javax.microedition.lcdui;

import java.util.Vector;

public abstract class Displayable {
    String title;
    Ticker ticker;
    Vector commands = new Vector();
    CommandListener listener;
    Displayable() {}
    public String getTitle() { return title; }
    public void setTitle(String t) { title = t; Display.screenChanged(this); }
    public Ticker getTicker() { return ticker; }
    public void setTicker(Ticker t) { ticker = t; Display.screenChanged(this); }
    public boolean isShown() { return Display.current == this; }
    public void addCommand(Command c) {
        if (c == null) throw new NullPointerException();
        if (!commands.contains(c)) {
            int i = 0;
            while (i < commands.size() && ((Command) commands.elementAt(i)).getPriority() <= c.getPriority()) i++;
            commands.insertElementAt(c, i);
            Display.commandsChanged(this);
        }
    }
    public void removeCommand(Command c) { if (commands.removeElement(c)) Display.commandsChanged(this); }
    public void setCommandListener(CommandListener l) { listener = l; }
    public int getWidth() { return Display.screenWidth(); }
    public int getHeight() { return Display.screenHeight(); }
    protected void sizeChanged(int w, int h) {}
}
