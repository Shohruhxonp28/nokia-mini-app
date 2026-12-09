import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.File;
import javax.imageio.ImageIO;

/** Draws the demo game's 24x24 icon (host-side build tool, not part of the game). */
public class MakeIcon {
    public static void main(String[] a) throws Exception {
        BufferedImage img = new BufferedImage(24, 24, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = img.createGraphics();
        g.setColor(new Color(0x9bbc0f)); g.fillRoundRect(0, 0, 24, 24, 6, 6);
        g.setColor(new Color(0x306230));
        int[][] body = {{4,16},{8,16},{12,16},{12,12},{12,8},{16,8}};
        for (int[] p : body) g.fillRect(p[0], p[1], 4, 4);
        g.setColor(new Color(0x0f380f)); g.fillRect(16, 8, 4, 4);
        g.setColor(new Color(0xd02020)); g.fillOval(16, 15, 5, 5);
        ImageIO.write(img, "png", new File(a[0]));
    }
}
