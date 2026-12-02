#!/bin/bash
# 사용: run.sh <base> <w> <h> <tag> '<pairs JSON>'
cd "$(dirname "$0")"
CFG="const CFG={base:'$1',w:$2,h:$3,tag:'$4',notch:0,pairs:$5,review:${6:-0}};"
{ echo "$CFG"; cat common.js; cat setup.js; cat battles.js; } | aside repl --file - > out-$4.txt 2>&1
grep -E "^QA_(STEP|FIT|REVIEW)|^Error" out-$4.txt | head -20
