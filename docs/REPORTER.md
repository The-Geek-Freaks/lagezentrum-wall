# Feeding the third screen: the reporter

LZ 01 and LZ 02 live on World Monitor's data. LZ 03 shows **your** house, and the wall does not go looking for it:
a small job on your side, the reporter, collects what it knows and posts it. The author's reporter is 1,900 lines of
Python that read one particular homelab and is not part of this repository. This page says what yours has to send.

## The call

```
POST /api/wall/status
X-Lagezentrum-Token: <LZ_INGEST_TOKEN from .env>
Content-Type: application/json

{ "agents": { … }, "containers": { … }, "weather": { … }, … }
```

- Every two minutes is a good pace. A report older than six minutes makes the wall say so ("MELDER STILL").
- The body may be up to 48,000 characters. Every section is optional; send what you have.
- The wall validates and bounds every field (`parseReport` in `overlay/api/wall/status.ts`) and keeps the last
  report in Redis. What it shows is `GET /api/wall/status`: your report plus what the wall works out itself
  (which servers answer, the list of actions, outages).

Three smaller calls to the same address, same header:

| Body | Effect |
|---|---|
| `{"personal": "hide"}` / `{"personal": "show"}` | takes appointments, tasks, orders and the watch's figures off the wall (visitors) and brings them back |
| `{"known": ["<incident id>"]}` | marks an outage as known: no window, no alarm |
| `{"forget": ["<incident id>"]}` | takes that mark away |

## The sections

The shapes are the interfaces in `overlay/shared/wall-frame.ts`; the parsers in `overlay/api/wall/status.ts` are the
last word on names, bounds and defaults. `demo/fixtures/status.json` is a complete example of what the wall then serves.

| Section | Page | What it carries |
|---|---|---|
| `agents` | KI, right column | one entry per agent: `state` (`ok`, `busy`, `idle`, `down`), a short `detail` |
| `containers`, `containersAgeS` | Server | per machine how many containers run and how many should |
| `incidents` | all screens | open faults with `severity` (`warn`, `crit`), `owner` (who looks at it) and `acute`; a critical one raises the window on all three screens |
| `local` | LZ 02 strip, Tag | official weather warnings for the place, the homelab's own urgent findings |
| `weather` | Tag | now, the hours of two days, the next days |
| `agenda` | Tag | bin pickups, deadlines, holidays |
| `personal` | Tag, KI | appointments, tasks, the watch's figures, open orders (`waiting`: the owner has to answer) |
| `energy`, `flow` | Energie | the meter's course over 24 hours; the grid, the storage units and what they give to the house right now |
| `house` | Haus | air, doors and windows with `since`, lamps, rooms with their course of the day, weak batteries with `since` |
| `lab` | Server | volumes with fill level and trend, backups with age and limit, disks, the largest datasets |
| `net`, `metrics` | Netz | the lines with delay, loss and a day's course; switches, uptimes, how many devices the firewall sees |
| `defense`, `dns` | Netz, LZ 02 | refused connections by hour, port, country; the DNS filter's counts |
| `cluster`, `forge`, `limits` | KI | a phone cluster, the machine the local models run on, how far a model quota is used up |
| `haUpdates`, `sources` | right column | the home automation's updater; how fresh each file behind the list of actions is |

## What the wall makes of it

- **The list of actions** (`overlay/api/wall/_actions.ts`). Three kinds: the owner's, worth knowing, the agent's. The rules
  are in the README of this repository and in the tests (`overlay/tests/wall-actions.test.mts`), with one case per rule.
- **Ages.** A figure says from when it is, and steps back when it is older than twice the pace of its source.
  Send the time of a reading with the reading (`measuredAt`, `syncedAt`, `reportedAt`, `since`).
- **"Since" is yours to remember.** A home automation forgets since when a contact is open whenever it reloads an
  integration. Keep that memory in the reporter: a remembered state holds until the device explicitly says the
  opposite, never because the device was silent for a round.
- **A sensor that has stopped is not a reading.** Send when a sensor last reported, not only its value; the wall then
  says "silent since …" instead of showing a number from last night.

## Translations

`GET /api/wall/translate` lists the English headlines now on the wall that have no German text yet;
`POST /api/wall/translate` (same token) takes `{ "items": [ { "id", "de", "crisis"?, "region"?, "level"? } ] }`.
The three optional fields are the translating model's own verdict on the headline and overrule the wall's word lists.
