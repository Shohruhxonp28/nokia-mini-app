#!/bin/bash
# Builds tests/midlet into build/test.jar (conformance MIDlet for the emulator)
set -e
unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; D="$ROOT/tests/midlet"; OUT="$ROOT/build/testmidlet"
rm -rf "$OUT" && mkdir -p "$OUT/c" "$OUT/tool"
javac -encoding UTF-8 -source 1.8 -target 1.8 -bootclasspath "$ROOT/build/rt" -XDstringConcat=inline -nowarn -Xlint:-options -g:none -d "$OUT/c" $(find "$D/src" -name '*.java')
javac -encoding UTF-8 -d "$OUT/tool" "$D/MakeTiles.java" && java -Djava.awt.headless=true -cp "$OUT/tool" MakeTiles "$OUT/c/tiles.png"
cp "$D/res/"* "$OUT/c/"
printf 'MIDlet-Name: Test\nMIDlet-Vendor: T\nMIDlet-Version: 1.0\nMIDlet-1: Test,,t.TestMIDlet\n' > "$OUT/M.MF"
(cd "$OUT/c" && jar --create --manifest "$OUT/M.MF" --file "$ROOT/build/test.jar" .)
echo built build/test.jar
