#!/usr/bin/env bash
# Builds the source tree of the wall display in ./source:
# World Monitor at the pinned commit, this repository's files laid over it, its small patch applied.
#
#   scripts/assemble.sh            # clones World Monitor from GitHub
#   WORLDMONITOR=/path/to/clone scripts/assemble.sh     # uses a clone you already have
#
# Afterwards ./source is what the containers are built from; ./compose.yaml and ./seeds.txt are copies
# of the two files the stack reads next to it. Run it again after pulling this repository.
set -euo pipefail
cd "$(dirname "$0")/.."

commit="$(sed -n 's/^commit=//p' UPSTREAM)"
repo="$(sed -n 's/^repository=//p' UPSTREAM)"

rm -rf source.new
if [ -n "${WORLDMONITOR:-}" ]; then
  git -C "$WORLDMONITOR" cat-file -e "$commit^{commit}" || { echo "commit $commit is not in $WORLDMONITOR" >&2; exit 1; }
  mkdir source.new
  git -C "$WORLDMONITOR" archive "$commit" | tar -x -C source.new
else
  git init -q source.new
  git -C source.new remote add origin "$repo"
  git -C source.new fetch -q --depth 1 origin "$commit"
  git -C source.new checkout -q FETCH_HEAD
  rm -rf source.new/.git
fi

cp -R overlay/. source.new/
# The patch touches three files of World Monitor: two dependencies (the wall's typefaces), their lock entries,
# and the relay (the switch that limits its news warm-up; its warm-up calls go to this stack's own API).
(cd source.new && git init -q . && git apply --whitespace=nowarn ../patches/worldmonitor.patch && rm -rf .git)

rm -rf source
mv source.new source
cp source/lagezentrum/compose.yaml source/lagezentrum/seeds.txt .
echo "source/ is ready (World Monitor ${commit:0:12} + overlay + patch)."
echo "Demo:   (cd source && npm ci && npx vite build --config vite.wall.config.ts) && node demo/server.mjs"
echo "Stack:  cp .env.example .env, fill it in, then: docker compose up -d --build"
