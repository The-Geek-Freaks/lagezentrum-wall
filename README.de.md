# Lagezentrum Wall

**Ein Lagezentrum für drei Fernseher: die Welt, die Nachrichten und das eigene Haus – gebaut auf [World Monitor](https://github.com/koala73/worldmonitor).**

Drei Bildschirme, die niemand bedient. Sie hängen an der Wand, laufen Tag und Nacht und werden vom Sofa aus gelesen:
keine Maus, kein Scrollen, keine Dialoge und nie eine Fehlermeldung im Bild.

![Die drei Schirme mit Beispieldaten](docs/images/wall.png)

| Schirm | Adresse | Was er zeigt |
|---|---|---|
| **LZ 01** Globale Lage | `/?wall=map` | Die Welt als Punktkarte mit Tag und Nacht, Krisenherden, Erdbeben, Stürmen und Militärflügen. Eine Zielmarke besucht ein Ereignis nach dem anderen, ein Fenster erzählt es. |
| **LZ 02** Nachrichten | `/?wall=ops` | Seiten im Wechsel: Leitmeldungen mit Länderindex und Märkten, die Krisenregionen unter ihrer Karte, woher abgewiesene Verbindungen kommen, das Protokoll der Firewall. |
| **LZ 03** Haus und Homelab | `/?wall=home` | Sieben Seiten (Tag, KI, Energie, Netz, Haus, Server, Draußen) zwischen einer Leiste links und einer Spalte rechts, die sagt, **wer dran ist**: du, niemand, oder der Agent. |

Alle Bilder in diesem Repository zeigen **erfundene Beispieldaten** (`demo/`): Ort, Namen, Schlagzeilen und jede Zahl des Hauses.

> Kein Angebot von World Monitor und nicht mit dem Projekt verbunden. Hier liegt nur, was die Wand hinzufügt, und ein kleiner Patch.

## Aufbau

- **World Monitor** liefert Nachrichtenauszug, Länderindex, Erdbeben, Naturereignisse, Flüge und Kurse. Die Wand nutzt nur Quellen ohne Schlüssel und ohne Konto.
- **`overlay/`** ist, was dieses Projekt hinzufügt: die Oberfläche (`src/wall`, reines TypeScript und CSS), ihre API (`api/wall`), die gemeinsamen Typen, Tests und der Docker-Stapel (`lagezentrum/`).
- **`patches/worldmonitor.patch`** ist, was es an World Monitor ändert: zwei Schriftpakete und zwei Dinge im Relay. Ein Schalter hält ihn davon ab, Nachrichtenauszüge in sechzig Sprachen aufzuwärmen, die niemand liest, und seine Aufwärm-Abrufe gehen an die eigene API statt an die Cloud von World Monitor.
- **Ein Melder** ist deine Sache: ein kleiner Dienst bei dir, der dein Haus kennt und alle zwei Minuten meldet, was er weiß ([docs/REPORTER.md](docs/REPORTER.md)). Der Melder des Autors ist nicht enthalten.
- **Die Fernseher** brauchen nur einen Browser, der eine Adresse bildschirmfüllend öffnet.

## Schnellstart

Nötig: Git, Bash, Node.js 24 mit seinem npm 11 (die Version, die World Monitor festlegt; das npm 10 von Node.js 22 lehnt die Paketsperre ab), für den ganzen Stapel Docker mit Compose.

```bash
git clone https://github.com/The-Geek-Freaks/lagezentrum-wall.git
cd lagezentrum-wall
scripts/assemble.sh                      # World Monitor am festen Commit + overlay + Patch -> ./source
(cd source && npm ci && npx vite build --config vite.wall.config.ts)
node demo/server.mjs                     # http://localhost:8791/?wall=map  ·  ?wall=ops  ·  ?wall=home
```

Der Demo-Server beantwortet die drei Abrufe der Wand aus `demo/fixtures/` und schiebt jede Zeit darin auf jetzt.

Der echte Stapel:

```bash
scripts/assemble.sh
cp .env.example .env                     # fünf Geheimnisse eintragen, siehe Kommentare in der Datei
docker compose up -d --build
```

LZ 01 und LZ 02 laufen sofort. LZ 03 füllt sich, sobald ein Melder meldet.

Der Stapel startet schon mit vier der fünf Geheimnisse, und die Schirme füllen sich. Ohne das fünfte, `WORLDMONITOR_RELAY_KEY`, weist die App die Aufwärm-Abrufe des Relays ab (HTTP 401); dann hält nichts den Nachrichtenauszug und den Länderindex zwischen den Abrufen der Schirme warm.

## Einstellungen in der Adresse

| Parameter | Wirkung |
|---|---|
| `wall=map\|ops\|home` | welcher Schirm |
| `start=N` | auf Seite N beginnen |
| `ticker=0` · `fx=0` | ohne Laufband · ohne schmückende Bewegung |
| `schutz=0` | Einbrennschutz aus; `schutz=zeit` zeigt das Zeitzeichen gleich nach dem Laden, `schutz=vorhang` den Lichtvorhang bei jedem Seitenwechsel |
| `ausschnitt=0…3` | LZ 01: einen Kartenausschnitt festhalten |
| `krisen=eine\|zwei` | LZ 02: Krisenregionen auf einer Seite oder auf zweien |
| `grau=5` | nur ein gleichmäßiges Grau dieser Helligkeit in Prozent, um Eingebranntes zu sehen |
| `demo=incident\|open\|hint` | eine Beispiel-Störung, eine bekannte Störung oder einen Hinweis zeichnen |

Weitere Stellschrauben (Umgebungsvariablen, der Ort, was für ein einzelnes Homelab geschrieben wurde) stehen in der [englischen README](README.md#settings).

## Die sieben Regeln der Gestaltung

1. **Fläche.** Eine feste Bühne, auf den Schirm skaliert. Inhalt nie unter 12 px, Beschriftung nie unter 10 px, kein Text schwächer als 6 : 1.
2. **Rahmen statt Statusleiste.** Links eine Leiste mit einer Fläche je Seite; rechts auf LZ 03 die Liste, wer dran ist.
3. **Felder.** Abgeschrägte Ecken, Haarlinie als Rand, einzeilige Überschrift in gesperrten Versalien.
4. **Instrumente statt Tabellen.** Jede Seite hat ein Hauptinstrument, das ihren wichtigsten Wert groß trägt.
5. **Farben mit Bedeutung.** Cyan ist ein Messwert, Gelb will beachtet werden, Rot will jetzt getan werden, Grün heißt „in Ordnung“, Violett ist Bestand und Aufgabe.
6. **Bewegung.** Teile treten einmal auf, wenn eine Seite kommt. Im Stand bewegen sich nur Schritte, alle im selben Takt, weil ein Fernseher für jede Änderung das ganze Bild neu zeichnet.
7. **Nichts abschneiden.** Kein „…“. Eine Liste lässt ganze Einträge weg und sagt, wie viele; ein Feld mit wenigen Zeilen teilt sie über seine Höhe auf.

Mit Begründungen und Messwerten: [docs/DESIGN.md](docs/DESIGN.md) (englisch).

## Einbrennschutz

| | Was | Wann |
|---|---|---|
| Umlauf | das ganze Bild steht 3 Bildpunkte neben seinem Platz, reihum auf acht Plätzen | alle 150 s, als Sprung |
| Lichtvorhang | ein weicher Streifen läuft einmal in 3 s über das Bild | alle 30 min, beim nächsten Seitenwechsel |
| Kartenausschnitt | LZ 01 wechselt zwischen der Welt und drei Regionen | alle 5 min, zusammen mit dem Ziel |
| Zeitzeichen | mittelheller Grund, dunkle Schrift: die Stunde und eine Zeile je Schirm | zur vollen Stunde, 20 s |
| Prüfbild | `grau=5` | von Hand |

## Was es nicht ist

- Kein Produkt. Es wurde in zwei Tagen für ein Haus gebaut und veröffentlicht, damit andere sich bedienen können.
- Die Oberfläche ist deutsch. Englische Schlagzeilen warten, bis etwas eine Übersetzung an `/api/wall/translate` meldet.
- Gemessen an drei Android-TV-Geräten; auf anderen Geräten liegt die Last anders.

## Lizenz und Herkunft

World Monitor steht unter der **GNU Affero General Public License v3.0 only**, alles hier ebenso
([LICENSE](LICENSE), [NOTICE.md](NOTICE.md)). Wer eine geänderte Fassung anderen über ein Netz anbietet, muss ihnen nach der AGPL den Quelltext anbieten.
