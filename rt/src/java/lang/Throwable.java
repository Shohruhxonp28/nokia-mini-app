package java.lang;

public class Throwable {
    private String message;
    private Object trace;
    public Throwable() { fillInStackTrace(); }
    public Throwable(String message) { this.message = message; fillInStackTrace(); }
    public Throwable(String message, Throwable cause) { this(message); }
    public Throwable(Throwable cause) { this(cause == null ? null : cause.toString()); }
    public String getMessage() { return message; }
    public String getLocalizedMessage() { return message; }
    public String toString() {
        String n = getClass().getName();
        return message == null ? n : n + ": " + message;
    }
    public native Throwable fillInStackTrace();
    public native void printStackTrace();
    public Throwable getCause() { return null; }
}
