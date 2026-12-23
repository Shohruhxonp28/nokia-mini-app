#!/bin/bash
# Builds tests/bench into build/bench.jar (performance workload)
set -e
unset JAVA_TOOL_OPTIONS _JAVA_OPTIONS
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; OUT="$ROOT/build/bench"
rm -rf "$OUT" && mkdir -p "$OUT/c"
javac -encoding UTF-8 -source 1.8 -target 1.8 -bootclasspath "$ROOT/build/rt" -XDstringConcat=inline -nowarn -Xlint:-options -g:none -d "$OUT/c" $(find "$ROOT/tests/bench/src" -name '*.java')
printf 'MIDlet-Name: Bench\nMIDlet-Vendor: T\nMIDlet-Version: 1.0\nMIDlet-1: Bench,,b.BenchMIDlet\nMIDlet-2: Busy,,b.BusyMIDlet\n' > "$OUT/M.MF"
(cd "$OUT/c" && jar --create --manifest "$OUT/M.MF" --file "$ROOT/build/bench.jar" .)
echo built build/bench.jar
