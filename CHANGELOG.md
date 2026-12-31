# Changelog

## v1.0.1 · 31 December 2026

Fixes for building and running the Docker stack from this repository. What the wall shows is unchanged.

- The Docker build stopped at `lagezentrum/QUELLE.txt`, the notice the app image serves under `/quelle/`, which this
  repository did not carry. It now carries a public version that names this repository as the source.
- `LZ_REGIONAL_FEED` and `LZ_REGIONAL_NAME` were documented but never reached the app container. `compose.yaml` now
  hands them on.
- `scripts/assemble.sh` is executable in a fresh clone.
- README corrected: Node.js 24 is needed (the npm of Node.js 22 rejects the lock file); the stack wants five secrets,
  not four (without `WORLDMONITOR_RELAY_KEY` the app refuses the relay's warm-up calls); the patch also sends the
  relay's warm-up calls to this stack instead of World Monitor's cloud; the regional feed has to be on a public
  address, and without one the field keeps its waiting line.

## v1.0.0 · 8 December 2026

First public release.

- Three screens: LZ 01 the world as a dot map, LZ 02 the news desk with crisis regions, attack map and firewall log,
  LZ 03 house and homelab with seven pages.
- The list "whose move it is" in three kinds, computed on the server, with a defined end for every entry.
- Burn-in protection: pixel shift, band of light, changing map section, time signal at the full hour, grey test picture.
- Everything German on screen; English headlines wait for a translation.
- A demo server with invented example data.
- Built against World Monitor at commit `70abc1eb92e6`.
