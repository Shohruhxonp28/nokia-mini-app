package javax.microedition.lcdui;

public class List extends Screen implements Choice {
    public static final Command SELECT_COMMAND = new Command("", Command.SCREEN, 0);
    ChoiceSupport cs;
    Command selectCommand = SELECT_COMMAND;
    int fit;
    public List(String title, int type) { this.title = title; cs = new ChoiceSupport(type); }
    public List(String title, int type, String[] items, Image[] imgs) {
        this(title, type);
        for (int i = 0; i < items.length; i++) cs.append(items[i], imgs == null ? null : imgs[i]);
    }
    public int size() { return cs.size(); }
    public String getString(int i) { return cs.getString(i); }
    public Image getImage(int i) { return cs.getImage(i); }
    public int append(String s, Image img) { int r = cs.append(s, img); Display.screenChanged(this); return r; }
    public void insert(int i, String s, Image img) { cs.insert(i, s, img); Display.screenChanged(this); }
    public void delete(int i) { cs.delete(i); Display.screenChanged(this); }
    public void deleteAll() { cs.deleteAll(); Display.screenChanged(this); }
    public void set(int i, String s, Image img) { cs.set(i, s, img); Display.screenChanged(this); }
    public boolean isSelected(int i) { return cs.isSelected(i); }
    public int getSelectedIndex() { return cs.getSelectedIndex(); }
    public int getSelectedFlags(boolean[] f) { return cs.getSelectedFlags(f); }
    public void setSelectedIndex(int i, boolean s) { cs.setSelectedIndex(i, s); Display.screenChanged(this); }
    public void setSelectedFlags(boolean[] f) { cs.setSelectedFlags(f); Display.screenChanged(this); }
    public void setSelectCommand(Command c) { selectCommand = c == null ? SELECT_COMMAND : c; }
    public void removeCommand(Command c) { if (c == selectCommand) selectCommand = SELECT_COMMAND; super.removeCommand(c); }
    public void setFitPolicy(int p) { fit = p; }
    public int getFitPolicy() { return fit; }
    public void setFont(int i, Font f) {}
    public Font getFont(int i) { return Font.getDefaultFont(); }
    void selectFromUI(int i) {
        if (i < 0 || i >= cs.size()) return;
        if (cs.type == MULTIPLE) cs.setSelectedIndex(i, !cs.isSelected(i));
        else cs.setSelectedIndex(i, true);
        Display.screenChanged(this);
        if (cs.type == IMPLICIT && listener != null && selectCommand != null) listener.commandAction(selectCommand, this);
    }
}
