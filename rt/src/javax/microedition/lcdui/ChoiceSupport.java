package javax.microedition.lcdui;

import java.util.Vector;

final class ChoiceSupport {
    int type;
    Vector strings = new Vector();
    Vector images = new Vector();
    Vector selected = new Vector();
    int selectedIndex = -1;
    ChoiceSupport(int type) { this.type = type; }
    int size() { return strings.size(); }
    void check(int i) { if (i < 0 || i >= strings.size()) throw new IndexOutOfBoundsException(); }
    int append(String s, Image img) { insert(strings.size(), s, img); return strings.size() - 1; }
    void insert(int i, String s, Image img) {
        if (s == null) throw new NullPointerException();
        if (i < 0 || i > strings.size()) throw new IndexOutOfBoundsException();
        strings.insertElementAt(s, i);
        images.insertElementAt(img == null ? (Object) "" : img, i);
        selected.insertElementAt(Boolean.FALSE, i);
        if (selectedIndex >= i) selectedIndex++;
        if (selectedIndex < 0 && type != Choice.MULTIPLE) { selectedIndex = 0; selected.setElementAt(Boolean.TRUE, 0); }
    }
    void delete(int i) {
        check(i);
        strings.removeElementAt(i); images.removeElementAt(i); selected.removeElementAt(i);
        if (selectedIndex == i) selectedIndex = strings.size() > 0 ? Math.min(i, strings.size() - 1) : -1;
        else if (selectedIndex > i) selectedIndex--;
        if (type != Choice.MULTIPLE && selectedIndex >= 0) selected.setElementAt(Boolean.TRUE, selectedIndex);
    }
    void deleteAll() { strings.removeAllElements(); images.removeAllElements(); selected.removeAllElements(); selectedIndex = -1; }
    void set(int i, String s, Image img) { check(i); strings.setElementAt(s, i); images.setElementAt(img == null ? (Object) "" : img, i); }
    String getString(int i) { check(i); return (String) strings.elementAt(i); }
    Image getImage(int i) { check(i); Object o = images.elementAt(i); return o instanceof Image ? (Image) o : null; }
    boolean isSelected(int i) { check(i); return type == Choice.MULTIPLE ? ((Boolean) selected.elementAt(i)).booleanValue() : i == selectedIndex; }
    int getSelectedIndex() { return type == Choice.MULTIPLE ? -1 : selectedIndex; }
    int getSelectedFlags(boolean[] f) {
        int n = 0;
        for (int i = 0; i < f.length; i++) { f[i] = i < size() && isSelected(i); if (f[i]) n++; }
        return n;
    }
    void setSelectedIndex(int i, boolean sel) {
        check(i);
        if (type == Choice.MULTIPLE) selected.setElementAt(sel ? Boolean.TRUE : Boolean.FALSE, i);
        else if (sel) selectedIndex = i;
    }
    void setSelectedFlags(boolean[] f) {
        for (int i = 0; i < size() && i < f.length; i++) {
            if (type == Choice.MULTIPLE) selected.setElementAt(f[i] ? Boolean.TRUE : Boolean.FALSE, i);
            else if (f[i]) { selectedIndex = i; break; }
        }
    }
}
