package java.lang;

import java.io.InputStream;
import java.io.ByteArrayInputStream;

public final class Class {
    private Class() {}
    public static native Class forName(String name) throws ClassNotFoundException;
    public native Object newInstance() throws InstantiationException, IllegalAccessException;
    public native boolean isInstance(Object o);
    public native boolean isAssignableFrom(Class c);
    public native boolean isInterface();
    public native boolean isArray();
    public native String getName();
    public String toString() { return (isInterface() ? "interface " : "class ") + getName(); }

    public InputStream getResourceAsStream(String name) {
        if (name == null) return null;
        if (name.startsWith("/")) {
            name = name.substring(1);
        } else {
            String n = getName();
            int i = n.lastIndexOf('.');
            if (i >= 0) name = n.substring(0, i).replace('.', '/') + "/" + name;
        }
        byte[] b = getResource0(name);
        return b == null ? null : new ByteArrayInputStream(b);
    }
    static native byte[] getResource0(String name);
    static Object id(Object o) { return o; }
}
