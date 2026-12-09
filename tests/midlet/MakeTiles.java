import java.awt.image.BufferedImage; import java.io.File; import javax.imageio.ImageIO;
public class MakeTiles { public static void main(String[] a) throws Exception {
  BufferedImage img = new BufferedImage(32, 16, BufferedImage.TYPE_INT_ARGB);
  for (int y = 0; y < 16; y++) for (int x = 0; x < 32; x++) img.setRGB(x, y, x < 16 ? 0xffff0000 : 0xff0000ff);
  img.setRGB(15, 15, 0); img.setRGB(0, 0, 0x00000000);
  ImageIO.write(img, "png", new File(a[0])); } }
