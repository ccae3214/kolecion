#!/usr/bin/env bash
# Run the whole lesson pipeline for a range of units, strictly one unit after another:
#   deck -> Mandarin + Filipino voice (parallel, each clip verified before the next) -> video -> QA report
# The next unit starts only after the current unit is complete (video + report).
# If a clip keeps failing QA, voice generation is retried (a failed clip gets new seeds every round);
# after MAX_ROUNDS failed rounds the batch STOPS at that unit instead of moving on.
# Usage: bash scripts/mandarin_a1_fil/run_units.sh 3 20
set -u
cd "$(dirname "$0")/../.."
export PYTHONIOENCODING=utf-8
S=scripts/mandarin_a1_fil
FIRST=${1:-3}
LAST=${2:-20}
MAX_ROUNDS=${MAX_ROUNDS:-4}
LOG=tmp/run_units.log
mkdir -p tmp

stop() { echo "$(date +%H:%M:%S) BATCH STOPPED at unit $1: $2" >> "$LOG"; exit 1; }

for n in $(seq "$FIRST" "$LAST"); do
  W=tmp/unit${n}_fil
  mkdir -p "$W"
  echo "$(date +%H:%M:%S) UNIT $n start" >> "$LOG"
  python $S/build_deck.py --unit "$n" > "$W/deck.log" 2>&1 || stop "$n" "deck build failed (see $W/deck.log)"

  round=1
  while :; do
    python -u $S/generate_voice.py --unit "$n" --only zh >> "$W/gen_zh.log" 2>&1 &
    ZH=$!
    python -u $S/generate_voice.py --unit "$n" --only fil >> "$W/gen_fil.log" 2>&1 &
    FIL=$!
    wait $ZH; ZH_RC=$?
    wait $FIL; FIL_RC=$?
    if [ $ZH_RC -eq 0 ] && [ $FIL_RC -eq 0 ]; then break; fi
    why=$(grep -h 'stopping' "$W/gen_zh.log" "$W/gen_fil.log" | tail -2 | tr '\n' ' ')
    echo "$(date +%H:%M:%S) UNIT $n voice round $round failed (zh=$ZH_RC fil=$FIL_RC): $why" >> "$LOG"
    [ $round -ge $MAX_ROUNDS ] && stop "$n" "voice still failing after $MAX_ROUNDS rounds: $why"
    round=$((round + 1))
  done

  python $S/render_video.py --unit "$n" > "$W/render.log" 2>&1 || stop "$n" "video render failed (see $W/render.log)"
  python $S/write_report.py --unit "$n" > "$W/report.log" 2>&1 || stop "$n" "QA report failed (see $W/report.log)"
  echo "$(date +%H:%M:%S) UNIT $n DONE $(grep -o '([0-9.]* min' $W/render.log)" >> "$LOG"
done
echo "$(date +%H:%M:%S) BATCH $FIRST-$LAST finished" >> "$LOG"
