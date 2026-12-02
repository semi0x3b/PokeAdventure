#!/bin/bash
# 사용: all.sh <base> <w> <h> <tag> — 새 한글 14패턴을 두 개씩 한 배틀에(배틀마다 새 탭). 마지막 판은 오답 → 정답으로 다시 풀기 기록을 본다.
cd "$(dirname "$0")"
n=0
for pair in '["confusable","spacing"]' '["punctuation","sound-spelling"]' '["double-final","word-chain"]' '["syllable-order","listen-word"]' '["syllable-split","compound-join"]' '["syllable-count","vowel-combine"]' '["listen-tense","consonant-stroke"]'; do
  n=$((n+1))
  review=0; [ $n = 7 ] && review=1
  ./run.sh "$1" "$2" "$3" "$4-$n" "[$pair]" "$review" | grep -E "QA_FIT|QA_REVIEW|Error"
done
