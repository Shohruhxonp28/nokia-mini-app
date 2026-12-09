package javax.microedition.lcdui;
public abstract class CustomItem extends Item {
    protected static final int TRAVERSE_HORIZONTAL = 1, TRAVERSE_VERTICAL = 2, KEY_PRESS = 4, KEY_RELEASE = 8,
        KEY_REPEAT = 0x10, POINTER_PRESS = 0x20, POINTER_RELEASE = 0x40, POINTER_DRAG = 0x80, NONE = 0;
    protected CustomItem(String label) { super(label); }
    public int getGameAction(int k) { return 0; }
    protected final int getInteractionModes() { return KEY_PRESS | POINTER_PRESS; }
    protected abstract int getMinContentWidth();
    protected abstract int getMinContentHeight();
    protected abstract int getPrefContentWidth(int h);
    protected abstract int getPrefContentHeight(int w);
    protected abstract void paint(Graphics g, int w, int h);
    protected final void invalidate() { changed(); }
    protected final void repaint() { changed(); }
    protected final void repaint(int x, int y, int w, int h) { changed(); }
    protected void keyPressed(int k) {}
    protected void keyReleased(int k) {}
    protected void keyRepeated(int k) {}
    protected void pointerPressed(int x, int y) {}
    protected void pointerReleased(int x, int y) {}
    protected void pointerDragged(int x, int y) {}
    protected void sizeChanged(int w, int h) {}
    protected boolean traverse(int dir, int vw, int vh, int[] inout) { return false; }
    protected void traverseOut() {}
    protected void showNotify() {}
    protected void hideNotify() {}
}
