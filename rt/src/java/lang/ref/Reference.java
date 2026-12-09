package java.lang.ref;

public abstract class Reference {
    private Object referent;
    Reference(Object r) { referent = r; }
    public Object get() { return referent; }
    public void clear() { referent = null; }
}
