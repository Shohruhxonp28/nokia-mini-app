package javax.microedition.lcdui;
public class ImageItem extends Item {
    Image image;
    String altText;
    int appearance;
    public ImageItem(String label, Image img, int layout, String alt) { this(label, img, layout, alt, PLAIN); }
    public ImageItem(String label, Image img, int layout, String alt, int appearance) {
        super(label); image = img; this.layout = layout; altText = alt; this.appearance = appearance;
    }
    public Image getImage() { return image; }
    public void setImage(Image i) { image = i; changed(); }
    public String getAltText() { return altText; }
    public void setAltText(String t) { altText = t; }
    public int getAppearanceMode() { return appearance; }
}
