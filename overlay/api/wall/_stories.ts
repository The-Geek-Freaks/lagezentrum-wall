/**
 * Stories for the wall display: one entry per event, and each entry on one screen only.
 *
 * The three televisions hang side by side, so they are one newspaper page, not
 * three. The digest lists the same event once per feed and once per category;
 * here the copies are folded into a story and every story is handed to exactly
 * one place: a region column, a hotspot on the map, or one of the two tickers.
 *
 * Folding takes two looks. The fork's own "same story?" test is tuned to count
 * independent sources and only accepts near-identical wording (it scored the
 * end of the Tesla/SpaceX talks, told by eight newsrooms, between 0.45 and 0.60
 * and asks for 0.604). The wall needs the opposite bias, so a second look joins
 * headlines that share their rare words.
 */

import { clusterTexts, storySimilarity } from '../../shared/story-identity.js';
import type { WallHeadline, WallLevel } from '../../shared/wall-frame';

const HOUR = 3_600_000;

export interface RawItem {
  title: string;
  source: string;
  publishedAt: number;
  level: WallLevel;
  alert: boolean;
  score: number;
  category: string;
}

export type Story = WallHeadline;

export const REGION_KEYS: readonly string[] = ['middleeast', 'europe', 'asia', 'africa', 'us', 'latam'];
const WORLD_CATEGORIES = new Set([...REGION_KEYS, 'politics', 'intel', 'crisis', 'gov', 'thinktanks']);
const BUSINESS_CATEGORIES = new Set(['finance', 'commodities', 'energy', 'tech', 'ai']);

// A column shows three at most: fewer, and each in large type with room for its whole headline. It reserves
// more than it shows, because only what is there in German is shown and a translation may be on its way.
export const REGION_ROWS = 3;
export const REGION_CANDIDATES = 6;
const TICKER_ITEMS = 14;

function storyId(title: string): string {
  // FNV-1a over the letters and digits: wording changes give a new id, punctuation does not.
  let hash = 0x811c9dc5;
  for (const char of title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * The category a story belongs to. A region when one region carries it; the
 * business page when the business feeds carry it at least as often as the
 * region that has it most (a merger reported from three continents is not a
 * crisis in any of them, however many newsrooms pick it up).
 */
function homeCategory(members: RawItem[]): string {
  const counts = new Map<string, number>();
  for (const member of members) counts.set(member.category, (counts.get(member.category) ?? 0) + 1);
  const top = (keys: Iterable<string>): [string, number] => {
    let best: [string, number] = ['', 0];
    for (const key of keys) {
      const count = counts.get(key) ?? 0;
      if (count > best[1]) best = [key, count];
    }
    return best;
  };
  const sum = (keys: Iterable<string>): number => [...keys].reduce((total, key) => total + (counts.get(key) ?? 0), 0);
  const region = top(REGION_KEYS);
  const business = top(BUSINESS_CATEGORIES);
  if (business[1] > 0 && sum(BUSINESS_CATEGORIES) >= region[1]) return business[0];
  if (region[1] > 0) return region[0];
  return top([...counts.keys()].sort())[0];
}

// ── What is no headline for this wall ───────────────────────────────────────

// "… – UK politics live": the tail names the live blog, not the event.
const LIVE_TAIL = /\s[–—-]\s[^–—-]{0,40}\b(?:live|as it happened|latest updates?)\b[^–—-]{0,12}$/i;

// "… on beach in Mexico - vertical": the name of a video format, left over from the newsroom's player.
const FORMAT_TAIL = /\s[–—-]\s(?:vertical|horizontal|video|audio|photos?|gallery)$/i;

/** The headline without what only its own website needs. */
export function tidyTitle(title: string): string {
  return title.replace(LIVE_TAIL, '').replace(FORMAT_TAIL, '').replace(/\s+/g, ' ').trim();
}

// What Atlas' model writes now and then, and what German papers write instead.
const GERMAN_FIXES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bEthiopien(s?)\b/g, 'Äthiopien$1'], [/\bZelensk(?:y|yy|i)(s?)\b/g, 'Selenskyj$1'], [/\bKyiv(s?)\b/g, 'Kiew$1'],
  // Seen on the wall on 8 December 2026.
  [/\bSeltenes Protest\b/g, 'Seltener Protest'], [/\bLandesregiment(s?)\b/g, 'Landesregierung$1'], [/\bArmeekolonel(s?)\b/g, 'Oberst$1'],
  // A verb German does not have; in its place one that needs no second half at the end of the sentence.
  [/\binterceptier(en|t|te|ten)\b/g, 'stopp$1'], [/\bCruise Missiles\b/g, 'Marschflugkörper'],
  // ‚word' with a typewriter apostrophe at its end reads as a stray comma on the wall.
  [/‚([^‚‘'’]{1,60})['’‘]/g, '„$1“'],
  [/\s+([,.:;!?])/g, '$1'],
];

/**
 * German headlines that are no crisis whatever the English original was rated: honours, anniversaries, portraits.
 * ("Ehemaliger Armeekolonel als Held anerkannt" stood in a crisis column on 8 December 2026.)
 */
export const GERMAN_NO_CRISIS = /\b(?:anerkannt|geehrt|ausgezeichnet|gewürdigt|Auszeichnung|Ehrung|Jubiläum|Jahrestag|Gedenk\w*|Interview|Porträt|Nachruf)\b/i;

/** A German text as the wall writes it: known slips of the translation put right. */
export function fixGerman(text: string): string {
  return GERMAN_FIXES.reduce((fixed, [pattern, with_]) => fixed.replace(pattern, with_), text).replace(/\s+/g, ' ').trim();
}

const NOT_NEWS = /^(?:commentary|opinion|editorial|analysis|explainer|explained|factbox|letters?|podcast|watch|video|quiz|photos?|in pictures|gallery|live updates?)\s*[:|–—-]|[,:–—-]\s*explained$|^ap photos\b/i;
// "Israel's genocide in Gaza - Latest news, videos and opinion": the name of a topic page.
const TOPIC_PAGE = /\s[-–—|]\s(?:latest|breaking|all the)?\s*news(?:,| and)\s(?:videos?|analysis|photos?|opinion|updates)/i;
// Betting adverts and market-research press releases ("… Market to Expand During the Forecast Period").
const ADVERT = /\b(?:promo code|bonus code|coupon|sportsbook|betting odds|forecast period|market to (?:expand|grow|reach|surpass))\b/i;
// The digest rates by keyword, so "Man United win at last after fans protest" arrives as a protest.
const LEISURE = /\b(?:golden globes?|oscars?|grammys?|emmys?|box office|red carpet|premier league|champions league|world cup|super bowl|nfl|nba|nhl|mlb|playoffs?|man(?:chester)? (?:united|utd|city)|real madrid|formula (?:1|one)|grand prix|cricket|rugby|wimbledon|basketball|baseball|volleyball|handball|tennis|golf|olympi\w*|u-?\d\d|championships?|tournament|semi-?finals?|quarter-?finals?)\b/i;
// A quake below magnitude 5 shakes shelves; the digest still rates it by the word "earthquake".
const MINOR_QUAKE = /\b(?:magnitude|mag\.?|m)\s?[0-4](?:[.,]\d)?\b[^.]{0,40}\b(?:earth)?quake|\b(?:earth)?quake\b[^.]{0,40}\b(?:magnitude|mag\.?)\s?(?:of\s)?[0-4](?:[.,]\d)?\b/i;
// "Mexico - AP News": the title of a newsroom's index page, not a headline.
const INDEX_PAGE = /^[^-–—|:]{2,30}\s[-–—|]\s[^-–—|:]{0,20}\b(?:news|press|times|post|reuters|bbc|ap|afp)\b[^-–—|:]{0,12}$/i;
const FOREIGN_WORDS = new Set([
  'el', 'la', 'los', 'las', 'del', 'con', 'por', 'para', 'una', 'un', 'su', 'sus', 'que', 'contra', 'entre', 'tras', 'en', 'de', 'y', 'es', 'al', 'se',
  'le', 'les', 'des', 'du', 'une', 'dans', 'pour', 'sur', 'avec', 'et', 'au', 'aux', 'qui', 'os', 'das', 'dos', 'em', 'com', 'não', 'um', 'uma',
  'ou', 'avant', 'après', 'sont', 'pas', 'cette', 'ses', 'leur', 'vers', 'chez', 'sous', 'mais', 'pelo', 'pela', 'más', 'hasta',
]);
// Letters English headlines carry only in names; with a foreign function word beside them they mark the language.
const ACCENTS = /[àâçéèêëîïôùûñãõáíóú]/i;
const ENGLISH_WORDS = new Set(['the', 'of', 'to', 'and', 'for', 'on', 'with', 'as', 'at', 'by', 'from', 'after', 'over', 'is', 'are', 'says']);

/** False for what the wall's readers cannot use: section names, adverts, leisure, other languages. */
export function isWallNews(title: string): boolean {
  const words = title.toLowerCase().split(/\s+/);
  // The biggest news has the shortest headline ("Israel strikes Iran"); two words are a section name.
  if (words.length < 3) return false;
  if (NOT_NEWS.test(title) || ADVERT.test(title) || LEISURE.test(title) || MINOR_QUAKE.test(title)) return false;
  if (words.length <= 6 && INDEX_PAGE.test(title)) return false;
  if (TOPIC_PAGE.test(title)) return false;
  // "War on Gaza - War on Gaza": a section name said twice.
  const parts = title.toLowerCase().split(/\s[-–—|:]\s/);
  if (parts.length >= 2 && parts[0] === parts[1]) return false;
  // "Haiti - News : Zapping...": a teaser, not a headline.
  if (/(?:\.\.\.|…)$/.test(title) && words.length < 7) return false;
  // The digest is asked for English; a few feeds answer in Spanish, French or Portuguese.
  const foreign = words.filter((word) => FOREIGN_WORDS.has(word)).length;
  const english = words.some((word) => ENGLISH_WORDS.has(word));
  return english || !(foreign >= 3 || (foreign >= 1 && ACCENTS.test(title)));
}

// ── Where a story belongs ───────────────────────────────────────────────────

// Countries, their people, capitals and leaders by the wall's regions. A feed's own region says where
// the newsroom sits (a Bangkok paper on Gaza, a Canadian wire in the "us" group); the headline says
// what the story is about.
const REGION_NAMES: Record<string, string> = {
  middleeast: 'israel israeli israelis gaza palestine palestinian palestinians west-bank hamas hezbollah netanyahu iran iranian iranians tehran iraq iraqi '
    + 'baghdad syria syrian damascus lebanon lebanese beirut jordanian amman saudi riyadh yemen yemeni houthi houthis sanaa oman omani emirates uae dubai '
    + 'abu-dhabi qatar qatari doha bahrain kuwait turkey turkish türkiye ankara istanbul erdogan egypt egyptian cairo',
  europe: 'ukraine ukrainian ukrainians kyiv kiev zelensky zelenskyy russia russian russians moscow kremlin putin belarus minsk poland polish warsaw '
    + 'germany german berlin france french paris macron britain british england london scotland ireland irish dublin italy italian rome spain '
    + 'spanish madrid portugal lisbon netherlands dutch belgium brussels european nato sweden swedish norway norwegian finland finnish denmark '
    + 'danish greenland austria vienna switzerland swiss hungary hungarian orban czech slovakia romania romanian bulgaria greece greek athens serbia '
    + 'serbian serb kosovo bosnia croatia albania albanian moldova tbilisi georgian armenia armenian azerbaijan baku estonia latvia lithuania baltic cyprus',
  asia: 'china chinese beijing taiwan taiwanese taipei hong-kong japan japanese tokyo korea korean seoul pyongyang india indian delhi modi pakistan '
    + 'pakistani islamabad afghanistan afghan kabul taliban bangladesh dhaka sri-lanka nepal myanmar burma rohingya thailand thai bangkok vietnam '
    + 'vietnamese cambodia laos malaysia malaysian singapore indonesia indonesian jakarta philippines philippine manila australia australian '
    + 'new-zealand kazakhstan uzbekistan kyrgyzstan kyrgyz tajikistan mongolia papua',
  africa: 'africa african nigeria nigerian kenya kenyan ethiopia ethiopian sudan sudanese khartoum darfur somalia somali congo drc kinshasa ghana senegal '
    + 'mali burkina niger chad cameroon uganda tanzania rwanda burundi mozambique zimbabwe zambia angola namibia libya libyan tripoli tunisia algeria '
    + 'morocco moroccan eritrea sahel comoros madagascar malawi ebola',
  // "US" stands apart below: only in capitals, the pronoun is no country.
  us: 'usa united-states american americans washington white-house pentagon trump california texas florida new-york los-angeles chicago alaska '
    + 'hawaii michigan ohio arizona minnesota illinois virginia carolina colorado nevada oregon seattle boston miami houston dallas atlanta '
    + 'san-francisco las-vegas philadelphia detroit canada canadian ottawa quebec ontario toronto montreal vancouver alberta british-columbia '
    + 'manitoba calgary winnipeg nunavut',
  latam: 'mexico mexican brazil brazilian argentina argentine chile chilean colombia colombian bogota peru peruvian venezuela venezuelan caracas maduro '
    + 'ecuador bolivia bolivian paraguay uruguay cuba cuban havana haiti haitian dominican guatemala honduras el-salvador nicaragua costa-rica panama '
    + 'jamaica caribbean latin-america',
};

const REGION_PATTERNS: ReadonlyArray<readonly [region: string, pattern: RegExp]> = Object.entries(REGION_NAMES).map(([region, names]) =>
  [region, new RegExp(`\\b(?:${names.split(' ').map((name) => name.replace(/-/g, '[ -]')).join('|')})\\b`, 'gi')] as const);
const US_INITIALS = /\bU\.?S\.?(?![\p{L}])/gu;
// The same names as five-letter stems: what two headlines share beyond these is their topic.
const PLACE_STEMS = new Set(Object.values(REGION_NAMES).join(' ').split(/[ -]/).map((name) => name.slice(0, 5)));

/**
 * The region a headline is about, from the places it names; `fallback` (the
 * feed's own group) when it names none or as many of one region as of another.
 * The United States act in every region, so where another region is named too
 * the story belongs there.
 */
export function regionOfTitle(title: string, fallback: string): string | null {
  const counts = new Map<string, number>();
  for (const [region, pattern] of REGION_PATTERNS) {
    const found = new Set((title.match(pattern) ?? []).map((name) => name.toLowerCase()));
    if (found.size > 0) counts.set(region, found.size);
  }
  if (US_INITIALS.test(title)) counts.set('us', (counts.get('us') ?? 0) + 1);
  US_INITIALS.lastIndex = 0;
  if (counts.size > 1) counts.delete('us');
  const most = Math.max(0, ...counts.values());
  const leading = [...counts].filter(([, count]) => count === most).map(([region]) => region);
  if (leading.length === 1 && leading[0]) return leading[0];
  if (leading.includes(fallback) || leading.length === 0) return REGION_KEYS.includes(fallback) ? fallback : null;
  return leading[0] ?? null;
}

// What makes a headline one for the columns called crisis regions. Violence and disaster count by
// themselves. Words that also stand in explainers and press releases ("army", "sanctions", "nuclear")
// count only when the digest rates the story at least medium.
// "War" alone is not in the list: it stands in every headline about a country at war, whatever the headline
// reports ("war of words over a debt", "prosperous despite the war", "recruits for the war in Ukraine").
const VIOLENCE = new RegExp('\\b(?:attack\\w*|airstrikes?|struck|shell(?:ing|ed)|kill\\w*|dead|deaths?|died|coup|hostages?|riot\\w*|unrest|outbreak|epidemic|'
  + 'ebola|cholera|explosion\\w*|blast\\w*|bomb\\w*|shoot\\w*|gunm[ae]n|clash\\w*|fighting|invasion|invad\\w*|rebels?|militants?|insurgen\\w*|terror\\w*|'
  + 'famine|earthquake|cyclone|hurricane|typhoon|wildfires?|evacuat\\w*|genocide|massacre|kidnap\\w*|abduct\\w*|martial law|blockade|crackdown|'
  + 'assassinat\\w*|offensive|frontline|displaced)\\b', 'i');
const TENSION = new RegExp('\\b(?:strikes?|troops?|soldiers?|missiles?|drones?|sanction\\w*|ceasefire|truce|protest\\w*|emergency|military|army|crisis|floods?|flooding|'
  + 'nuclear|detain\\w*|jailed|refugees?)\\b', 'i');
// A verdict or a charge reports a crime that is over; the words of violence in it do not make a crisis.
const COURT = /\b(?:grand jury|indict\w*|sentenced|gets \d+ years|pleads? (?:guilty|not guilty)|convicted|on trial|goes on trial|arsonist|lawsuit|sues|charged (?:with|over|in)|faces? charges|charges? of|arraigned)\b/i;
// Press offices and think tanks publish statements and studies; the columns are for what happened.
const NO_REGION_CATEGORIES = new Set(['gov', 'thinktanks']);

// What carries a word of violence and is still no crisis (seen on the wall on 8 December 2026). The digest marks most
// of these as an alert because of that one word, so its mark alone decides nothing here.
// Never a crisis, whatever else the headline says: a prize, a portrait, a forecast, a commemoration, an election
// result, an arms purchase, a curiosity.
const NEVER = new RegExp('\\b(?:awards?|prize|honou?rs?|honou?red|recogni[sz]ed (?:as|for|by)|speaking out|speaks out|interview|profile|obituary|forecasts?|outlook|world bank|imf|'
  + 'takes power|state government|coalition talks|by-?elections?|election (?:win|result|victory)|wins election|third term|anniversary|memorial|commemorat\\w*|'
  + 'world war|pearl harbor|remains identified|identif\\w+ (?:the )?remains|crocodile|shark|bystanders|athlete|runner|marathon|festival|'
  + 'investigat\\w+ (?:a |an )?(?:[a-z]+ )?(?:man|woman|suspect)|terror(?:ist)? financing|war of words|study|survey|ranking|ranks|'
  + 'air ?show|exhibition|expo|parade|unveils?|showcases?|shows off|cyber[ -]?attack\\w*|data breach\\w*|hack(?:ed|ers?|ing)?|ransomware|'
  + '(?:orders?|buys?|purchases?|to buy) (?:\\w+ ){0,4}(?:missiles?|jets?|tanks?|submarines?|frigates?|drones?))\\b', 'i');
// No crisis unless somebody was hurt or something was destroyed: trade and inspections, a labour dispute, advice, an appeal for money.
const EVERYDAY = new RegExp('\\b(?:exports?|imports?|inspections?|avocados?|fruit|harvest|tourism|wages?|workers|factory|factories|garment|consumers?|'
  + 'experts say|how to|chiefs|appeals? for|asks? for (?:aid|funds|\\d)|billion in aid|humanitarian appeal)\\b', 'i');
const HARM = new RegExp('\\b(?:kill(?:s|ed|ing)?|dead|deaths?|died|wounded|injur\\w+|airstrikes?|shell(?:ing|ed)|bomb(?:ing|ed|s)?|explosions?|blasts?|shootings?|'
  + 'massacre|hostages?|kidnap\\w*|abduct\\w*|evacuat\\w*|earthquake|cyclone|hurricane|typhoon|flood(?:s|ing)?|wildfires?|outbreak|coup|invad\\w*|invasion|'
  + 'clash\\w*|offensive|struck|(?:drone|missile|rocket) (?:attack|strike)s?)\\b', 'i');

export function isCrisis(story: Story): boolean {
  if (NO_REGION_CATEGORIES.has(story.category)) return false;
  if (COURT.test(story.title) || NEVER.test(story.title)) return false;
  if (EVERYDAY.test(story.title) && !HARM.test(story.title)) return false;
  return VIOLENCE.test(story.title) || (story.level >= 2 && TENSION.test(story.title));
}

// ── Second look: the same event in other words ──────────────────────────────

const FILLER = new Set((
  'the and for with from that this have has had will would could should about after before over under into onto amid among against between during '
  + 'says say said tells told new more most than its their his her our your who what when where why how are was were been being not but all any can may '
  + 'might out off just still also while because latest live news update updates report reports '
  + 'january february march april june july august september october november december monday tuesday wednesday thursday friday saturday sunday'
).split(' '));

/** The words that carry a headline's event: lower case, no filler, cut to five letters so "election" meets "electoral". */
function eventWords(title: string): Set<string> {
  const words = new Set<string>();
  for (const raw of title.toLowerCase().replace(/[’']s\b/g, '').match(/[\p{L}\p{N}]+/gu) ?? []) {
    const digits = /^\d+/.exec(raw)?.[0];
    if (digits) {
      // "115 soldiers" and "$37 billion" identify an event; a year or a single digit does not.
      if (digits.length >= 2 && !/^(?:19|20)\d\d$/.test(digits)) words.add(digits);
    } else if (raw.length >= 3 && !FILLER.has(raw)) {
      words.add(raw.slice(0, 5));
    }
  }
  return words;
}

const SHARED_WORDS = 3;
const SURE = 0.5;
const LIKELY = 0.4;
const SAME_SOURCE = 0.6;
const FORK_SUPPORT = 0.4;

/**
 * Pairs of headlines that tell one event. Each word weighs by how rare it is in
 * this batch, so "Storm Shadow" and "Burnham" count and "Ukraine" hardly does;
 * a pair needs three words in common that make up half of the shorter headline.
 * A weaker match counts when the fork's test half agrees. Two headlines of one
 * newsroom are usually two articles, so they need both.
 */
export function sameEventPairs(items: RawItem[]): Array<[number, number]> {
  const words = items.map((item) => eventWords(tidyTitle(item.title)));
  const seen = new Map<string, number>();
  for (const set of words) for (const word of set) seen.set(word, (seen.get(word) ?? 0) + 1);
  const weight = (word: string): number => Math.log(1 + items.length / (seen.get(word) ?? 1));
  const totals = words.map((set) => [...set].reduce((sum, word) => sum + weight(word), 0));

  const pairs: Array<[number, number]> = [];
  for (let a = 0; a < items.length; a += 1) {
    for (let b = a + 1; b < items.length; b += 1) {
      const setA = words[a];
      const setB = words[b];
      const itemA = items[a];
      const itemB = items[b];
      if (!setA || !setB || !itemA || !itemB) continue;
      let count = 0;
      let shared = 0;
      for (const word of setA) {
        if (setB.has(word)) {
          count += 1;
          shared += weight(word);
        }
      }
      if (count < SHARED_WORDS) continue;
      const overlap = shared / Math.min(totals[a] ?? 1, totals[b] ?? 1);
      if (overlap < LIKELY) continue;
      const sameSource = itemA.source === itemB.source;
      if (!sameSource && overlap >= SURE) {
        pairs.push([a, b]);
      } else if (overlap >= (sameSource ? SAME_SOURCE : LIKELY) && storySimilarity(itemA.title, itemB.title) >= FORK_SUPPORT) {
        pairs.push([a, b]);
      }
    }
  }
  return pairs;
}

/** Groups of indices, with every linked pair in one group. */
function joinGroups(groups: number[][], pairs: Array<[number, number]>, size: number): number[][] {
  const parent = Array.from({ length: size }, (_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root] ?? root;
    return root;
  };
  const union = (a: number, b: number): void => {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) parent[Math.max(rootA, rootB)] = Math.min(rootA, rootB);
  };
  for (const group of groups) for (const index of group) union(group[0] ?? index, index);
  for (const [a, b] of pairs) union(a, b);
  const joined = new Map<number, number[]>();
  for (let index = 0; index < size; index += 1) {
    const root = find(index);
    const members = joined.get(root);
    if (members) members.push(index);
    else joined.set(root, [index]);
  }
  return [...joined.values()];
}

const MARKET_REPORT = /\b(?:stocks?|shares|bourses?|(?:stock|gulf|asian|european|emerging|global|world|us) markets?|wall street|markets? (?:gain|gains|fall|falls|rise|rises|slip|slips|close|closes|rally|rallies|tumble|tumbles|mixed)|ipo|quarterly (?:profit|results|earnings))\b/i;

// Three lines of a region column; a lead that fits needs no cutting.
const WALL_CHARS = 118;

function fitsWall(title: string): boolean {
  return title.length <= WALL_CHARS && !/(?:\.\.\.|…)$/.test(title);
}

/**
 * Fold the copies of one event into a story. `now` is the age reference,
 * `maxAgeHours` the cut-off. `wall` is for the big digest: it drops what is no
 * headline for this wall and takes the second, looser look for copies.
 */
export function buildStories(items: RawItem[], now: number, maxAgeHours: number, lang: Story['lang'], wall = false): Story[] {
  const recent = items
    .filter((item) => item.title && now - item.publishedAt < maxAgeHours * HOUR)
    .filter((item) => !wall || isWallNews(item.title));
  const strict = clusterTexts(recent.map((item) => item.title));
  const groups = wall ? joinGroups(strict, sameEventPairs(recent), recent.length) : strict;
  return groups.map((indices) => {
    const members = indices.map((index) => recent[index]).filter((member): member is RawItem => member !== undefined);
    // The copy that speaks for the story: the most serious, then one that fits the wall uncut, then the best ranked.
    const rank = (member: RawItem): number => member.level * 1000 + (fitsWall(tidyTitle(member.title)) ? 500 : 0) + Math.min(member.score, 499);
    const lead = members.reduce((best, member) => (rank(member) > rank(best) ? member : best));
    const title = tidyTitle(lead.title);
    const sources = new Set(members.map((member) => member.source));
    const more = sources.size - 1;
    return {
      id: storyId(title),
      lang,
      title,
      source: lead.source,
      publishedAt: Math.max(...members.map((member) => member.publishedAt)),
      level: lead.level,
      alert: members.some((member) => member.alert),
      // Several newsrooms on one event is itself a sign of weight.
      score: lead.score + Math.min(more, 4) * 4,
      // Stock market reports are business wherever their newsroom sits ("Most Gulf markets gain as …").
      category: wall && MARKET_REPORT.test(title) ? 'finance' : homeCategory(members),
      more,
    };
  });
}

export interface HotspotMatcher {
  id: string;
  pattern: RegExp | null;
}

export interface Board {
  regions: Map<string, Story[]>;
  /** The one story shown at a hotspot on the map; absent when all matching stories sit elsewhere. */
  hotspotStories: Map<string, Story>;
  /**
   * Per hotspot, the stories of the region columns that name the place, the newest first. Where a place has no
   * story of its own, the map's window says the newest of these that is there in German: a place twelve
   * headlines name should not stand there with a count alone.
   */
  hotspotEchoes: Map<string, Story[]>;
  tickerWorld: Story[];
  tickerBusiness: Story[];
}

/**
 * One story per topic: a candidate that shares two rare words with one already
 * kept is the same matter in other words (five by-elections of one night), and
 * stays out. Place names do not count, or every second story from one country
 * would be "the same".
 */
function variety(candidates: Story[], words: Map<string, Set<string>>, rare: (word: string) => boolean): Story[] {
  const kept: Story[] = [];
  for (const story of candidates) {
    const own = words.get(story.id) ?? new Set<string>();
    const repeats = kept.some((other) => {
      let shared = 0;
      for (const word of words.get(other.id) ?? []) if (own.has(word) && rare(word) && !PLACE_STEMS.has(word)) shared += 1;
      return shared >= TOPIC_WORDS;
    });
    if (!repeats) kept.push(story);
  }
  return kept;
}

const TOPIC_WORDS = 2;

/**
 * Hand every story to one place. Order matters: the region columns pick first
 * because a reader stays on them longest, the map picks from what is left, and
 * the tickers carry the remainder. A region column takes what its headline is
 * about (not where its newsroom sits), crises only, one story per topic.
 */
export function allocate(stories: Story[], hotspots: readonly HotspotMatcher[]): Board {
  const taken = new Set<string>();
  const take = (story: Story): Story => {
    taken.add(story.id);
    return story;
  };
  const free = (story: Story): boolean => !taken.has(story.id);
  const byScore = [...stories].sort((a, b) => b.score - a.score || b.publishedAt - a.publishedAt);

  const words = new Map(stories.map((story) => [story.id, eventWords(story.title)]));
  const seen = new Map<string, number>();
  for (const set of words.values()) for (const word of set) seen.set(word, (seen.get(word) ?? 0) + 1);
  const rareLimit = Math.max(3, Math.ceil(stories.length * 0.03));
  const rare = (word: string): boolean => (seen.get(word) ?? 0) <= rareLimit;
  const home = new Map(stories.map((story) => [story.id, BUSINESS_CATEGORIES.has(story.category) ? null : regionOfTitle(story.title, story.category)]));

  const regions = new Map<string, Story[]>();
  for (const key of REGION_KEYS) {
    const candidates = byScore.filter((story) => free(story) && home.get(story.id) === key && isCrisis(story));
    regions.set(key, variety(candidates, words, rare).slice(0, REGION_CANDIDATES).map(take));
  }

  // What the region columns hold, by place: the map's window may say such a story too (see hotspotEchoes).
  const inRegions = [...regions.values()].flat().sort((a, b) => b.publishedAt - a.publishedAt);
  const hotspotStories = new Map<string, Story>();
  const hotspotEchoes = new Map<string, Story[]>();
  for (const { id, pattern } of hotspots) {
    if (!pattern) continue;
    hotspotEchoes.set(id, inRegions.filter((candidate) => pattern.test(candidate.title)).slice(0, 3));
    // Business stories belong to the business ticker, whatever place their headline names. And a place on the map of
    // crises tells a crisis: "inspections of avocados resume" named Mexico and stood there as one.
    const story = byScore.find((candidate) => free(candidate) && !BUSINESS_CATEGORIES.has(candidate.category) && pattern.test(candidate.title) && isCrisis(candidate));
    if (story) hotspotStories.set(id, take(story));
  }

  const newest = (a: Story, b: Story): number => b.publishedAt - a.publishedAt;
  const tickerWorld = byScore
    .filter((story) => free(story) && WORLD_CATEGORIES.has(story.category) && (story.alert || story.level >= 2 || story.more > 0))
    .slice(0, TICKER_ITEMS)
    .map(take)
    .sort(newest);
  const tickerBusiness = byScore
    .filter((story) => free(story) && BUSINESS_CATEGORIES.has(story.category))
    .slice(0, TICKER_ITEMS)
    .map(take)
    .sort(newest);

  return { regions, hotspotStories, hotspotEchoes, tickerWorld, tickerBusiness };
}

// Names every second headline carries; two of these in common prove nothing.
const COMMON_NAMES = new Set([
  'israel', 'israels', 'iran', 'irans', 'ukraine', 'china', 'chinas', 'gaza', 'trump', 'trumps', 'donald', 'putin',
  'putins', 'hamas', 'nato', 'europa', 'europe', 'india', 'japan', 'syria', 'taiwan', 'pakistan', 'sudan',
]);

function nameTokens(title: string): Set<string> {
  // Words of five letters or more, cut to six: "Eisenkots" and "Eisenkot" meet, as do "Rotterdamer" and "Rotterdam".
  const tokens = title.toLowerCase().match(/[\p{L}\p{N}]{5,}/gu) ?? [];
  return new Set(tokens.filter((token) => !COMMON_NAMES.has(token)).map((token) => token.slice(0, 6)));
}

/**
 * English stories that a German headline already tells. Ordinary words differ
 * between the languages, so what two headlines share are names; two shared
 * names ("Tesla", "SpaceX") mark the same event. Rather miss a pair than drop
 * a story that is not a copy.
 */
export function toldInGerman(stories: Story[], germanTitles: readonly string[]): Set<string> {
  const german = germanTitles.map(nameTokens);
  const told = new Set<string>();
  for (const story of stories) {
    const tokens = nameTokens(story.title);
    if (german.some((names) => [...names].filter((name) => tokens.has(name)).length >= 2)) told.add(story.id);
  }
  return told;
}

// German headlines carry no rating from the digest's classifier, which reads English.
const SERIOUS = /\b(krieg\w*|angriff\w*|anschl[aä]g\w*|tote\w*|get[öo]tet\w*|explosion\w*|rakete\w*|terror\w*|geisel\w*|putsch\w*|bomb\w*|beschuss)\b/i;
const NOTABLE = /\b(warn\w*|streik\w*|krise\w*|sanktion\w*|protest\w*|razzia|festnahme\w*|unwetter\w*|brand|absturz|evakuier\w*|notstand|ausfall|r[üu]cktritt\w*)\b/i;

export function germanLevel(title: string): WallLevel {
  return SERIOUS.test(title) ? 3 : NOTABLE.test(title) ? 2 : 0;
}

/** German headlines for the lead column: what several newsrooms carry comes first, then the newest. */
export function germanHeadlines(items: RawItem[], now: number, count: number): Story[] {
  const stories = buildStories(items, now, 20, 'de')
    // What both newsrooms lead with comes first, then each one's own order.
    .sort((a, b) => b.more - a.more || b.score - a.score);
  // One headline per matter: a live blog, a news blog and a digest on the same election are one.
  const words = new Map(stories.map((story) => [story.id, eventWords(story.title)]));
  return variety(stories, words, () => true).slice(0, count);
}
