#!/bin/bash
# Builds the runtime, compiles VMTest and runs it in the JS VM
set -e
cd "$(dirname "$0")/../.."
bash tools/build-rt.sh
rm -rf tests/java/out && mkdir -p tests/java/out
javac -encoding UTF-8 -source 1.8 -target 1.8 -bootclasspath build/rt -XDstringConcat=inline -nowarn -Xlint:-options -d tests/java/out tests/java/VMTest.java
node tools/test-vm.js
