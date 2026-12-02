#!/bin/bash
cd "$(dirname "$0")"
S7='{mathMax:20,koreanLevel:4,englishLevel:3,difficulty:2}'
for size in "390 844 phone" "844 390 phoneland" "768 1024 mini" "1024 768 miniland"; do set -- $size
  BASE=http://127.0.0.1:4392/ SETTINGS="$S7" ./run.sh $1 $2 before-$3 settings.js cards.js
  SETTINGS='{mathAge:7,koreanAge:7,englishAge:7,creativeAge:7}' ./run.sh $1 $2 after-$3 settings.js cards.js
  SETTINGS='{__caught:[25]}' ./run.sh $1 $2 after-$3-s start.js
  SETTINGS='{mathAge:8,koreanAge:6,englishAge:5,creativeAge:7}' ./run.sh $1 $2 mixed-$3 settings.js
done
