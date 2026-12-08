"""Die Welt als Raster fuer die Punktkarte der Wand: je Zelle das Land, das sie ueberwiegend bedeckt.

Erzeugt src/wall/welt-data.ts aus den Laenderumrissen des Forks (public/data/countries.geojson). 160 x 64 Zellen,
Breite 80 Grad Nord bis 56 Grad Sued, abstandstreu. Eine Zelle ist Land, wenn sie zu mehr als gut vier Zehnteln von
Laendern bedeckt ist; sie gehoert dem Land mit dem groessten Anteil. So faerbt die Laenderform und kein Rechteck.

Aufruf (Pillow noetig, sonst nichts):
    python -I -B lagezentrum/tools/weltmaske.py public/data/countries.geojson src/wall/welt-data.ts
"""
import json
import sys
from collections import Counter
from pathlib import Path

from PIL import Image, ImageDraw

source, target = Path(sys.argv[1]), Path(sys.argv[2])
COLS, ROWS, LAT_TOP, LAT_BOTTOM = 160, 64, 80.0, -56.0
SCALE = 4            # groesser zeichnen, dann je Zelle auszaehlen
LAND_SHARE = 0.43    # so viel einer Zelle muss Land sein
# Umrisse, die im Datensatz ohne Laenderkuerzel stehen.
BY_NAME = {"France": "FR", "Norway": "NO", "Kosovo": "XK", "Somaliland": "SO", "Northern Cyprus": "CY"}

features = json.loads(source.read_text(encoding="utf-8"))["features"]
codes: list[str] = []
# Mitte des groessten Umrisses je Land, fuer die Laender, die keine einzige Zelle bekommen.
middles: dict[str, tuple[float, float]] = {}
image = Image.new("I", (COLS * SCALE, ROWS * SCALE), 0)
draw = ImageDraw.Draw(image)


def point(lon: float, lat: float) -> tuple[float, float]:
    return ((lon + 180.0) / 360.0 * COLS * SCALE, (LAT_TOP - lat) / (LAT_TOP - LAT_BOTTOM) * ROWS * SCALE)


for feature in features:
    geometry = feature.get("geometry")
    if not geometry or geometry.get("type") not in ("Polygon", "MultiPolygon"):
        continue
    properties = feature.get("properties") or {}
    code = str(properties.get("ISO3166-1-Alpha-2") or "")
    if len(code) != 2 or not code.isalpha():
        code = BY_NAME.get(str(properties.get("name") or ""), "")
    if not code:
        code = "ZZ"   # Land ohne Kuerzel: bleibt Land, gehoert aber keinem
    codes.append(code.upper())
    polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    widest = 0.0
    for polygon in polygons:
        ring = [point(lon, lat) for lon, lat in polygon[0]]
        if len(ring) >= 3:
            draw.polygon(ring, fill=len(codes))
        lons = [lon for lon, _ in polygon[0]]
        lats = [lat for _, lat in polygon[0]]
        size = (max(lons) - min(lons)) * (max(lats) - min(lats))
        if size >= widest and code != "ZZ":
            widest = size
            middles[code.upper()] = (round((max(lons) + min(lons)) / 2, 1), round((max(lats) + min(lats)) / 2, 1))

pixels = image.load()
rows: list[str] = []
land = 0
owners: Counter = Counter()
for row in range(ROWS):
    line = []
    for col in range(COLS):
        seen: Counter = Counter()
        for y in range(row * SCALE, (row + 1) * SCALE):
            for x in range(col * SCALE, (col + 1) * SCALE):
                if pixels[x, y]:
                    seen[pixels[x, y]] += 1
        if sum(seen.values()) >= LAND_SHARE * SCALE * SCALE:
            code = codes[seen.most_common(1)[0][0] - 1]
            line.append(code)
            land += 1
            owners[code] += 1
        else:
            line.append("..")
    rows.append("".join(line))

body = ",\n".join(f"    '{row}'" for row in rows)
target.write_text(
    "/**\n"
    " * The world as a grid for the dot map: for every cell the country that covers most of it, '..' for sea.\n"
    f" * {COLS} by {ROWS} cells, latitude {LAT_TOP:.0f} north to {abs(LAT_BOTTOM):.0f} south, equirectangular. Generated from the fork's own country\n"
    " * outlines (public/data/countries.geojson) by lagezentrum/tools/weltmaske.py; do not edit by hand.\n"
    " */\n"
    "export const WELT = {\n"
    f"  cols: {COLS},\n  rows: {ROWS},\n  top: {LAT_TOP:.0f},\n  bottom: {LAT_BOTTOM:.0f},\n"
    "  /** One string a row, two letters a cell. */\n"
    f"  cells: [\n{body},\n  ],\n"
    "  /** Countries too small for a cell of their own: longitude and latitude of their middle. */\n"
    f"  small: {json.dumps({code: list(middle) for code, middle in sorted(middles.items()) if code not in owners and LAT_BOTTOM < middle[1] < LAT_TOP}, separators=(',', ':'))} as Record<string, readonly [number, number]>,\n"
    "} as const;\n",
    encoding="utf-8", newline="\n")
print("cells", COLS * ROWS, "land", land, "countries", len(owners), "bytes", target.stat().st_size)
print("largest", owners.most_common(8), "| DE", owners["DE"], "FR", owners["FR"], "BE", owners["BE"], "TR", owners["TR"], "US", owners["US"], "GB", owners["GB"])
