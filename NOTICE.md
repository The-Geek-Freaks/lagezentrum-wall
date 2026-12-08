# Notice

Lagezentrum Wall is a set of additions to **World Monitor** (https://github.com/koala73/worldmonitor),
which is licensed under the GNU Affero General Public License v3.0 only (AGPL-3.0-only).

- `overlay/` holds files this project adds to a World Monitor source tree.
- `patches/worldmonitor.patch` holds this project's changes to files of World Monitor.
- `UPSTREAM` names the commit of World Monitor both were made for.
- `scripts/assemble.sh` puts the three together.

Everything in this repository is offered under the same licence, AGPL-3.0-only (see `LICENSE`).
World Monitor's own code is not redistributed here; it is fetched from its repository when you assemble.

This project is not an offering of World Monitor and is not affiliated with it. "World Monitor" is the
name of that project and is used here only to say what this work builds on.

Typefaces used by the wall (installed as npm packages by the patch): Antonio and Barlow Semi Condensed,
both under the SIL Open Font License 1.1.

The example data under `demo/fixtures/` is invented, except for public facts kept from the day it was made
(earthquakes, natural events, a country index, market quotes), which come from World Monitor's public sources.
`overlay/tests/fixtures/` holds a sample of public news headlines of 7 December 2026 used by the tests.
