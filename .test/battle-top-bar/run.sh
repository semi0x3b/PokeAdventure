#!/bin/bash
# 사용: run.sh <base> <w> <h> <tag> <notch>
cd "$(dirname "$0")"
CFG="const CFG={base:'$1',w:$2,h:$3,tag:'$4',notch:$5};"
for step in battle1 battle2; do
  { echo "$CFG"; cat common.js; cat setup.js; echo "await closeTab(p0).catch(()=>{});" | sed 's/.*//' ; cat $step.js; } | aside repl --file - > out-$4-$step.txt 2>&1
  grep -E "^\[(ok|error)" out-$4-$step.txt; grep -E "^Error" out-$4-$step.txt | head -2
done
