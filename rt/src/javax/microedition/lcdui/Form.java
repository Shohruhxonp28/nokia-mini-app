package javax.microedition.lcdui;

import java.util.Vector;

public class Form extends Screen {
    Vector items = new Vector();
    ItemStateListener itemStateListener;
    public Form(String title) { this.title = title; }
    public Form(String title, Item[] its) { this(title); if (its != null) for (int i = 0; i < its.length; i++) append(its[i]); }
    public int append(Item item) {
        if (item.owner != null) throw new IllegalStateException();
        item.owner = this;
        items.addElement(item);
        Display.screenChanged(this);
        return items.size() - 1;
    }
    public int append(String s) { return append(new StringItem(null, s)); }
    public int append(Image img) { return append(new ImageItem(null, img, ImageItem.LAYOUT_DEFAULT, null)); }
    public void insert(int i, Item item) {
        if (item.owner != null) throw new IllegalStateException();
        item.owner = this; items.insertElementAt(item, i); Display.screenChanged(this);
    }
    public void delete(int i) { ((Item) items.elementAt(i)).owner = null; items.removeElementAt(i); Display.screenChanged(this); }
    public void deleteAll() { for (int i = 0; i < items.size(); i++) ((Item) items.elementAt(i)).owner = null; items.removeAllElements(); Display.screenChanged(this); }
    public void set(int i, Item item) { ((Item) items.elementAt(i)).owner = null; item.owner = this; items.setElementAt(item, i); Display.screenChanged(this); }
    public Item get(int i) { return (Item) items.elementAt(i); }
    public int size() { return items.size(); }
    public void setItemStateListener(ItemStateListener l) { itemStateListener = l; }
}
