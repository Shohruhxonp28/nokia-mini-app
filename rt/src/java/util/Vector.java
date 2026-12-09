package java.util;

public class Vector {
    protected Object[] elementData;
    protected int elementCount;
    protected int capacityIncrement;

    public Vector(int initialCapacity, int capacityIncrement) {
        if (initialCapacity < 0) throw new IllegalArgumentException();
        elementData = new Object[initialCapacity];
        this.capacityIncrement = capacityIncrement;
    }
    public Vector(int initialCapacity) { this(initialCapacity, 0); }
    public Vector() { this(10, 0); }

    public synchronized void copyInto(Object[] a) { System.arraycopy(elementData, 0, a, 0, elementCount); }
    public synchronized void trimToSize() {
        if (elementCount < elementData.length) { Object[] n = new Object[elementCount]; System.arraycopy(elementData, 0, n, 0, elementCount); elementData = n; }
    }
    public synchronized void ensureCapacity(int min) {
        if (min > elementData.length) {
            int n = capacityIncrement > 0 ? elementData.length + capacityIncrement : elementData.length * 2;
            if (n < min) n = min;
            Object[] a = new Object[n];
            System.arraycopy(elementData, 0, a, 0, elementCount);
            elementData = a;
        }
    }
    public synchronized void setSize(int n) {
        if (n > elementCount) ensureCapacity(n);
        else for (int i = n; i < elementCount; i++) elementData[i] = null;
        elementCount = n;
    }
    public int capacity() { return elementData.length; }
    public int size() { return elementCount; }
    public boolean isEmpty() { return elementCount == 0; }
    public synchronized Enumeration elements() {
        return new Enumeration() {
            int i = 0;
            public boolean hasMoreElements() { return i < elementCount; }
            public Object nextElement() {
                synchronized (Vector.this) {
                    if (i < elementCount) return elementData[i++];
                }
                throw new NoSuchElementException("Vector Enumeration");
            }
        };
    }
    public boolean contains(Object o) { return indexOf(o, 0) >= 0; }
    public int indexOf(Object o) { return indexOf(o, 0); }
    public synchronized int indexOf(Object o, int index) {
        for (int i = index; i < elementCount; i++) {
            if (o == null ? elementData[i] == null : o.equals(elementData[i])) return i;
        }
        return -1;
    }
    public int lastIndexOf(Object o) { return lastIndexOf(o, elementCount - 1); }
    public synchronized int lastIndexOf(Object o, int index) {
        if (index >= elementCount) throw new IndexOutOfBoundsException(index + " >= " + elementCount);
        for (int i = index; i >= 0; i--) {
            if (o == null ? elementData[i] == null : o.equals(elementData[i])) return i;
        }
        return -1;
    }
    public synchronized Object elementAt(int index) {
        if (index >= elementCount || index < 0) throw new ArrayIndexOutOfBoundsException(index + " >= " + elementCount);
        return elementData[index];
    }
    public Object get(int index) { return elementAt(index); }
    public synchronized Object firstElement() {
        if (elementCount == 0) throw new NoSuchElementException();
        return elementData[0];
    }
    public synchronized Object lastElement() {
        if (elementCount == 0) throw new NoSuchElementException();
        return elementData[elementCount - 1];
    }
    public synchronized void setElementAt(Object obj, int index) {
        if (index >= elementCount || index < 0) throw new ArrayIndexOutOfBoundsException(index + " >= " + elementCount);
        elementData[index] = obj;
    }
    public synchronized Object set(int index, Object obj) { Object o = elementAt(index); elementData[index] = obj; return o; }
    public synchronized void removeElementAt(int index) {
        if (index >= elementCount || index < 0) throw new ArrayIndexOutOfBoundsException(index + " >= " + elementCount);
        int j = elementCount - index - 1;
        if (j > 0) System.arraycopy(elementData, index + 1, elementData, index, j);
        elementCount--;
        elementData[elementCount] = null;
    }
    public synchronized Object remove(int index) { Object o = elementAt(index); removeElementAt(index); return o; }
    public synchronized void insertElementAt(Object obj, int index) {
        if (index > elementCount || index < 0) throw new ArrayIndexOutOfBoundsException(index + " > " + elementCount);
        ensureCapacity(elementCount + 1);
        System.arraycopy(elementData, index, elementData, index + 1, elementCount - index);
        elementData[index] = obj;
        elementCount++;
    }
    public synchronized void addElement(Object obj) {
        ensureCapacity(elementCount + 1);
        elementData[elementCount++] = obj;
    }
    public boolean add(Object obj) { addElement(obj); return true; }
    public synchronized boolean removeElement(Object obj) {
        int i = indexOf(obj);
        if (i >= 0) { removeElementAt(i); return true; }
        return false;
    }
    public boolean remove(Object obj) { return removeElement(obj); }
    public synchronized void removeAllElements() {
        for (int i = 0; i < elementCount; i++) elementData[i] = null;
        elementCount = 0;
    }
    public void clear() { removeAllElements(); }
    public synchronized String toString() {
        StringBuffer sb = new StringBuffer("[");
        for (int i = 0; i < elementCount; i++) { if (i > 0) sb.append(", "); sb.append(String.valueOf(elementData[i])); }
        return sb.append("]").toString();
    }
}
