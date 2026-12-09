package javax.microedition.rms;

import java.util.Vector;

public class RecordStore {
    public static final int AUTHMODE_PRIVATE = 0, AUTHMODE_ANY = 1;
    String name;
    int openCount;
    Vector listeners = new Vector();
    private static Vector open = new Vector();

    private RecordStore(String name) { this.name = name; }

    public static synchronized RecordStore openRecordStore(String name, boolean create) throws RecordStoreException {
        if (name == null || name.length() == 0 || name.length() > 32) throw new IllegalArgumentException();
        for (int i = 0; i < open.size(); i++) {
            RecordStore rs = (RecordStore) open.elementAt(i);
            if (rs.name.equals(name)) { rs.openCount++; return rs; }
        }
        if (!exists0(name)) {
            if (!create) throw new RecordStoreNotFoundException(name);
            create0(name);
        }
        RecordStore rs = new RecordStore(name);
        rs.openCount = 1;
        open.addElement(rs);
        return rs;
    }
    public static RecordStore openRecordStore(String name, boolean create, int auth, boolean writable) throws RecordStoreException { return openRecordStore(name, create); }
    public static RecordStore openRecordStore(String name, String vendor, String suite) throws RecordStoreException { return openRecordStore(name, false); }
    public void setMode(int auth, boolean writable) {}
    public synchronized void closeRecordStore() throws RecordStoreException {
        check();
        if (--openCount <= 0) { synchronized (RecordStore.class) { open.removeElement(this); } listeners.removeAllElements(); }
    }
    public static synchronized void deleteRecordStore(String name) throws RecordStoreException {
        for (int i = 0; i < open.size(); i++) if (((RecordStore) open.elementAt(i)).name.equals(name)) throw new RecordStoreException("open");
        if (!exists0(name)) throw new RecordStoreNotFoundException(name);
        delete0(name);
    }
    public static native String[] listRecordStores();
    private void check() throws RecordStoreNotOpenException { if (openCount <= 0) throw new RecordStoreNotOpenException(); }
    public String getName() throws RecordStoreNotOpenException { check(); return name; }
    public int getVersion() throws RecordStoreNotOpenException { check(); return version0(name); }
    public int getNumRecords() throws RecordStoreNotOpenException { check(); return count0(name); }
    public int getSize() throws RecordStoreNotOpenException { check(); return size0(name); }
    public int getSizeAvailable() throws RecordStoreNotOpenException { check(); return 1024 * 1024; }
    public long getLastModified() throws RecordStoreNotOpenException { check(); return System.currentTimeMillis(); }
    public void addRecordListener(RecordListener l) { if (!listeners.contains(l)) listeners.addElement(l); }
    public void removeRecordListener(RecordListener l) { listeners.removeElement(l); }
    public int getNextRecordID() throws RecordStoreNotOpenException, RecordStoreException { check(); return nextId0(name); }
    public int addRecord(byte[] data, int off, int len) throws RecordStoreNotOpenException, RecordStoreException, RecordStoreFullException {
        check();
        if (data == null && len > 0) throw new NullPointerException();
        int id = add0(name, data, off, len);
        for (int i = 0; i < listeners.size(); i++) ((RecordListener) listeners.elementAt(i)).recordAdded(this, id);
        return id;
    }
    public void deleteRecord(int id) throws RecordStoreNotOpenException, InvalidRecordIDException, RecordStoreException {
        check();
        if (!delete1(name, id)) throw new InvalidRecordIDException(String.valueOf(id));
        for (int i = 0; i < listeners.size(); i++) ((RecordListener) listeners.elementAt(i)).recordDeleted(this, id);
    }
    public int getRecordSize(int id) throws RecordStoreNotOpenException, InvalidRecordIDException, RecordStoreException {
        check();
        byte[] b = get0(name, id);
        if (b == null) throw new InvalidRecordIDException(String.valueOf(id));
        return b.length;
    }
    public int getRecord(int id, byte[] buf, int off) throws RecordStoreNotOpenException, InvalidRecordIDException, RecordStoreException {
        check();
        byte[] b = get0(name, id);
        if (b == null) throw new InvalidRecordIDException(String.valueOf(id));
        System.arraycopy(b, 0, buf, off, b.length);
        return b.length;
    }
    public byte[] getRecord(int id) throws RecordStoreNotOpenException, InvalidRecordIDException, RecordStoreException {
        check();
        byte[] b = get0(name, id);
        if (b == null) throw new InvalidRecordIDException(String.valueOf(id));
        return b.length == 0 ? null : b;
    }
    public void setRecord(int id, byte[] data, int off, int len) throws RecordStoreNotOpenException, InvalidRecordIDException, RecordStoreException, RecordStoreFullException {
        check();
        if (!set0(name, id, data, off, len)) throw new InvalidRecordIDException(String.valueOf(id));
        for (int i = 0; i < listeners.size(); i++) ((RecordListener) listeners.elementAt(i)).recordChanged(this, id);
    }
    public RecordEnumeration enumerateRecords(RecordFilter f, RecordComparator c, boolean keep) throws RecordStoreNotOpenException {
        check();
        return new Enum(this, f, c, keep);
    }
    int[] ids() { return ids0(name); }

    private static native boolean exists0(String n);
    private static native void create0(String n);
    private static native void delete0(String n);
    private static native int version0(String n);
    private static native int count0(String n);
    private static native int size0(String n);
    private static native int nextId0(String n);
    private static native int add0(String n, byte[] d, int off, int len);
    private static native boolean delete1(String n, int id);
    private static native byte[] get0(String n, int id);
    private static native boolean set0(String n, int id, byte[] d, int off, int len);
    private static native int[] ids0(String n);

    static class Enum implements RecordEnumeration {
        RecordStore rs; RecordFilter filter; RecordComparator comp; boolean keep;
        int[] list; int pos;
        Enum(RecordStore rs, RecordFilter f, RecordComparator c, boolean k) { this.rs = rs; filter = f; comp = c; keep = k; rebuild(); }
        public void rebuild() {
            int[] all = rs.ids();
            Vector v = new Vector();
            Vector data = new Vector();
            for (int i = 0; i < all.length; i++) {
                byte[] b = get0(rs.name, all[i]);
                if (filter == null || filter.matches(b)) {
                    int j = v.size();
                    if (comp != null) {
                        j = 0;
                        while (j < v.size() && comp.compare((byte[]) data.elementAt(j), b) != RecordComparator.FOLLOWS) j++;
                    }
                    v.insertElementAt(new Integer(all[i]), j);
                    data.insertElementAt(b, j);
                }
            }
            list = new int[v.size()];
            for (int i = 0; i < list.length; i++) list[i] = ((Integer) v.elementAt(i)).intValue();
            pos = 0;
        }
        public int numRecords() { return list.length; }
        public int nextRecordId() throws InvalidRecordIDException { if (pos >= list.length) throw new InvalidRecordIDException(); return list[pos++]; }
        public byte[] nextRecord() throws InvalidRecordIDException, RecordStoreNotOpenException, RecordStoreException { return rs.getRecord(nextRecordId()); }
        public int previousRecordId() throws InvalidRecordIDException {
            if (pos <= 0) pos = list.length;
            if (pos <= 0) throw new InvalidRecordIDException();
            return list[--pos];
        }
        public byte[] previousRecord() throws InvalidRecordIDException, RecordStoreNotOpenException, RecordStoreException { return rs.getRecord(previousRecordId()); }
        public boolean hasNextElement() { return pos < list.length; }
        public boolean hasPreviousElement() { return pos > 0; }
        public void reset() { pos = 0; }
        public void keepUpdated(boolean k) { keep = k; if (k) rebuild(); }
        public boolean isKeptUpdated() { return keep; }
        public void destroy() {}
    }
}
