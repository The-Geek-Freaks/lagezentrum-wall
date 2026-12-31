# Lagezentrum Wall v1.0.2

Example names in place of the author's own. What the wall does is unchanged.

## Changed

- **Network page and demo data.** They named the author's router and switch models. The wireless nodes are now
  `ASUS Node 1` and `ASUS Node 2`, the switches of the demo `MikroTik Switch 1` and `MikroTik Switch 2`.
- **House page.** It showed the air of one room under that room's own name. The room is now called `Büro`, in the
  page, in the rule that asks for fresh air and in its test.
- **Comments and a test.** Two comments and a test used the name of a real storage pool; another comment named
  the model of a television.
- **Demo data.** The demo has a room called `Büro`, so its house page shows that room's temperature next to the
  air. The school holidays of the demo follow the example place.
- **The picture of the house page** in the README is drawn again from this version.

## If you installed before 31 December 2026 and use your own data

The wall finds these by name, so keep your names or change them in one place each:

- wireless nodes: the list in `overlay/src/wall/page-net.ts`
- the room whose air the house page shows: `overlay/src/wall/page-house.ts` and `overlay/api/wall/_actions.ts`

## History made again

On 31 December 2026 the history of this repository was made again, so that the earlier versions carry the same
example names: `main` and the tags `v1.0.0`, `v1.0.1` and `v1.0.2` point to new commits. A clone made before
that date no longer shares its history with this repository; clone it again.

## Checked before release

On Linux with Docker 29 and Compose 5, from this tree: all images build. Under Node.js 24 the demo builds, both
type checks pass and so do the 42 tests.
