# Changelog

## v1.0.2 · 31 December 2026

Example names in place of the author's own. What the wall does is unchanged.

- The network page and the demo data named the author's router and switch models. The wireless nodes are now
  `ASUS Node 1` and `ASUS Node 2`, the switches of the demo `MikroTik Switch 1` and `MikroTik Switch 2`.
- The house page showed the air of one room under that room's own name. The room is now called `Büro`, and the
  demo has a room of that name, so its house page shows that room's temperature next to the air.
- Two comments and a test used the name of a real storage pool; another comment named the model of a television.
- The school holidays of the demo follow the example place.
- The picture of the house page is drawn again from this version.

If you installed from a clone made before 31 December 2026 and run the wall with your own data: the wireless
nodes are looked up by name in `overlay/src/wall/page-net.ts`, the room in `overlay/src/wall/page-house.ts` and
`overlay/api/wall/_actions.ts`.

On 31 December 2026 the history of this repository was made again, so that the earlier versions carry the same
example names: `main` and the tags `v1.0.0`, `v1.0.1` and `v1.0.2` point to new commits. A clone made before
that date no longer shares its history with this repository; clone it again.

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
