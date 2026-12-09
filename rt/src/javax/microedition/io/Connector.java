package javax.microedition.io;
public class Connector {
    public static final int READ = 1, WRITE = 2, READ_WRITE = 3;
    private Connector() {}
    public static Connection open(String name) throws java.io.IOException { throw new ConnectionNotFoundException(name); }
    public static Connection open(String name, int mode) throws java.io.IOException { return open(name); }
    public static Connection open(String name, int mode, boolean t) throws java.io.IOException { return open(name); }
    public static java.io.InputStream openInputStream(String name) throws java.io.IOException { throw new ConnectionNotFoundException(name); }
    public static java.io.DataInputStream openDataInputStream(String name) throws java.io.IOException { throw new ConnectionNotFoundException(name); }
    public static java.io.OutputStream openOutputStream(String name) throws java.io.IOException { throw new ConnectionNotFoundException(name); }
    public static java.io.DataOutputStream openDataOutputStream(String name) throws java.io.IOException { throw new ConnectionNotFoundException(name); }
}
