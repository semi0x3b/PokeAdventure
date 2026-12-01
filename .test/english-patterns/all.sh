#!/bin/bash
# 사용: all.sh <base> <w> <h> <tag> — 새 영어 12패턴을 두 개씩 한 배틀에(배틀마다 새 탭, 여러 판 이어서 하면 필드 공이 늦게 떠 멈춘다).
cd "$(dirname "$0")"
n=0
for pair in '["plural","picture-sentence"]' '["listen-last-letter","cvc-vowel"]' '["rhyme","listen-sight-word"]' '["listen-number","number-word"]' '["abc-first","listen-digraph"]' '["listen-magic-e","opposite"]'; do
  n=$((n+1))
  ./run.sh "$1" "$2" "$3" "$4-$n" "[$pair]" | grep -E "QA_FIT|Error"
done
