# Lagezentrum Wall v1.0.0

A situation room for three televisions, built on [World Monitor](https://github.com/koala73/worldmonitor):
the world as a dot map, a news desk, and your own house with a list of whose move it is.

![The three screens with example data](https://raw.githubusercontent.com/The-Geek-Freaks/lagezentrum-wall/v1.0.0/docs/images/wall.png)

## What is in it

- **LZ 01 · Global situation.** A field of dots with day and night, crisis hotspots, earthquakes, storms and military
  flights. A target mark visits one event after the other; names give way to what moves, so nothing overlaps.
- **LZ 02 · News desk.** Lead headlines with country index and markets; crisis regions that size themselves (the
  largest type in which every story fits, the map takes the rest); where refused connections come from; the firewall's log.
- **LZ 03 · House and homelab.** Seven pages between a rail and a column that says whose move it is, in three kinds,
  each entry with a defined way of going away again.
- **Burn-in protection** for screens that never change their frame: a three-pixel shift, a band of light, a changing
  map section, and a time signal at the full hour.
- **A demo** with invented example data, so you can look at all of it without Docker or a homelab.

## Try it

```bash
git clone https://github.com/The-Geek-Freaks/lagezentrum-wall.git && cd lagezentrum-wall
scripts/assemble.sh
(cd source && npm ci && npx vite build --config vite.wall.config.ts)
node demo/server.mjs      # http://localhost:8791/?wall=map
```

## Good to know

- This repository holds only what the wall adds to World Monitor (`overlay/`) and a small patch; `scripts/assemble.sh`
  fetches World Monitor at commit `70abc1eb92e6` and puts them together. Licence: AGPL-3.0-only, like World Monitor.
- The interface is German.
- The third screen needs a reporter of your own; `docs/REPORTER.md` says what it has to post.
- Checked before release: type check of client and API, 42 tests, build, and every page drawn from the demo data.
  The Docker stack was not rebuilt from this public tree; it differs from the author's running one only in names,
  addresses and the regional news feed, which is now a setting.
