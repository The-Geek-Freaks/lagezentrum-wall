// Lagezentrum fork: one entry per event, and each entry on one screen only.
// Run: node --import tsx --test tests/wall-stories.test.mts

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { allocate, buildStories, toldInGerman, type RawItem } from '../api/wall/_stories.ts';
import { parseFeed } from '../api/wall/_feeds.ts';

const now = Date.UTC(2026, 11, 7, 14, 0, 0);

function item(title: string, source: string, category: string, level: RawItem['level'] = 3, score = 60): RawItem {
  return { title, source, category, level, score, alert: false, publishedAt: now - 3_600_000 };
}

const items: RawItem[] = [
  item("Elon Musk's Tesla and SpaceX call off talks over mega-merger", 'BBC World', 'europe'),
  item('Tesla, SpaceX call off merger talks over valuation deadlock', 'Reuters World', 'politics'),
  item('Tesla and SpaceX call off merger talks', 'AP News', 'us'),
  item('UK to deliver major Storm Shadow missile package to Ukraine', 'Ukrinform', 'europe'),
  item('UK to deliver "significant" package of Storm Shadow missiles to Ukraine', 'Ukrainska Pravda EN', 'europe'),
  item('Iran says US sanctions won’t increase Washington’s diplomatic leverage', 'Al Arabiya', 'middleeast', 3, 98),
  item('Who is Gadi Eisenkot? The ex-war cabinet member set to unseat Benjamin Netanyahu', 'Dhaka Tribune', 'asia'),
  item('Nvidia shares fall 7% after delay to quarterly report', 'Financial Times', 'finance', 1),
];

test('copies of one event fold into a single story that counts its other sources', () => {
  const stories = buildStories(items, now, 48, 'en');
  const tesla = stories.filter((story) => story.title.includes('Tesla'));
  assert.equal(tesla.length, 1);
  assert.equal(tesla[0]?.more, 2);
  assert.equal(stories.filter((story) => story.title.includes('Storm Shadow')).length, 1);
  assert.equal(stories.length, 5);
});

test('items older than the cut-off are left out', () => {
  const old = { ...item('Flood closes the coastal road for a third day', 'AP News', 'asia'), publishedAt: now - 60 * 3_600_000 };
  assert.equal(buildStories([old], now, 48, 'en').length, 0);
});

test('a German headline suppresses the English story about the same event, on two shared names', () => {
  const stories = buildStories(items, now, 48, 'en');
  const told = toldInGerman(stories, [
    'Tesla und SpaceX beenden Fusionsgespräche',
    'Israel: Eisenkots wackeliges Regierungskonstrukt',
    'Nvidia-Affäre zieht weitere Kreise',
  ]);
  const suppressed = stories.filter((story) => told.has(story.id)).map((story) => story.title);
  assert.equal(suppressed.length, 1);
  assert.match(suppressed[0] ?? '', /Tesla/);
});

test('every story is placed once: region first, then hotspot, then a ticker', () => {
  const stories = buildStories(items, now, 48, 'en');
  const board = allocate(stories, [
    { id: 'tehran', pattern: /\b(?:iran|tehran)\b/i },
    { id: 'kyiv', pattern: /\b(?:ukraine|kyiv)\b/i },
  ]);
  const placed = [...board.regions.values()].flat()
    .concat([...board.hotspotStories.values()], board.tickerWorld, board.tickerBusiness)
    .map((story) => story.id);
  assert.equal(new Set(placed).size, placed.length);
  // The Iran story sits in its region column, so the Tehran hotspot shows none.
  assert.ok((board.regions.get('middleeast') ?? []).some((story) => story.title.includes('Iran')));
  assert.equal(board.hotspotStories.has('tehran'), false);
  // The map's window may still say it: the region's story that names the place is kept as its echo.
  assert.match(board.hotspotEchoes.get('tehran')?.[0]?.title ?? '', /Iran/);
  assert.match(board.hotspotEchoes.get('kyiv')?.[0]?.title ?? '', /Ukraine/);
  assert.ok(board.tickerBusiness.some((story) => story.title.includes('Nvidia')));
});

test('a business story stays for the business ticker even when a hotspot names it', () => {
  const stories = buildStories(items, now, 48, 'en');
  const board = allocate(stories, [{ id: 'silicon-valley', pattern: /nvidia/i }]);
  assert.equal(board.hotspotStories.has('silicon-valley'), false);
  assert.ok(board.tickerBusiness.some((story) => story.title.includes('Nvidia')));
});

test('RSS and Atom entries are read with title, time and feed order', () => {
  const rss = '<rss><channel><title>Feed</title>'
    + '<item><title><![CDATA[Brand in Pipeline &amp; Hafen]]></title><pubDate>Mon, 07 Dec 2026 15:12:47 +0100</pubDate></item>'
    + '<item><title>Zweite Meldung</title><pubDate>Mon, 07 Dec 2026 14:00:00 +0100</pubDate></item></channel></rss>';
  const fromRss = parseFeed(rss, 'Tagesschau');
  assert.deepEqual(fromRss.map((entry) => [entry.title, entry.rank]), [['Brand in Pipeline & Hafen', 0], ['Zweite Meldung', 1]]);
  assert.equal(fromRss[0]?.publishedAt, Date.parse('2026-12-07T14:12:47Z'));

  const atom = '<feed><title>heise</title><entry><title type="html">TeamViewer: Kritische L&#252;cke</title>'
    + '<updated>2026-12-07T14:15:00.000Z</updated></entry></feed>';
  assert.deepEqual(parseFeed(atom, 'heise Security').map((entry) => entry.title), ['TeamViewer: Kritische Lücke']);
});

// ── The wall's second look, measured on a real digest (7 December 2026, 334 items) ──

import { readFileSync } from 'node:fs';
import { isWallNews, tidyTitle } from '../api/wall/_stories.ts';
import { headline } from '../src/wall/format.ts';

type FixtureRow = [title: string, source: string, category: string, level: RawItem['level'], score: number, alert: number, ageMinutes: number];
const digest: RawItem[] = (JSON.parse(readFileSync(new URL('./fixtures/wall-digest-2026-12-07.json', import.meta.url), 'utf8')) as FixtureRow[])
  .map(([title, source, category, level, score, alert, ageMinutes]) => ({ title, source, category, level, score, alert: alert === 1, publishedAt: now - ageMinutes * 60_000 }));

test('the same event in other words is one story on the wall', () => {
  const stories = buildStories(digest, now, 48, 'en', true);
  const about = (pattern: RegExp) => stories.filter((story) => pattern.test(story.title));
  // Eight newsrooms, five wordings, three categories.
  assert.equal(about(/SpaceX/).length, 1);
  assert.ok((about(/SpaceX/)[0]?.more ?? 0) >= 8);
  // "Storm Shadow", "long-range missiles", "new delivery": one delivery.
  assert.equal(about(/Storm Shadow|long-range missiles/).length, 1);
  assert.equal(about(/Mexico.*(election|electoral)/).length, 1);
  assert.equal(about(/Letterboxd/).length, 1);
  assert.equal(about(/Nigeria.*Ebola|Ebola.*Nigeria/).length, 1);
  // The strict test alone leaves these apart.
  assert.ok(buildStories(digest, now, 48, 'en').filter((story) => /SpaceX/.test(story.title)).length > 1);
});

test('different events with common words stay apart', () => {
  const stories = buildStories(digest, now, 48, 'en', true);
  const titles = stories.map((story) => story.title);
  assert.ok(titles.includes('Iran says US sanctions won’t increase Washington’s diplomatic leverage'));
  assert.ok(titles.includes('Iran nuclear chief says supreme leader does not allow nuclear talks'));
  assert.ok(titles.includes('Russia demands NATO withdraw troops from Central and Eastern Europe at Vienna talks'));
  assert.ok(titles.includes('EU dangles security architecture to draw Russia into peace talks'));
  // Ebola in Congo is not the end of Ebola in Nigeria.
  assert.ok(titles.includes('Deadly fighting derails Ebola response in DR Congo'));
});

test('what is no headline for the wall is left out, and live-blog tails go', () => {
  for (const title of [
    'War on Gaza - War on Gaza',
    'Man United win at last after fans protest',
    '‘The Odyssey’ dominates Golden Globes nominations, ‘Digger’ rebounds and ‘Beef’ leads in TV',
    'COMMENTARY: Tracking mosquito borne outbreaks early across Dominica and the Eastern Caribbean',
    'Juicio contra Jean André Pumarol entra en su etapa final con últimos tres testigos',
    'Haiti - News : Zapping...',
    'Kalshi Promo Code SBWIRE55 | $55 Bonus for MNF, College Football Playoffs',
    'Glycogen Storage Disease Market to Expand During the Forecast Period (2026-2036) | DelveInsight',
    'Programme overview',
  ]) assert.equal(isWallNews(title), false, title);
  for (const title of [
    'Israel strikes Iran',
    'Macron en route to Kyiv as talks on security guarantees resume',
    'Thousands flood Mexico streets in protest over election rules',
    'Yemen : Gov’t Forces Repel Houthi Infiltration South-West of Taiz, Airstrikes Target Militia Positions',
  ]) assert.equal(isWallNews(title), true, title);
  assert.equal(
    tidyTitle('UK to provide more Storm Shadow missiles to Ukraine, as Zelenskyy meets with Burnham and Prince of Wales – UK politics live'),
    'UK to provide more Storm Shadow missiles to Ukraine, as Zelenskyy meets with Burnham and Prince of Wales',
  );
  const stories = buildStories(digest, now, 48, 'en', true);
  assert.equal(stories.filter((story) => /\blive$/i.test(story.title)).length, 0);
});

test('a business story reported from several continents goes to the business page', () => {
  const merger = [
    item('Tesla, SpaceX suddenly end mega-merger talks over valuation deadlock', 'Reuters Business', 'finance', 1),
    item('Tesla, SpaceX suddenly end mega-merger talks over valuation deadlock', 'Express Tribune', 'asia', 1),
    item('SpaceX and Tesla terminate merger talks after valuation clash', 'CNBC', 'finance', 1),
    item('SpaceX, Tesla end merger talks after failing to agree on valuation', 'ABC News', 'us', 1),
  ];
  assert.equal(buildStories(merger, now, 48, 'en', true)[0]?.category, 'finance');
  // Twice in one region: it is that region's story.
  const regional = [...merger, item('Tesla, SpaceX call off merger discussions, regulatory filing says', 'CBS News', 'us', 1), item('Tesla, SpaceX end merger talks', 'NBC News', 'us', 1)];
  assert.equal(buildStories(regional, now, 48, 'en', true)[0]?.category, 'us');
});

test('a headline that is too long ends at a clause, not in the middle of a thought', () => {
  const long = 'UK to provide more Storm Shadow missiles to Ukraine, as Zelenskyy meets with Burnham and the Prince of Wales in London on Monday';
  assert.equal(headline(long, 118), 'UK to provide more Storm Shadow missiles to Ukraine, as Zelenskyy meets with Burnham');
  assert.equal(headline('Short enough', 40), 'Short enough');
  // No break to end at: cut at a word and say so.
  assert.equal(headline('Supercalifragilistic negotiations continue without any visible sign of progress whatsoever', 40), 'Supercalifragilistic negotiations…');
});

// ── Crisis regions: by what the headline is about, crises only, one story per topic ──

import { germanHeadlines, isCrisis, regionOfTitle } from '../api/wall/_stories.ts';

test('a headline goes to the region it is about, not to where its newsroom sits', () => {
  // Reported by a Central Asian desk, a Bangkok paper and a Malaysian one.
  assert.equal(regionOfTitle('Iran nuclear chief says supreme leader does not allow nuclear talks', 'asia'), 'middleeast');
  assert.equal(regionOfTitle('Amnesty awards rights prize to critics of Israel’s Gaza war', 'asia'), 'middleeast');
  assert.equal(regionOfTitle('AfD surges in eastern Germany ahead of state vote', 'asia'), 'europe');
  assert.equal(regionOfTitle('Afghan authorities say Pakistani airstrike kills 3 security personnel in southwest', 'middleeast'), 'asia');
  // The United States act everywhere: the other place is what the story is about.
  assert.equal(regionOfTitle('Trump says he will invite Zelenskyy to the G20 summit', 'us'), 'europe');
  assert.equal(regionOfTitle('Iran says US sanctions won’t increase Washington’s diplomatic leverage', 'us'), 'middleeast');
  // No place named: the feed's own group, when that is a region.
  assert.equal(regionOfTitle('Liberals take seats from Conservatives in hotly contested byelections', 'us'), 'us');
  assert.equal(regionOfTitle('What it means for us all when the rivers run dry', 'politics'), null);
  // As many places of one region as of another: the feed's group decides.
  assert.equal(regionOfTitle('HRW: UAE trained Colombian mercenaries for Sudan war', 'middleeast'), 'middleeast');
});

test('a region column holds crises only, and one story per topic', () => {
  const night = [
    item('Haiti gangs torch police stations in Port-au-Prince, dozens killed', 'AP News', 'latam', 4, 80),
    item('Dozens killed as gangs torch police stations across Haitian capital', 'Reuters', 'us', 4, 78),
    item('Thousands protest in Mexico City over new election rules', 'Reuters', 'latam', 3, 60),
    item('Mexico raises minimum wage for 2027 despite inflation concerns', 'Reuters', 'latam', 3, 55),
    item('US inspections of Mexican avocados resume after brief suspension', 'AP News', 'latam', 3, 50),
    item('Most Gulf markets gain as traders weigh sanctions outlook', 'Reuters', 'middleeast', 3, 70),
  ];
  const stories = buildStories(night, now, 48, 'en', true);
  const board = allocate(stories, []);
  const latam = (board.regions.get('latam') ?? []).map((story) => story.title);
  // The two Haiti reports are one matter; wage and avocados are no crisis.
  assert.equal(latam.filter((title) => /Haiti/.test(title)).length, 1);
  assert.ok(latam.some((title) => /protest in Mexico/.test(title)));
  assert.equal(latam.length, 2);
  // A market report is business wherever its newsroom sits, and stays out of the regions.
  assert.equal(stories.find((story) => /Gulf markets/.test(story.title))?.category, 'finance');
  assert.equal((board.regions.get('middleeast') ?? []).length, 0);
  assert.ok(board.tickerBusiness.some((story) => /Gulf markets/.test(story.title)));
});

test('what the digest rates by a keyword but is no crisis stays off the wall', () => {
  for (const title of [
    'Strong earthquake of magnitude 3 shakes the capital',
    'Magnitude 4.2 earthquake strikes off the coast',
    'St Michael School protests result of U-19 basketball final',
    'Mexico - AP News',
    'Israel’s genocide in Gaza - Latest news, videos and opinion',
    'AP photos from 2026 document Ukraine’s resistance between two grim winters',
    // French without an English word in it; the digest is asked for English.
    'Gouvernement de transition avant 2029 : simple coup politique ou piste crédible ?',
  ]) assert.equal(isWallNews(title), false, title);
  assert.equal(isWallNews('Magnitude 6.8 earthquake strikes off northern Japan'), true);
  const story = (title: string, level: RawItem['level']) => buildStories([item(title, 'AP News', 'latam', level)], now, 48, 'en', true)[0];
  const wage = story('Mexico raises minimum wage for 2027 despite inflation concerns', 3);
  const protest = story('Thousands protest in Mexico City over new election rules', 3);
  assert.ok(wage && protest);
  assert.equal(isCrisis(wage), false);
  assert.equal(isCrisis(protest), true);
  // A verdict reports a crime that is over; and California is not in Africa, whoever reports it.
  const verdict = buildStories([item('California wildfire arsonist gets 34 years in prison', 'Africanews', 'africa', 3)], now, 48, 'en', true)[0];
  assert.ok(verdict);
  assert.equal(isCrisis(verdict), false);
  assert.equal(regionOfTitle(verdict.title, 'africa'), 'us');
});

test('the German lead column tells one matter once', () => {
  const feed: RawItem[] = [
    { ...item('Sachsen-Anhalt: Wird Ulrich Siegmund Regierungschef? Newsblog', 'Der Spiegel', 'de', 0, 96), publishedAt: now - 600_000 },
    { ...item('News: Ministerpräsidentenwahl in Sachsen-Anhalt, Chinas Übermacht wächst', 'Der Spiegel', 'de', 0, 94), publishedAt: now - 900_000 },
    { ...item('Albaniens schwieriger Kampf gegen die Mafia', 'Tagesschau', 'de', 0, 92), publishedAt: now - 1_200_000 },
  ];
  const titles = germanHeadlines(feed, now, 6).map((story) => story.title);
  assert.equal(titles.filter((title) => /Sachsen-Anhalt/.test(title)).length, 1);
  assert.ok(titles.includes('Albaniens schwieriger Kampf gegen die Mafia'));
});

// ── What the re-check of 8 December 2026 found on the region pages ───────────

import { fixGerman } from '../api/wall/_stories.ts';
import { placeOfTitle } from '../api/wall/_places.ts';

test('the digest\'s alert mark alone makes no crisis: prizes, forecasts, trade and curiosities stay out', () => {
  // All of these arrived rated "high" and marked as an alert, for one word each.
  const story = (title: string, category = 'asia') => {
    const built = buildStories([{ ...item(title, 'AP News', category, 3), alert: true }], now, 48, 'en', true)[0];
    assert.ok(built, title);
    return built;
  };
  for (const title of [
    'Amnesty International awards "Ambassador of Conscience" prize to figures accusing Israel of genocide',
    'She once prosecuted war crimes. Now, Louise Arbour is speaking out on Gaza',
    'Far right takes power in German state for first time since World War Two',
    'World Bank cuts forecast as war and inflation weigh on Myanmar’s fragile economy',
    'Bangladesh garment factories fire and suspend workers after wage protests',
    'Coup in Burkina Faso: Compaore wanted a third term, Bawumia warns Mahama',
    'RCMP investigating Winnipeg man for terrorist financing, documents show',
    'Chiefs gather in Ottawa as youth lead protest against major projects bill',
    'US inspections of avocados in Mexico back to normal after brief halt over protests',
    'Australia orders locally made Naval Strike Missiles for its navy',
    'Remains of sailor killed at Pearl Harbor identified after 85 years',
    'Trump Casts Doubt on Iran Talks',
    'UN asks for $37 billion in aid for 2027 as Ebola, wars and climate drive need',
    'UN appeals for $37bn for 2027: Ebola, wars and climate change drive needs',
    // The word "war" names the country's state, not what the headline reports.
    'Syria and Iran wage war of words over billions in Assad-era debt',
    'Study: Israel among most prosperous countries despite war',
    'Beyond diplomatic assurances: can Ghana trust Russia’s promise to stop recruiting Ghanaians for the Ukraine war?',
    'Russia shows upgraded helicopter and missiles at China’s largest air show',
    'Five million customers affected by cyber attack on Australia Post',
    'Palau police officer charged with two counts of assault and terroristic threat',
  ]) assert.equal(isCrisis(story(title)), false, title);
  for (const title of [
    'Pakistani airstrike in Afghanistan kills dozens of militants, officials say',
    'Russian drone attacks on apartment block in Poltava injure five',
    'UN rights council urges Myanmar to comply with Rohingya genocide ruling',
    'Congo schools conduct Ebola checks to keep children safe during outbreak',
    'Aid workers killed in strike on Gaza convoy',
    'Indonesia evacuates more than 3,600 people from riot-hit city in Papua',
    'Fighting in Somali town enters third day, wounded reach hospital in wheelbarrows',
    'Doha Forum: UN chief warns of ten states meddling in Sudan war, famine looms',
    'EU leaders to propose energy ceasefire as first step towards ending Russia’s war against Ukraine',
  ]) assert.equal(isCrisis(story(title)), true, title);
});

test('a headline sheds the name of its video format, and a translation its known slips', () => {
  assert.equal(tidyTitle('Bystanders rush to help man attacked by crocodile on beach in Mexico - vertical'), 'Bystanders rush to help man attacked by crocodile on beach in Mexico');
  assert.equal(fixGerman('Tod einer Sportlerin aus Ethiopien'), 'Tod einer Sportlerin aus Äthiopien');
  assert.equal(fixGerman('Zelensky trifft Tusk in Kyiv'), 'Selenskyj trifft Tusk in Kiew');
  assert.equal(fixGerman("darunter Hochrangige ‚verknüpft' mit dem Anschlag"), 'darunter Hochrangige „verknüpft“ mit dem Anschlag');
  assert.equal(fixGerman('Lage ernst , sagt Minister'), 'Lage ernst, sagt Minister');
});

test('a story gets a place on the map only where its headline names one: a town before a country, never the actor', () => {
  assert.deepEqual(placeOfTitle('Russian drone attacks on apartment block in Poltava injure five'), { lat: 49.6, lon: 34.5 });
  assert.deepEqual(placeOfTitle('Pakistani airstrike in Afghanistan kills dozens of militants'), { lat: 34.5, lon: 69.2 });
  assert.deepEqual(placeOfTitle('Indonesia evacuates more than 3,600 people from riot-hit city in Papua'), { lat: -4.0, lon: 138.5 });
  assert.deepEqual(placeOfTitle('Fighting flares in South Sudan'), { lat: 4.85, lon: 31.6 });
  assert.equal(placeOfTitle('What it means for us all when the rivers run dry'), null);
  // A conference town is not where the war is: in the column for Africa the story belongs to Sudan.
  assert.deepEqual(placeOfTitle('Doha Forum: UN chief warns of ten states meddling in Sudan war', 'africa'), { lat: 15.6, lon: 32.5 });
  assert.deepEqual(placeOfTitle('Doha Forum: UN chief warns of ten states meddling in Sudan war'), { lat: 25.3, lon: 51.5 });
});

test('the the region desk\'s feed is read by its section, in the format it comes in', () => {
  const rdf = `<?xml version="1.0"?><rdf:RDF><channel rdf:about="https://example.org/feed"><title>Sender</title><items><rdf:Seq/></items></channel>
    <item rdf:about="https://example.org/nachrichten/regional/glatteis,AAA"><title>Warnung vor Glatteis</title><dc:date>2026-12-07T11:43:56.804Z</dc:date></item>
    <item rdf:about="https://example.org/nachrichten/deutschland-welt/rente,BBB"><title>Rentenpaket vertagt</title><dc:date>2026-12-07T11:11:03.531Z</dc:date></item>
    <item rdf:about="https://example.org/nachrichten/regional/see,CCC"><title>Rettungseinsatz am See</title><dc:date>2026-12-07T08:52:48.862Z</dc:date></item></rdf:RDF>`;
  const entries = parseFeed(rdf, 'Sender', /\/nachrichten\/regional\//);
  assert.deepEqual(entries.map((entry) => entry.title), ['Warnung vor Glatteis', 'Rettungseinsatz am See']);
  assert.equal(entries[0]?.publishedAt, Date.parse('2026-12-07T11:43:56.804Z'));
  // Without a section everything counts, as before.
  assert.equal(parseFeed(rdf, 'Sender').length, 3);
});
