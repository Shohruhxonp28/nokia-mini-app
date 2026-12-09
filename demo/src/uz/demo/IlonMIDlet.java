package uz.demo;

import java.io.*;
import javax.microedition.lcdui.*;
import javax.microedition.midlet.*;
import javax.microedition.rms.*;

/** Original demo game "Ilon" (snake) used to check the emulator. */
public class IlonMIDlet extends MIDlet implements CommandListener {
    private Display display;
    private List menu;
    private IlonCanvas game;
    private final Command cmdExit = new Command("Chiqish", Command.EXIT, 1);
    private final Command cmdBack = new Command("Orqaga", Command.BACK, 1);
    private final Command cmdPause = new Command("Menyu", Command.STOP, 1);
    int best;
    int level = 1;

    protected void startApp() {
        if (display == null) {
            display = Display.getDisplay(this);
            best = loadBest();
            menu = new List("Ilon", List.IMPLICIT);
            menu.append("Yangi o'yin", null);
            menu.append("Tezlik: 1", null);
            menu.append("Rekord", null);
            menu.append("Yordam", null);
            menu.addCommand(cmdExit);
            menu.setCommandListener(this);
            display.setCurrent(menu);
        } else if (game != null && display.getCurrent() == game) {
            game.start();
        }
    }

    protected void pauseApp() { if (game != null) game.stop(); }

    protected void destroyApp(boolean unconditional) { if (game != null) game.stop(); }

    public void commandAction(Command c, Displayable d) {
        if (c == cmdExit) { destroyApp(true); notifyDestroyed(); return; }
        if (c == cmdBack) { display.setCurrent(menu); return; }
        if (c == cmdPause) { game.stop(); menu.set(0, "Davom etish", null); display.setCurrent(menu); return; }
        if (d == menu && c == List.SELECT_COMMAND) {
            int i = menu.getSelectedIndex();
            if (i == 0) {
                if (game == null || game.over) {
                    game = new IlonCanvas(this, level);
                    game.addCommand(cmdPause);
                    game.setCommandListener(this);
                }
                menu.set(0, "Yangi o'yin", null);
                display.setCurrent(game);
                game.start();
            } else if (i == 1) {
                level = level % 5 + 1;
                menu.set(1, "Tezlik: " + level, null);
            } else if (i == 2) {
                Alert a = new Alert("Rekord", "Eng yaxshi natija: " + best, null, AlertType.INFO);
                a.setTimeout(Alert.FOREVER);
                display.setCurrent(a, menu);
            } else if (i == 3) {
                Form f = new Form("Yordam");
                f.append(new StringItem(null, "Ilonni 2/4/6/8 yoki strelkalar bilan boshqaring. Olmalarni yeng, devorga va o'zingizga urilmang."));
                f.append(new StringItem("Tezlik", "Menyudan 1 dan 5 gacha tanlanadi."));
                f.addCommand(cmdBack);
                f.setCommandListener(this);
                display.setCurrent(f);
            }
        }
    }

    void gameOver(int score) {
        boolean record = score > best;
        if (record) { best = score; saveBest(score); }
        Alert a = new Alert("O'yin tugadi", (record ? "Yangi rekord! " : "") + "Ochko: " + score, null, AlertType.INFO);
        a.setTimeout(2500);
        menu.set(0, "Yangi o'yin", null);
        display.setCurrent(a, menu);
    }

    private int loadBest() {
        try {
            RecordStore rs = RecordStore.openRecordStore("ilon", true);
            int v = 0;
            if (rs.getNumRecords() > 0) {
                DataInputStream in = new DataInputStream(new ByteArrayInputStream(rs.getRecord(1)));
                v = in.readInt();
            }
            rs.closeRecordStore();
            return v;
        } catch (Exception e) { return 0; }
    }

    private void saveBest(int v) {
        try {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            new DataOutputStream(bo).writeInt(v);
            byte[] b = bo.toByteArray();
            RecordStore rs = RecordStore.openRecordStore("ilon", true);
            if (rs.getNumRecords() == 0) rs.addRecord(b, 0, b.length); else rs.setRecord(1, b, 0, b.length);
            rs.closeRecordStore();
        } catch (Exception e) { e.printStackTrace(); }
    }
}
