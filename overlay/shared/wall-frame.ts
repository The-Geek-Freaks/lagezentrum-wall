/**
 * Shapes of the wall display frame (Lagezentrum fork).
 *
 * One request per view carries everything a television needs, already trimmed
 * and sorted on the server: the wall screens are weak 32-bit Android TVs, and
 * the dashboard's own RPCs would hand them several megabytes per refresh.
 */

export type WallView = 'map' | 'ops' | 'home';

export const WALL_VIEWS: readonly WallView[] = ['map', 'ops', 'home'];

/** 0 none · 1 low · 2 medium · 3 high · 4 critical */
export type WallLevel = 0 | 1 | 2 | 3 | 4;

export interface WallHeadline {
  /** Stable for a wording; German texts posted later are matched by it. */
  id: string;
  /** Language of `title`: German from a German newsroom or a translation, English otherwise. */
  lang: 'de' | 'en';
  title: string;
  source: string;
  publishedAt: number;
  level: WallLevel;
  alert: boolean;
  score: number;
  category: string;
  /** Further newsrooms carrying the same story; they are folded into this entry. */
  more: number;
  /** Where on the map the story belongs, when its headline names a place. */
  place?: { lat: number; lon: number };
}

export interface WallQuake {
  id: string;
  place: string;
  magnitude: number;
  depthKm: number;
  lat: number;
  lon: number;
  at: number;
}

export interface WallNaturalEvent {
  id: string;
  title: string;
  category: string;
  lat: number;
  lon: number;
  at: number;
  /** GDACS colour, lower-cased: '', 'green', 'orange', 'red'. */
  alert: string;
}

export interface WallHotspot {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Curated escalation score of the place, 1 (stable) to 5 (active conflict); 0 when unrated. */
  baseline: number;
  /** News activity in the current digest: 0 quiet · 1 mentioned · 2 elevated · 3 high. */
  activity: 0 | 1 | 2 | 3;
  mentions: number;
  /** The one story shown at this place; null when every matching story sits on another screen. */
  story: WallHeadline | null;
}

export interface WallRisk {
  iso2: string;
  score: number;
  /** -1 falling · 0 steady or unknown · 1 rising */
  trend: -1 | 0 | 1;
  /** Weight of serious headlines naming the country in the last two days; 0 when quiet. */
  news: number;
}

export interface WallQuote {
  symbol: string;
  label: string;
  price: number;
  /** Change in percent. */
  change: number;
  spark: number[];
}

export interface WallTheater {
  id: string;
  level: string;
  flights: number;
  vessels: number;
}

export interface WallCondition {
  /** 1 calm to 4 critical. */
  level: 1 | 2 | 3 | 4;
  /** Global strategic risk score, 0 to 100; -1 when unknown. */
  score: number;
}

export interface WallMapData {
  quakes: WallQuake[];
  natural: WallNaturalEvent[];
  hotspots: WallHotspot[];
  risk: WallRisk[];
  theaters: WallTheater[];
}

export interface WallOpsData {
  /** German top headlines for the lead column. */
  headlines: WallHeadline[];
  risk: WallRisk[];
  /** Rows with a chart: the indices, currency, gas and coin this household follows. */
  quotes: WallQuote[];
  /** Headlines from the state the house stands in; none that the lead column already carries. */
  regional: WallHeadline[];
  /** German IT security headlines. */
  security: WallHeadline[];
}

export interface WallRegionColumn {
  key: string;
  items: WallHeadline[];
}

export interface WallRegionsData {
  /** Per region what is shown: crises only, in German only, the gravest first, three at most. */
  columns: WallRegionColumn[];
  /** Candidates still in English: not drawn, listed for the job that translates them. */
  pending: WallHeadline[];
}

export interface WallFrame {
  view: WallView;
  generatedAt: number;
  /** False until the news digest has been read once; the page shows a waiting line. */
  ready: boolean;
  condition: WallCondition;
  ticker: WallHeadline[];
  /** Headlines this view holds back until they are there in German: not drawn, listed for the job that translates them. */
  pending?: WallHeadline[];
  map?: WallMapData;
  ops?: WallOpsData;
  regions?: WallRegionsData;
}

/** State of one agent or server in the small system status strip. */
export type WallStatusState = 'ok' | 'busy' | 'idle' | 'warn' | 'down' | 'unknown';

export interface WallStatusItem {
  id: string;
  name: string;
  state: WallStatusState;
  /** Short line under the name, e.g. "25/25 Container" or "aktiv vor 3 min". */
  detail: string;
}

export interface WallWarning {
  headline: string;
  /** DWD severity: minor, moderate, severe or extreme. */
  severity: string;
  from: number;
  until: number;
}

/** What concerns the house itself: weather warnings for the town, the homelab's own findings. */
export interface WallLocal {
  place: string;
  warnings: WallWarning[];
  /** Findings the homelab calls urgent, in its words. */
  homelab: string[];
  /** Findings that are open but not urgent: a count for the strip, not a quote. */
  homelabOpen: number;
}

/** One figure on a metrics page; the homelab decides what it reports. */
export interface WallMetric {
  label: string;
  value: string;
  state: WallStatusState;
  /** Fill of the bar, 0 to 1; -1 for a figure without a bar. */
  bar: number;
}

export interface WallMetricGroup {
  title: string;
  items: WallMetric[];
}

/** Something that is wrong right now. It stays on the wall until its source stops reporting it. */
export interface WallIncident {
  id: string;
  title: string;
  detail: string;
  /** When the wall first saw it. */
  since: number;
  severity: 'warn' | 'crit';
  /** Who is dealing with it; empty when nobody has taken it. */
  owner: string;
  /**
   * An outage that is fresh or that nobody has taken: the screens show nothing
   * else. Once it is in someone's hands it steps back to a reminder, so that a
   * fault waiting for a spare part does not blank the wall for days. A warning
   * is never acute.
   */
  acute: boolean;
}

/**
 * What the house draws, from the electricity meter: the reporter divides the
 * difference of two readings by the time between them.
 */
export interface WallEnergy {
  /** Mean watts between the meter's last two readings, about five minutes apart. */
  power: number;
  /** When the meter was last read. */
  readAt: number;
  /** Mean watts per step, oldest first; -1 where nothing was measured. */
  series: number[];
  stepMinutes: number;
  /** When the last step of the series ends. */
  seriesEnd: number;
  /** Meter reading in kWh; -1 when unknown. */
  meterKwh: number;
  /** Drawn since local midnight in kWh; -1 when unknown. */
  todayKwh: number;
}

/**
 * Where the power goes right now. `gridW` is the grid as Home Assistant corrects it once a minute from the
 * wrongly clamped Shelly: drawing is positive, feeding in negative. Watts throughout; -1 where unknown.
 */
export interface WallFlow {
  gridW: number;
  /** The three clamps, in their order. */
  phases: number[];
  /** When the grid figure was last computed. */
  gridAt: number;
  /** The meter's count of what was fed in, in kWh. */
  feedInKwh: number;
  /** The output limit set on the first storage unit, and whether Home Assistant trims it after the meter. */
  limitW: number;
  trimming: boolean;
  /**
   * The storage units of the house, all of them: charge in per cent (-1 where only a metering plug speaks for the unit),
   * sun on their panels, into and out of the battery, output to the house. `mode` is the unit's own word for what it
   * does, or `standby` (asleep, no fault), `gone` (not reachable) or `plug` (known by its plug alone).
   */
  feeders: Array<{ name: string; soc: number; sunW: number; chargeW: number; dischargeW: number; outW: number; mode: string; kwh?: number; tempC?: number }>;
  /** How many storage units there are. */
  known: number;
  /** What all units together give to the house, as Home Assistant sums it; -1 when not reported. */
  givenW?: number;
  /** Where the grid figure comes from: the meter itself, or the figure computed from the wrongly clamped Shelly. */
  gridSource?: 'meter' | 'computed';
  /** Solar and storage devices Home Assistant cannot reach right now, by name. */
  offline: string[];
}

/** What the household has to think of. Dates are written as 2026-12-08. */
export interface WallAgenda {
  waste: Array<{ date: string; bins: string[] }>;
  deadlines: Array<{ date: string; title: string }>;
  holidays: Array<{ name: string; from: string; to: string }>;
  breaks: Array<{ name: string; from: string; to: string }>;
}

/** Connection attempts from outside that the firewall refused, and what CrowdSec flagged. */
export interface WallDefense {
  lastHour: number;
  perMinute: number;
  /** Different addresses within the last hour. */
  sources: number;
  /** Since local midnight, or since the reporter began counting that day. */
  today: number;
  lines: Array<{ name: string; count: number }>;
  ports: Array<{ port: number; count: number }>;
  /** Attempts per quarter of an hour over the last day, oldest first. */
  series: number[];
  recent: Array<{ at: number; src: string; port: number; line: string; cc: string }>;
  /** Attempts by country of origin within the last hour, most first; looked up locally. */
  countries: Array<{ code: string; count: number }>;
  crowdsec: Array<{ ip: string; reason: string; country: string; at: string }>;
  crowdsecCount: number;
}

/** Weather for the town, from Open-Meteo. Temperatures in °C, wind in km/h, precipitation in mm per hour. */
export interface WallWeather {
  place: string;
  temp: number;
  feels: number;
  /** WMO weather code. */
  code: number;
  wind: number;
  min: number;
  max: number;
  sunrise: number;
  sunset: number;
  /** `rain` is all precipitation in mm; `snow` says it falls as snow. */
  hourly: Array<{ at: number; temp: number; rain: number; snow: boolean }>;
  /** The days after today: date as 2026-12-09, the day's range, its weather code and precipitation in mm. */
  days: Array<{ date: string; min: number; max: number; code: number; rain: number }>;
}

/** The DNS filter's day: totals and the domains blocked most. Never which device asked. */
export interface WallDns {
  queries: number;
  blocked: number;
  avgMs: number;
  series: number[];
  blockedSeries: number[];
  topBlocked: Array<{ name: string; count: number }>;
}

/**
 * Storage, backups and the machines' condition, from the homelab's daily
 * report. Only what can go wrong on its own is in here: a volume fills up, a
 * backup falls behind, a disk reports errors. Whether a volume is "up" is not,
 * because it cannot be down while its server answers.
 */
export interface WallLab {
  /**
   * File systems, fullest first. `perDayBytes` is the growth over the days of
   * history named in `trendDays` (0: not enough history yet); `fullDays` is
   * how long the free space lasts at that growth, -1 when it does not grow.
   */
  volumes: Array<{ host: string; name: string; pct: number; freeBytes: number; capBytes: number; perDayBytes: number; trendDays: number; fullDays: number }>;
  /** Age of the last successful run against the age the homelab's own check tolerates. */
  backups: Array<{ name: string; ageHours: number; limitHours: number }>;
  /** Disks by their SMART verdict; null when the report has none. */
  disks: { ok: number; flagged: number; noData: number } | null;
  /**
   * The VM the agents run on, read there every two minutes. Byte counts, -1 where unknown; `cpuPct` is the
   * mean load of all its processors since the reading before, `uptimeS` the seconds since it started.
   * `oomKills` counts since that start; `oomAt` is when the reporter last saw the count rise (0: not while it watched).
   */
  vm: { memBytes: number; memFreeBytes: number; swapBytes: number; swapUsedBytes: number; oomKills: number; oomAt: number; cpuPct: number; uptimeS: number } | null;
  /**
   * Per server, from the homelab's container watcher (every five minutes): seconds since it started (-1
   * unknown) and the containers that should run and do not, by name.
   */
  hosts: Array<{ id: string; uptimeS: number; stopped: string[] }>;
  /** Scheduled jobs, and those whose last runs failed. */
  jobs: { total: number; failing: Array<{ name: string; errors: number }> } | null;
  /** The largest ZFS datasets: what the space goes to. */
  datasets: Array<{ pool: string; name: string; bytes: number }>;
  /** When the homelab wrote the report these figures come from. */
  reportedAt: number;
}

/** What the phone cluster says about itself beyond its figures. */
export interface WallCluster {
  /** The cluster's own warnings, newest first: a phone throttled, a copy lost. `at` is its clock time. */
  alerts: Array<{ text: string; at: string }>;
  /** Each phone: processor and memory in per cent, temperature, battery (-1 unknown). */
  phones: Array<{ name: string; down: boolean; cpu: number; tempC: number; ramPct: number; battery: number; charging: boolean; throttled: boolean }>;
  /** Services of which fewer instances run than are wanted: what an orange "17/20" is made of. */
  short: Array<{ name: string; running: number; wanted: number }>;
  /** Copies of the model behind the load balancer, and how many of them answer. */
  copies: number;
  copiesHealthy: number;
}

/** What only the screen near the desk shows; it can be switched off there, for a recording in the studio. */
export interface WallPersonal {
  /** Calendar entries of today and the two days after. */
  events: Array<{ at: number; allDay: boolean; title: string; calendar: string }>;
  todos: Array<{ list: string; title: string }>;
  todoCount: number;
  /** Figures of the watch by name (battery, sleepScore, steps …) and `syncedAt`; null when the last sync is older than twelve hours. */
  body: Record<string, number> | null;
  /**
   * Open orders in the order book's words: those that wait for the owner first, then the newest. `reason` is the
   * book's own note on why an order is still open; `waiting` is true only where that note says it waits for the owner.
   */
  orders: Array<{ text: string; waiting: boolean; openedAt: number; reason: string }>;
  /** How many are open in all; the list may be shorter. */
  orderCount: number;
}

/** How far the model quota is used up, and when it renews. Percentages; times in ms, 0 unknown. */
export interface WallLimits {
  fiveHourPct: number;
  fiveHourResetsAt: number;
  sevenDayPct: number;
  sevenDayResetsAt: number;
  /** When the homelab last measured the quota. */
  measuredAt: number;
  /** The day the prepaid credit lapses, written as 2026-12-15; '' when unknown. */
  creditExpires: string;
  /** The stage of the model chain in use (api, second_api, max, gpt), and the stages that could be used right now. */
  stage: string;
  available: string[];
  /** A pause the quota forced: until when; 0 while none is in force. */
  pausedUntil: number;
  /** When the fallback to the other provider last answered a probe; 0 unknown. */
  gptOkAt: number;
}

/** What the homelab's watch says about the machine the local models run on. Times in ms, 0 unknown. */
export interface WallCube {
  state: 'up' | 'down' | 'unknown';
  since: number;
  checkedAt: number;
  /** The ports that answered at the last look. */
  ports: number[];
}

/** The house beyond its rooms. -1 or 0 where unknown. */
export interface WallHouse {
  /** Updates Home Assistant offers. */
  updates: number;
  /** Home Assistant's version and how many entities it keeps; '' and 0 when unknown. */
  core: string;
  entities: number;
  /** The air where the desk stands: relative humidity, the monitor's index of volatile compounds, particulate matter in µg/m³, its overall score. */
  humidity: number;
  voc: number;
  pm: number;
  iaq: number;
  /** What the fridge and its freezer are set to, in °C; null when unknown. */
  fridge: number | null;
  freezer: number | null;
  /** When the door bell last rang. */
  bellAt: number;
  /** Doors and windows with a contact. `since`: since when an open one reports open, in ms; 0 where that is long ago and unknown. */
  contacts: Array<{ name: string; kind: 'door' | 'window'; open: boolean; since: number }>;
  /** The alarm system's state as Home Assistant names it (disarmed, armed_home, armed_away …); '' when unknown. */
  alarm: string;
  /** Lamps that are on: devices, each name once, not the hundreds of segments of the LED strips. Null when not counted. */
  lights: { on: number } | null;
  /** Whether the particulate matter has been above the reporter's threshold for ten minutes running, and its mean over them. */
  airHigh?: boolean;
  pmMean?: number;
  /** When the monitor last reported, in ms; a monitor that has stopped keeps its last figure, which then says nothing. */
  pmAt?: number;
  /**
   * Rooms with a thermometer; `temp` null where the sensor does not answer. `hum`: relative humidity where a sensor
   * measures it. `series`: the temperature of the last 24 hours in half hours, the newest last, null where unknown.
   */
  rooms: Array<{ name: string; temp: number | null; hum?: number; series?: Array<number | null> }>;
  /** Devices whose battery is nearly empty. `since`: since when an empty one reports empty, in ms; 0 where that is long ago. */
  batteries: Array<{ name: string; pct: number; since: number }>;
}

/** Bins are put out from this hour on the evening before, and are fetched by this hour on the day of the pickup. */
export const BINS_OUT_HOUR = 18;
export const BINS_GONE_HOUR = 9;

/** The pages of the third screen; an action names the one that shows more about it. */
export type WallArea = 'day' | 'agents' | 'energy' | 'net' | 'house' | 'servers' | 'outside';

/**
 * Whose move an entry is. `you`: the owner has to do or answer something. `note`: nobody has to act, but it is
 * worth knowing, and it ends with its source. `atlas`: it lies with the homelab's agent, or he looks at it first.
 */
export type WallActionKind = 'you' | 'note' | 'atlas';

/** One entry of the list on the right of the third screen. Every entry has a defined way to disappear. */
export interface WallAction {
  id: string;
  kind: WallActionKind;
  /** The colour: red wants doing now, yellow wants minding, blue waits or runs by itself, green says that all is well. */
  level: 'crit' | 'warn' | 'info' | 'ok';
  /** What it is, in a few words: one line, 24 characters at most. */
  title: string;
  /** What exactly, and until when. */
  detail: string;
  /** Who says so or since when, as a short tag. */
  source: string;
  area: WallArea;
  /** Since when it stands and when it ends by itself, in ms; 0 where that is not known. */
  since: number;
  until: number;
}

/** A file or service the homelab reads for the list: when it last delivered, and how old it may get. */
export interface WallSource {
  id: string;
  name: string;
  /** 0: not readable at all. */
  at: number;
  maxAgeS: number;
}

/** The last run of the homelab's own updater for Home Assistant. Times in ms, 0 unknown. */
export interface WallUpdateRun {
  at: number;
  nextAt: number;
  /** How many it installed, and how many it holds back on purpose (device firmware, a version jump). */
  done: number;
  held: number;
  /** What went wrong or was rolled back, and what waits for the owner's word, in the updater's words. */
  problems: string[];
  waiting: string[];
}

/** What the network page shows beyond up and down. -1 where a figure is unknown. */
export interface WallNet {
  /**
   * The internet lines: round trip to their monitor address, loss, traffic over the last minutes, and the
   * download rate over the last day in half hours, the latest last (-1 where nothing was measured).
   */
  lines: Array<{ name: string; delayMs: number; lossPct: number; downMbit: number; upMbit: number; history: number[] }>;
  switches: Array<{ name: string; ports: number; portsUp: number }>;
  /** Hours since each network device started. */
  uptimes: Array<{ name: string; hours: number }>;
  /** Devices the firewall currently sees in the LAN: a count, never which. */
  devices: number;
  /** The cable line's channels: how many are locked, the weakest signal-to-noise ratio in dB, the power range in dBmV. */
  cable: { channels: number; locked: number; snrMin: number; powerMin: number; powerMax: number } | null;
}

export interface WallStatus {
  generatedAt: number;
  /** When the homelab last reported; 0 when it never has. */
  reportedAt: number;
  agents: WallStatusItem[];
  servers: WallStatusItem[];
  metrics: WallMetricGroup[];
  incidents: WallIncident[];
  /** Incidents that are present but marked as known; not drawn, listed for whoever asks the route. */
  known: Array<{ id: string; title: string }>;
  /** Null while the homelab has not reported, or its report is stale. */
  local: WallLocal | null;
  energy: WallEnergy | null;
  flow: WallFlow | null;
  agenda: WallAgenda | null;
  defense: WallDefense | null;
  weather: WallWeather | null;
  dns: WallDns | null;
  lab: WallLab | null;
  net: WallNet | null;
  cluster: WallCluster | null;
  /** Null while hidden or not reported. */
  personal: WallPersonal | null;
  /** True while the personal part is switched off (`POST /api/wall/status {"personal":"hide"}`). */
  personalHidden: boolean;
  limits: WallLimits | null;
  forge: WallCube | null;
  house: WallHouse | null;
  /** Sections the last report came without, shown from the one before: when they were read (ms). */
  held?: { house?: number; flow?: number; energy?: number };
  /** The homelab's updater for Home Assistant: its last run. Null when not reported. */
  haUpdates: WallUpdateRun | null;
  /** How fresh the files behind the list are. Empty when not reported. */
  sources: WallSource[];
  /** What needs the owner, what is worth knowing, and what lies with the homelab's agent; in that order. */
  actions: WallAction[];
  /**
   * Seconds since the homelab's container watcher last counted, -1 when unknown. Not drawn: the deploy
   * script times its swap of containers by it, so the watcher does not catch the stack with one missing.
   */
  containersAgeS: number;
}

/**
 * What is in the air around the town, from /api/wall/outside: aircraft within 100 km and the rain radar.
 * Times in ms; 0 where a source has not answered.
 */
export interface WallOutside {
  at: number;
  /** Nearest first: callsign (or registration), type, pressure altitude in feet, distance in km, bearing from the town and course in degrees. */
  planes: Array<{ id: string; type: string; altFt: number; km: number; bearing: number; track: number }>;
  planesAt: number;
  /** Precipitation over the town in mm per hour, in steps of five minutes from now on, two hours at most. */
  nowcast: number[];
  /**
   * The radar picture of the 200 km around the town: `size` cells a side, row by row from the north-west,
   * one digit a cell from 0 (dry) to 9 (cloudburst).
   */
  radar: { size: number; cells: string; at: number } | null;
}
