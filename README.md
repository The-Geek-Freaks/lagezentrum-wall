# Lagezentrum Wall

**A situation room for three televisions: the world, the news desk and your own house — built on [World Monitor](https://github.com/koala73/worldmonitor).**

Three screens that nobody operates. They hang on a wall, run day and night, and are read from the sofa:
no mouse, no scrolling, no dialogs, and never an error message on screen.

![The three screens with example data](docs/images/wall.png)

| Screen | Address | What it shows |
|---|---|---|
| **LZ 01** Global situation | `/?wall=map` | The world as a field of dots with day and night, crisis hotspots, earthquakes, storms and military flights. A target mark visits one event after the other; a window tells its story. |
| **LZ 02** News desk | `/?wall=ops` | Pages that take turns: the lead headlines with country index and markets, the crisis regions under their map, where refused connections come from, and the firewall's log. |
| **LZ 03** House and homelab | `/?wall=home` | Seven pages (day, agents, power, network, house, servers, outside) between a rail on the left and a column on the right that says **whose move it is**: yours, worth knowing, or in the agent's hands. |

The interface is German; the code and nearly all of its comments are English. All pictures in this repository show
**invented example data** (`demo/`): the place, the names, the headlines and every figure of the house.

> Not affiliated with World Monitor. This repository holds only what the wall adds to it, plus a small patch;
> see [Licence and origin](#licence-and-origin).

## Pictures

| | |
|---|---|
| ![LZ 01](docs/images/lz01-map.png) LZ 01 · the world, one target in focus | ![LZ 02](docs/images/lz02-lage.png) LZ 02 · the news desk |
| ![LZ 02 crisis regions](docs/images/lz02-krisen.png) LZ 02 · crisis regions, numbered on the map | ![LZ 03](docs/images/lz03-tag.png) LZ 03 · the day |
| ![LZ 03 power](docs/images/lz03-energie.png) LZ 03 · where the power goes | ![LZ 03 house](docs/images/lz03-haus.png) LZ 03 · air, doors, rooms |
| ![Time signal](docs/images/zeitzeichen.png) The time signal at the full hour (burn-in protection) | ![Outage](docs/images/stoerung.png) An outage takes the screen |

## How it is put together

```mermaid
flowchart LR
  subgraph stack["Docker stack (compose.yaml)"]
    app["app · nginx + World Monitor API<br/>/api/wall/frame · status · outside · translate"]
    relay["relay · World Monitor's data loops"]
    seeder["seeder · key-less seed scripts"]
    redis[("redis + REST front")]
    relay --> redis
    seeder --> redis
    app <--> redis
  end
  reporter["your reporter<br/>POST /api/wall/status every 2 min"] -->|token| app
  translator["optional: a job that translates<br/>GET/POST /api/wall/translate"] -->|token| app
  app --> tv1["TV · ?wall=map"]
  app --> tv2["TV · ?wall=ops"]
  app --> tv3["TV · ?wall=home"]
```

- **World Monitor** supplies the news digest, the country index, earthquakes, natural events, flights and market
  quotes. The wall uses only sources that need no key and no account.
- **`overlay/`** is what this project adds: the wall's client (`src/wall`, plain TypeScript and CSS, no framework),
  its API (`api/wall`), the shared types (`shared/wall-frame.ts`), tests, and the stack (`lagezentrum/`).
- **`patches/worldmonitor.patch`** is what it changes in World Monitor: two typeface packages, and two things in
  the relay. A switch keeps it from warming news digests in sixty languages nobody reads (it cut the API process
  from 22 % of a core to 1.4 %), and its warm-up calls go to this stack's own API instead of World Monitor's cloud.
- **A reporter** is yours to write: a small job on your side that knows your house and posts what it knows.
  The wall never reaches into your network by itself, except for a reachability check of the servers you name.
  See [docs/REPORTER.md](docs/REPORTER.md).
- **The televisions** only need a browser that opens an address full screen. The author uses Android TV sets with a
  screensaver app that shows a web page; any kiosk browser does. LZ 01 and LZ 02 are drawn on a stage of 960 × 540,
  LZ 03 on 1152 × 648; the page scales the stage to the screen.

## Quick start

You need Git, Bash, Node.js 24 with its npm 11 (the version World Monitor pins; the npm 10 that comes with
Node.js 22 rejects the lock file), and for the full stack Docker with Compose.

### Look at it with example data (no Docker)

```bash
git clone https://github.com/The-Geek-Freaks/lagezentrum-wall.git
cd lagezentrum-wall
scripts/assemble.sh                      # World Monitor at the pinned commit + overlay + patch -> ./source
(cd source && npm ci && npx vite build --config vite.wall.config.ts)
node demo/server.mjs                     # http://localhost:8791/?wall=map  ·  ?wall=ops  ·  ?wall=home
```

The demo server answers the wall's three requests from `demo/fixtures/` and moves every time in them to now.

### Run the real stack

```bash
scripts/assemble.sh
cp .env.example .env                     # fill in the five secrets, see the comments in the file
docker compose up -d --build             # first build takes a few minutes
```

Then open `http://<host>:8791/?wall=map` on the first television, `?wall=ops` on the second, `?wall=home` on the
third. LZ 01 and LZ 02 work at once. LZ 03 fills as soon as a reporter posts.

The stack starts with four of the five secrets, and the screens fill. Without the fifth, `WORLDMONITOR_RELAY_KEY`,
the app refuses the relay's warm-up calls (HTTP 401), so nothing keeps the news digest and the risk index warm
between the screens' requests.

## Settings

**In the address** (all optional):

| Parameter | Effect |
|---|---|
| `wall=map\|ops\|home` | which screen |
| `start=N` | open on page N instead of the first (to look at one page) |
| `ticker=0` · `fx=0` | no news ticker · no decorative movement, for weak sets |
| `schutz=0` | burn-in protection off; `schutz=zeit` shows the time signal right after loading, `schutz=vorhang` the band of light with every page |
| `ausschnitt=0…3` | LZ 01: hold one section of the map |
| `krisen=eine\|zwei` | LZ 02: force the crisis regions onto one page or two |
| `grau=5` | nothing but an even grey of that many per cent, to look for burn-in |
| `demo=incident\|open\|hint` | draw a sample outage, a known outage, or a note |

**In `.env` / `compose.yaml`:** `LZ_PORT` (8791), `LZ_INGEST_TOKEN` (what a reporter must send),
`LZ_SERVERS` (`id:address:NAME,…` — machines whose reachability the wall checks itself),
`LZ_REGIONAL_FEED` and `LZ_REGIONAL_NAME` (an RSS/Atom/RDF feed for the field "REGION" on LZ 02 and the name shown
with its headlines; the feed has to be on a public address, the API does not fetch from private ones; without a
feed the field has no headlines and keeps its waiting line), `DIGEST_WARM_ONLY` (leave at `full:en`).

**In the code,** because they are facts about a place: latitude and longitude for aircraft and rain radar
(`overlay/api/wall/outside.ts`), the same point for the attack map (`overlay/src/wall/page-attacks.ts`), the name
of the place among the world clocks (`overlay/src/wall/guard.ts`). The example values are Berlin.

**Written for one homelab and yours to change:** the seats of the agents around the hub
(`overlay/src/wall/page-agents.ts`), and the names of the network gear the network page looks for
(`overlay/src/wall/page-net.ts`).

## The seven rules of the design

1. **Area.** A fixed stage, scaled to the screen. Nothing that carries content below 12 px, no caption below 10 px, no text fainter than 6 : 1.
2. **A frame instead of a status bar.** Left a rail with one area per page; right, on LZ 03, the list of whose move it is.
3. **Fields.** Cut corners, a hairline edge, one-line headings in spaced capitals. No tabs, no cards with shadows.
4. **Instruments, not tables.** Every page has one main instrument that carries its most important value large.
5. **Colours mean something.** Cyan is a reading, yellow wants minding, red wants doing now, green says "in order", violet is stock and tasks.
6. **Movement.** Parts arrive once when a page comes up. At rest only steps move, all on one beat, because a television redraws its whole picture for every change.
7. **Nothing is cut off.** No ellipsis anywhere. A list leaves whole entries out and says how many; a field with few lines shares them over its height instead of leaving its lower third empty.

More, with the reasons and the measurements behind them: [docs/DESIGN.md](docs/DESIGN.md).

## Burn-in protection

Screens that show the same frame all day need it. All of it is in `overlay/src/wall/guard.ts`:

| | What | When |
|---|---|---|
| Shift | the whole picture stands 3 panel pixels beside its place, round a ring of eight | every 150 s, as a jump |
| Band of light | a soft band crosses the picture once in 3 s | every 30 min, with the next change of page |
| Map section | LZ 01 changes between the world and three regions | every 5 min, together with the target |
| Time signal | a mid-bright ground with dark type: the hour, and one line per screen | at the full hour, for 20 s |
| Test picture | `grau=5` | by hand |

Between its moments none of this runs: the shift is one changed transform, band and signal build their elements when due and remove them afterwards.

## Whose move it is

The right column of LZ 03 is computed on the server (`overlay/api/wall/_actions.ts`, tested in
`overlay/tests/wall-actions.test.mts`) from what the reporter posts. Every entry is one of three kinds and has a defined
way of going away again:

- **Du bist dran** (yours): only what the owner has to do or answer. The count and the red frame are about these alone.
- **Beachten** (worth knowing): nobody has to act; it ends with its source (a weather warning, a limit nearly used up).
- **… kümmert sich** (the agent's): it lies with the homelab's agent, or the agent has to judge it first.

A lasting state is not news: a window contact that has said "open" for days is a sensor to look at, not an open window;
air counts as "bad" only after ten minutes above the mark; a source that has gone silent drops out and is named instead.

## Checks

```bash
cd source
npx tsc --noEmit && npx tsc --noEmit -p tsconfig.api.json
node --import tsx --test tests/wall-actions.test.mts tests/wall-stories.test.mts tests/wall-rotation.test.mts tests/wall-incidents.test.mts
```

42 tests cover the list of actions, the placing of headlines (each story on one screen, crises only in the crisis
columns), the rotation of pages and the outage window.

## What it is not

- Not a product. It was built for one house in two days and published so others can take from it.
- The reporter that reads the author's homelab is not included; `docs/REPORTER.md` describes what yours has to post.
- Headlines are shown in German. English ones wait until something posts a translation to `/api/wall/translate`;
  without such a job the crisis columns and tickers stay empty rather than mixed.
- Measured on three Android TV sets (two by TCL, one by iFFALCON); loads on other sets will differ.

## Licence and origin

World Monitor is © its authors and licensed under the **GNU Affero General Public License v3.0 only**; so is everything
here ([LICENSE](LICENSE), [NOTICE.md](NOTICE.md)). If you run a changed version for others over a network, the AGPL
asks you to offer them your source.

Typefaces: Antonio and Barlow Semi Condensed (SIL Open Font License), installed from `@fontsource`.
Data: whatever your World Monitor instance reads (among others USGS, NASA EONET, GDACS and the news feeds configured
there); the wall's own endpoint adds aircraft from adsb.lol and the rain radar of the German weather service (DWD).
The dot map is computed from World Monitor's country outlines (`overlay/lagezentrum/tools/weltmaske.py`).

Deutsch: [README.de.md](README.de.md)
