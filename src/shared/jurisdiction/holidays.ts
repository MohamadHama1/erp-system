// Public holidays (SPEC-jurisdiction §6). Every date is calculated from the rule in the law, and
// Easter with the Gregorian computus, so no year is hardcoded. Each day cites the law it comes from.
import type {
  GermanState,
  Holiday,
  HolidayId,
  HolidayOptions,
  IsoDate,
  MunicipalHoliday,
  Source,
} from './types.ts';

const checked = '2026-11-29';
const dayMs = 86_400_000;
const [wednesday, friday, saturday] = [3, 5, 6];

/** A date rule: the day in a given year (UTC midnight), or none in years it doesn't apply. */
type DateRule = (year: number, easter: number) => number | undefined;

interface Rule {
  readonly id: HolidayId;
  readonly name: string;
  readonly date: DateRule;
  /** Where the day comes from, when it isn't the country's or the state's main law. */
  readonly source?: Source;
}

const fixed =
  (month: number, day: number): DateRule =>
  (year) =>
    Date.UTC(year, month - 1, day);
const fromEaster =
  (days: number): DateRule =>
  (_, easter) =>
    easter + days * dayMs;
/** The first given weekday (0 = Sunday … 6 = Saturday) on or after the date. */
const weekdayFrom =
  (month: number, day: number, weekday: number): DateRule =>
  (year) => {
    const start = Date.UTC(year, month - 1, day);
    return start + ((weekday - new Date(start).getUTCDay() + 7) % 7) * dayMs;
  };
/** A day that applies in one year only. */
const once =
  (date: IsoDate): DateRule =>
  (year) =>
    date.startsWith(`${year}-`) ? Date.parse(date) : undefined;

const toIsoDate = (time: number) => new Date(time).toISOString().slice(0, 10) as IsoDate;

/**
 * Easter Sunday in the Gregorian calendar, by the anonymous Gregorian computus (Meeus). It agrees
 * with the PTB's published table, and it's the Easter both countries keep: Lag 1989:253 words it as
 * the Sunday after the first full moon on or after 21 March, and Sweden uses the church's reckoning.
 */
export function easterSunday(year: number): IsoDate {
  if (!Number.isInteger(year) || year < 1583 || year > 9999) {
    throw new RangeError('Easter is calculated for the Gregorian years 1583 to 9999.');
  }
  const a = year % 19;
  const [b, c] = [Math.floor(year / 100), year % 100];
  const [d, e] = [Math.floor(b / 4), b % 4];
  const g = Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const l = (32 + 2 * e + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monthAndDay = h + l - 7 * m + 114;
  return toIsoDate(Date.UTC(year, Math.floor(monthAndDay / 31) - 1, (monthAndDay % 31) + 1));
}

/** The rules hold from 2023, the year of the latest change (Mecklenburg-Vorpommern's Frauentag). */
function checkYear(year: number): void {
  if (!Number.isInteger(year) || year < 2023 || year > 9999) {
    throw new RangeError('Holidays are calculated for the years 2023 to 9999.');
  }
}

function build(
  year: number,
  rules: readonly (readonly [Rule, Holiday['scope'], Holiday['kind']])[],
  source: Source,
): Holiday[] {
  const easter = Date.parse(easterSunday(year));
  const holidays: Holiday[] = [];
  for (const [rule, scope, kind] of rules) {
    const time = rule.date(year, easter);
    if (time === undefined) continue;
    const { id, name } = rule;
    holidays.push({ date: toIsoDate(time), id, name, scope, kind, source: rule.source ?? source });
  }
  // Array.prototype.sort is stable, so days on the same date keep the order of the rules.
  return holidays.sort((first, second) => first.date.localeCompare(second.date));
}

// ---------------------------------------------------------------------------------------------
// Sweden: Lag (1989:253) om allmänna helgdagar, 1–2 §§, in its wording since Lag (2004:1320).

const helgdagslagen: Source = {
  title: 'Lag (1989:253) om allmänna helgdagar',
  url: 'https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/lag-1989253-om-allmanna-helgdagar_sfs-1989-253/',
  checked,
};
// Not public holidays, but the law treats them like Sundays for annual leave.
const semesterlagen: Source = {
  title: 'Semesterlag (1977:480), 3 a §',
  url: 'https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/semesterlag-1977480_sfs-1977-480/',
  checked,
};

const swedishPublicHolidays: readonly Rule[] = [
  { id: 'new-years-day', name: 'Nyårsdagen', date: fixed(1, 1) },
  { id: 'epiphany', name: 'Trettondedag jul', date: fixed(1, 6) },
  { id: 'good-friday', name: 'Långfredagen', date: fromEaster(-2) },
  { id: 'easter-sunday', name: 'Påskdagen', date: fromEaster(0) },
  { id: 'easter-monday', name: 'Annandag påsk', date: fromEaster(1) },
  { id: 'may-day', name: 'Första maj', date: fixed(5, 1) },
  { id: 'ascension-day', name: 'Kristi himmelsfärdsdag', date: fromEaster(39) },
  { id: 'whit-sunday', name: 'Pingstdagen', date: fromEaster(49) },
  { id: 'national-day', name: 'Sveriges nationaldag', date: fixed(6, 6) },
  { id: 'midsummer-day', name: 'Midsommardagen', date: weekdayFrom(6, 20, saturday) },
  { id: 'all-saints-day', name: 'Alla helgons dag', date: weekdayFrom(10, 31, saturday) },
  { id: 'christmas-day', name: 'Juldagen', date: fixed(12, 25) },
  { id: 'boxing-day', name: 'Annandag jul', date: fixed(12, 26) },
];

const swedishDeFactoDays: readonly Rule[] = [
  {
    id: 'midsummer-eve',
    name: 'Midsommarafton',
    date: weekdayFrom(6, 19, friday),
    source: semesterlagen,
  },
  { id: 'christmas-eve', name: 'Julafton', date: fixed(12, 24), source: semesterlagen },
  { id: 'new-years-eve', name: 'Nyårsafton', date: fixed(12, 31), source: semesterlagen },
];

/** Sweden's days off. The three de-facto days are included unless the company switches them off. */
export function swedishHolidays(year: number, options: HolidayOptions = {}): Holiday[] {
  checkYear(year);
  const deFacto = options.deFactoDaysOff === false ? [] : swedishDeFactoDays;
  return build(
    year,
    [
      ...swedishPublicHolidays.map((rule) => [rule, 'national', 'public-holiday'] as const),
      ...deFacto.map((rule) => [rule, 'national', 'de-facto'] as const),
    ],
    helgdagslagen,
  );
}

// ---------------------------------------------------------------------------------------------
// Germany: each state sets its own holidays. Nine are in every state's law (BMI); only the Tag der
// Deutschen Einheit is federal law. Every state law below was read on its official site.

const lawOf = (title: string, url: string): Source => ({ title, url, checked });

const nationwideSource = lawOf(
  'BMI: Nationale Feiertage',
  'https://www.bmi.bund.de/DE/themen/verfassung/staatliche-symbole/nationale-feiertage/nationale-feiertage-node.html',
);

const nationwide: readonly Rule[] = [
  { id: 'new-years-day', name: 'Neujahr', date: fixed(1, 1) },
  { id: 'good-friday', name: 'Karfreitag', date: fromEaster(-2) },
  { id: 'easter-monday', name: 'Ostermontag', date: fromEaster(1) },
  { id: 'may-day', name: 'Tag der Arbeit', date: fixed(5, 1) },
  { id: 'ascension-day', name: 'Christi Himmelfahrt', date: fromEaster(39) },
  { id: 'whit-monday', name: 'Pfingstmontag', date: fromEaster(50) },
  { id: 'german-unity-day', name: 'Tag der Deutschen Einheit', date: fixed(10, 3) },
  { id: 'christmas-day', name: '1. Weihnachtstag', date: fixed(12, 25) },
  { id: 'boxing-day', name: '2. Weihnachtstag', date: fixed(12, 26) },
];

const epiphany: Rule = { id: 'epiphany', name: 'Heilige Drei Könige', date: fixed(1, 6) };
const womensDay: Rule = { id: 'womens-day', name: 'Internationaler Frauentag', date: fixed(3, 8) };
const easterDay: Rule = { id: 'easter-sunday', name: 'Ostersonntag', date: fromEaster(0) };
const whitSunday: Rule = { id: 'whit-sunday', name: 'Pfingstsonntag', date: fromEaster(49) };
const corpusChristi: Rule = { id: 'corpus-christi', name: 'Fronleichnam', date: fromEaster(60) };
const peaceFestival: Rule = {
  id: 'peace-festival',
  name: 'Augsburger Friedensfest',
  date: fixed(8, 8),
};
const assumption: Rule = { id: 'assumption-day', name: 'Mariä Himmelfahrt', date: fixed(8, 15) };
const childrensDay: Rule = {
  id: 'world-childrens-day',
  name: 'Weltkindertag',
  date: fixed(9, 20),
};
const reformation: Rule = { id: 'reformation-day', name: 'Reformationstag', date: fixed(10, 31) };
const allSaints: Rule = { id: 'all-saints-day', name: 'Allerheiligen', date: fixed(11, 1) };
// The Wednesday before the last Sunday of the church year: between 16 and 22 November.
const repentance: Rule = {
  id: 'day-of-repentance',
  name: 'Buß- und Bettag',
  date: weekdayFrom(11, 16, wednesday),
};

// Berlin's one-off days. 8 May 2025 was voted in July 2024 and has since left the law's text.
const liberation2025: Rule = {
  id: 'liberation-day-2025',
  name: '80. Jahrestag der Befreiung vom Nationalsozialismus',
  date: once('2025-05-08'),
  source: lawOf(
    'Berlin.de: Einmaliger Feiertag am 8. Mai 2025',
    'https://www.berlin.de/aktuelles/9188766-958090-einmaliger-feiertag-am-8-mai-2025.html',
  ),
};
const uprising2028: Rule = {
  id: 'uprising-anniversary-2028',
  name: '75. Jahrestag des Aufstandes vom 17. Juni 1953',
  date: once('2028-06-17'),
};

interface StateRules {
  readonly source: Source;
  /** Public holidays in the whole state, on top of the nine. */
  readonly extra: readonly Rule[];
  /** Public holidays in only some of its towns, so off unless the company switches them on. */
  readonly municipal: readonly Rule[];
}

const states: Readonly<Record<GermanState, StateRules>> = {
  BW: {
    source: lawOf(
      'Baden-Württemberg: Feiertagsgesetz (FTG), § 1',
      'https://www.landesrecht-bw.de/bsbw/document/jlr-NNLBW00008DAE',
    ),
    extra: [epiphany, corpusChristi, allSaints],
    municipal: [],
  },
  BY: {
    source: lawOf(
      'Bayern: Feiertagsgesetz (FTG), Art. 1',
      'https://www.gesetze-bayern.de/Content/Document/BayFTG-1',
    ),
    extra: [epiphany, corpusChristi, allSaints],
    // Mariä Himmelfahrt in mainly Catholic municipalities; the Friedensfest in Augsburg only.
    municipal: [peaceFestival, assumption],
  },
  BE: {
    source: lawOf(
      'Berlin: Gesetz über die Sonn- und Feiertage, § 1',
      'https://gesetze.berlin.de/bsbe/document/jlr-NNLBE000049DF',
    ),
    extra: [womensDay, liberation2025, uprising2028],
    municipal: [],
  },
  BB: {
    source: lawOf(
      'Brandenburg: Feiertagsgesetz (FTG), § 2',
      'https://bravors.brandenburg.de/gesetze/ftg_2015',
    ),
    extra: [easterDay, whitSunday, reformation],
    municipal: [],
  },
  HB: {
    source: lawOf(
      'Bremen: Gesetz über die Sonn-, Gedenk- und Feiertage, § 2',
      'https://www.transparenz.bremen.de/metainformationen/gesetz-ueber-die-sonn-gedenk-und-feiertage-vom-12-november-1954-296390?asl=bremen203_tpgesetz.c.55340.de&template=20_gp_ifg_meta_detail_d',
    ),
    extra: [reformation],
    municipal: [],
  },
  HH: {
    source: lawOf(
      'Hamburg: Feiertagsgesetz, § 1',
      'https://www.landesrecht-hamburg.de/bsha/document/jlr-NNLHH00006CB9',
    ),
    extra: [reformation],
    municipal: [],
  },
  HE: {
    source: lawOf(
      'Hessen: Hessisches Feiertagsgesetz (HFeiertagsG), § 1',
      'https://www.rv.hessenrecht.hessen.de/bshe/document/jlr-NNLHE000051B5NN00000000002',
    ),
    extra: [corpusChristi],
    municipal: [],
  },
  MV: {
    source: lawOf(
      'Mecklenburg-Vorpommern: Feiertagsgesetz (FTG M-V), § 2',
      'https://www.landesrecht-mv.de/bsmv/document/jlr-NNLMV00007A2F',
    ),
    extra: [womensDay, reformation],
    municipal: [],
  },
  NI: {
    source: lawOf(
      'Niedersachsen: Niedersächsisches Gesetz über die Feiertage (NFeiertagsG), § 2',
      'https://voris.wolterskluwer-online.de/browse/document/f74bc6e7-6ded-3c2c-9afb-b34620456e56',
    ),
    extra: [reformation],
    municipal: [],
  },
  NW: {
    source: lawOf(
      'Nordrhein-Westfalen: Feiertagsgesetz NW, § 2',
      'https://recht.nrw.de/lrgv/gesetz/01012000-bekanntmachung-der-neufassung-des-gesetzes-ueber-die-sonn-und-feiertage/',
    ),
    extra: [corpusChristi, allSaints],
    municipal: [],
  },
  RP: {
    source: lawOf(
      'Rheinland-Pfalz: Feiertagsgesetz (LFtG), § 2',
      'https://landesrecht.rlp.de/bsrp/document/jlr-NNLRP00006125',
    ),
    extra: [corpusChristi, allSaints],
    municipal: [],
  },
  SL: {
    source: lawOf(
      'Saarland: Feiertagsgesetz (SFG), § 2',
      'https://recht.saarland.de/bssl/document/jlr-NNLSL0000A2D6NN00000000007',
    ),
    extra: [corpusChristi, assumption, allSaints],
    municipal: [],
  },
  SN: {
    source: lawOf(
      'Sachsen: Gesetz über Sonn- und Feiertage (SächsSFG), § 1',
      'https://www.revosax.sachsen.de/vorschrift/3997-SaechsSFG',
    ),
    extra: [reformation, repentance],
    // Fronleichnam only in the regions the Interior Ministry names by decree.
    municipal: [corpusChristi],
  },
  ST: {
    source: lawOf(
      'Sachsen-Anhalt: Gesetz über die Sonn- und Feiertage (FeiertG LSA), § 2',
      'https://www.landesrecht.sachsen-anhalt.de/bsst/document/jlr-NNLST0000411C',
    ),
    extra: [epiphany, reformation],
    municipal: [],
  },
  SH: {
    source: lawOf(
      'Schleswig-Holstein: Gesetz über Sonn- und Feiertage (SFTG), § 2',
      'https://www.gesetze-rechtsprechung.sh.juris.de/bssh/document/jlr-NNLSH00003261',
    ),
    extra: [reformation],
    municipal: [],
  },
  TH: {
    source: lawOf(
      'Thüringen: Feier- und Gedenktagsgesetz (ThürFGtG), § 2',
      'https://landesrecht.thueringen.de/bsth/document/jlr-NNLTH00003E03NN00000000006',
    ),
    extra: [childrensDay, reformation],
    // Fronleichnam in mainly Catholic municipalities named by decree.
    municipal: [corpusChristi],
  },
};

/** The 16 federal states, in the order of the law table above. */
export const germanStates = Object.keys(states) as GermanState[];

/** The days off that only some of a state's towns have, for a company to switch on. */
export function germanMunicipalHolidays(state: GermanState | null): readonly MunicipalHoliday[] {
  return state === null ? [] : states[state].municipal.map(({ id, name }) => ({ id, name }));
}

/** Every day that's town-only somewhere. */
export const municipalDays: readonly HolidayId[] = [
  ...new Set(germanStates.flatMap((state) => states[state].municipal.map((rule) => rule.id))),
];

/**
 * Germany's days off for a company in a federal state. Town-only days come back only when the
 * company has switched them on; without a state, only the nine days every state has.
 */
export function germanHolidays(year: number, options: HolidayOptions = {}): Holiday[] {
  checkYear(year);
  const { state } = options;
  const national = nationwide.map((rule) => [rule, 'national', 'public-holiday'] as const);
  if (state === undefined) return build(year, national, nationwideSource);
  if (!Object.hasOwn(states, state)) throw new RangeError('Unknown federal state.');

  const { source, extra, municipal } = states[state];
  const switchedOn = municipal.filter((rule) => options.municipalDays?.includes(rule.id));
  return build(
    year,
    [
      ...national,
      ...extra.map((rule) => [rule, 'state', 'public-holiday'] as const),
      ...switchedOn.map((rule) => [rule, 'some-municipalities', 'public-holiday'] as const),
    ],
    source,
  );
}
