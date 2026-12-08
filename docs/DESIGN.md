# The design, and why it is the way it is

The wall is read from three to five metres, by people who are doing something else. It runs on televisions whose
processors are weak and whose panels remember what they show. Seven rules follow from that.

## 1. Area

A fixed stage in CSS pixels, scaled to the screen: 960 × 540 for the two screens that hang further away, 1152 × 648
for the one beside the desk (which shows more, smaller). Nothing that carries content is smaller than 12 px, no
caption in capitals smaller than 10 px, and the faintest text colour still has about 6 : 1 against its ground.
The fainter greys are for tick marks and grids only.

## 2. A frame instead of a status bar

Down the left edge runs a rail with one area per page. The area that is up is filled, and its shadow runs out step by
step with the time the page stays. A dot on an area says that its page holds something open.

On the third screen the right edge belongs to the list of whose move it is, always visible, whatever page is up:
red before yellow before blue, with a red frame as soon as something is the owner's.

## 3. Fields

A field has a cut corner top right and bottom left and a one-pixel edge. Its heading is one line: a bar, spaced
capitals, and a short note on the right. No tabs, no shadows, no rounded cards.

## 4. Instruments, not tables

Every page has one main instrument that carries its most important value large: the arc of the day, the dial of the
quota, the flow of power, the ring of refused connections, the map. Tables are what is left over.

## 5. Colours mean something

| Colour | Meaning |
|---|---|
| Cyan | a reading |
| Yellow | wants minding; also the sun and load |
| Red | wants doing now |
| Green | "in order", only on lamps and short words |
| Violet | stock and tasks |

Nothing flashes because it is red. An entry flashes for ten minutes after it appeared, then it stands still.

## 6. Movement

A television redraws its whole picture whenever anything on the page changes, and on these sets that costs more
than the page itself. So:

- Parts **arrive once** when a page comes up, one after the other, 70 ms apart; arcs draw themselves, bars fill.
- **At rest only steps move**, and all steps fall on one beat (`overlay/src/wall/beat.ts`): 25 a second on the screens with a
  news ticker, five a second on the third. Free-running animations took 76 % of a core for the renderer on the first
  screen; on the beat it was 9 %.
- What moves is moved by `transform` or `opacity` on a layer of its own. Moving dashes on a line made the television
  draw the whole power flow again five times a second (62 % of a core against 16 % at rest); two points of light
  moved by transform do the same job.
- The news ticker is the single most expensive thing on a screen, about a quarter of a core even at 25 steps a second.
  A CSS mask over it made the set blend one more surface with every step; two small covers at its ends fade it instead.
- The first screen was a canvas map of filled country shapes at 62 % of a core. As a field of dots drawn once
  (`overlay/src/wall/dotmap.ts`) it takes 24 %.

## 7. Nothing is cut off

No ellipsis, anywhere. A name that does not fit gets a shorter name. A list that is too long leaves whole entries
out (`fitChildren` in `overlay/src/wall/parts.ts`) and says how many. A headline is shown whole or not at all.

The other half of the rule: **no field with an empty lower third.** A field with few lines shares them over its
height; the crisis columns take the largest type in which every story still fits, give the region with less to say a
narrower column, and leave the height they do not need to the map.

## Things learnt the hard way

- **`hidden` does not hide a row with its own `display`.** The browser's rule for the attribute is weaker than any
  rule of your stylesheet. `[hidden] { display: none !important }` belongs at the top of the sheet.
- **A lasting state is not news.** A contact that has said "open" for a week, a battery empty for a month: they
  belong on their page as states, not in the list of things to do.
- **A value that does not change may be a sensor that has stopped.** Carry the time of the last report with every
  reading, and show the age.
- **Measure a list after its typeface has arrived**, and again whenever one arrives later (`onFonts` in `overlay/src/wall/ui.ts`).
- **Word lists cannot tell a crisis from a headline that mentions one.** They were tightened three times and each new
  digest found another exception. A verdict per headline from whatever translates it is the only thing that held.
