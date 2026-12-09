package javax.microedition.lcdui;
public class ChoiceGroup extends Item implements Choice {
    ChoiceSupport cs;
    int fit;
    public ChoiceGroup(String label, int type) { super(label); cs = new ChoiceSupport(type == IMPLICIT ? EXCLUSIVE : type); }
    public ChoiceGroup(String label, int type, String[] items, Image[] imgs) {
        this(label, type);
        for (int i = 0; i < items.length; i++) cs.append(items[i], imgs == null ? null : imgs[i]);
    }
    public int size() { return cs.size(); }
    public String getString(int i) { return cs.getString(i); }
    public Image getImage(int i) { return cs.getImage(i); }
    public int append(String s, Image img) { int r = cs.append(s, img); changed(); return r; }
    public void insert(int i, String s, Image img) { cs.insert(i, s, img); changed(); }
    public void delete(int i) { cs.delete(i); changed(); }
    public void deleteAll() { cs.deleteAll(); changed(); }
    public void set(int i, String s, Image img) { cs.set(i, s, img); changed(); }
    public boolean isSelected(int i) { return cs.isSelected(i); }
    public int getSelectedIndex() { return cs.getSelectedIndex(); }
    public int getSelectedFlags(boolean[] f) { return cs.getSelectedFlags(f); }
    public void setSelectedIndex(int i, boolean s) { cs.setSelectedIndex(i, s); changed(); }
    public void setSelectedFlags(boolean[] f) { cs.setSelectedFlags(f); changed(); }
    public void setFitPolicy(int p) { fit = p; }
    public int getFitPolicy() { return fit; }
    public void setFont(int i, Font f) {}
    public Font getFont(int i) { return Font.getDefaultFont(); }
    void stateFromUI(int a, int b) {
        if (cs.type == MULTIPLE) cs.setSelectedIndex(a, !cs.isSelected(a)); else cs.setSelectedIndex(a, true);
    }
}
