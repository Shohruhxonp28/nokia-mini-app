#!/bin/bash
# Builds the Java runtime library (CLDC 1.1 / MIDP 2.0 subset) into public/rt.jar
set -e
unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/build/rt"
rm -rf "$OUT" && mkdir -p "$OUT"
javac -encoding UTF-8 -source 1.8 -target 1.8 -bootclasspath "" -XDstringConcat=inline -nowarn -Xlint:-options -g:none \
  -d "$OUT" $(find "$ROOT/rt/src" -name '*.java')
rm -f "$ROOT/public/rt.jar"
(cd "$OUT" && jar --create --no-manifest --file "$ROOT/public/rt.jar" .)
echo "rt.jar: $(find "$OUT" -name '*.class' | wc -l) classes, $(stat -c %s "$ROOT/public/rt.jar") bytes"
