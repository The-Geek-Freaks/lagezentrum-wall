# Lagezentrum Wall v1.0.1

Fixes for building and running the Docker stack from this repository. What the wall shows is unchanged.

## Fixed

- **The Docker build.** `docker compose up -d --build` stopped at `lagezentrum/QUELLE.txt`, the licence and source
  notice the app image serves under `/quelle/`, which this repository did not carry. It now carries a public version
  that names this repository as the source.
- **The regional feed.** `LZ_REGIONAL_FEED` and `LZ_REGIONAL_NAME` were documented but never reached the app
  container. `compose.yaml` now hands them on.
- **`scripts/assemble.sh`** is executable in a fresh clone; before, the first command of the quick start ended in
  "Permission denied" on Linux and macOS.

## Corrected in the README

- You need Node.js 24 with its npm 11. The npm 10 that comes with Node.js 22 rejects the lock file.
- The stack wants five secrets, not four. It starts with four, but without `WORLDMONITOR_RELAY_KEY` the app refuses
  the relay's warm-up calls (HTTP 401).
- The patch changes two things in the relay, not one: it also sends the relay's warm-up calls to this stack's own
  API instead of World Monitor's cloud.
- The regional feed has to be on a public address; without a feed the field keeps its waiting line.

## Checked before release

On Linux with Docker 29 and Compose 5, from this tree: all images build, the five containers report healthy, both
regional settings arrive in the app's API process, and the feed's headlines come out of `/api/wall/frame?view=ops`.
Under Node.js 24 the demo builds, both type checks pass and so do the 42 tests.
