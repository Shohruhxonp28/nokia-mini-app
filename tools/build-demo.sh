#!/bin/bash
# Builds the original demo game (demo/src) into public/games/ilon.jar, compiled against our own rt classes.
set -e
unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/build/demo"
rm -rf "$OUT" && mkdir -p "$OUT/classes" "$OUT/tool"
[ -d "$ROOT/build/rt" ] || bash "$ROOT/tools/build-rt.sh"
javac -encoding UTF-8 -source 1.8 -target 1.8 -bootclasspath "$ROOT/build/rt" -XDstringConcat=inline -nowarn -Xlint:-options -g:none \
  -d "$OUT/classes" $(find "$ROOT/demo/src" -name '*.java')
javac -encoding UTF-8 -d "$OUT/tool" "$ROOT/tools/icon/MakeIcon.java"
java -Djava.awt.headless=true -cp "$OUT/tool" MakeIcon "$OUT/classes/icon.png"
cat > "$OUT/MANIFEST.MF" <<MF
Manifest-Version: 1.0
MIDlet-Name: Ilon
MIDlet-Vendor: Demo
MIDlet-Version: 1.0.0
MIDlet-1: Ilon, /icon.png, uz.demo.IlonMIDlet
MIDlet-Icon: /icon.png
MicroEdition-Configuration: CLDC-1.1
MicroEdition-Profile: MIDP-2.0
Nokia-MIDlet-Original-Display-Size: 176,208
MF
mkdir -p "$ROOT/public/games" && rm -f "$ROOT/public/games/ilon.jar"
(cd "$OUT/classes" && jar --create --manifest "$OUT/MANIFEST.MF" --file "$ROOT/public/games/ilon.jar" .)
echo "games/ilon.jar: $(stat -c %s "$ROOT/public/games/ilon.jar") bytes"
