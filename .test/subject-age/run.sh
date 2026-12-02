#!/bin/bash
# run.sh <w> <h> <tag> <script...>
cd "$(dirname "$0")"
W=$1; H=$2; TAG=$3; shift 3; SET=${SETTINGS:-null}
CFG="const CFG={base:'${BASE:-http://127.0.0.1:4391/}',w:$W,h:$H,tag:'$TAG',settings:$SET};"
{ echo "$CFG"; cat setup.js; for f in "$@"; do cat "$f"; done; } | aside repl --file - > out-$TAG.txt 2>&1
python3 - "$TAG" <<'PY'
import sys,base64
for line in open(f'out-{sys.argv[1]}.txt'):
    if line.startswith('QA_IMAGE '):
        _,name,data=line.split(' ',2); open(name+'.jpg','wb').write(base64.b64decode(data))
    elif line.startswith(('QA_','Error')) or 'rror' in line[:40]: print(line.strip()[:300])
PY
