// The data protection authorities a company's staff can complain to (GDPR Art. 77, SPEC-privacy
// §8.2): Sweden's one, and in Germany one for the private sector in each federal state. Names and
// addresses as the authorities' official pages give them, checked 2026-12-21.
// - Germany: the BfDI's list of the state authorities, each entry checked against the authority's
//   own page where the BfDI's was cut short or had no street (Bayern, Bremen, Nordrhein-Westfalen).
// - Bayern has two authorities: the Landesamt (BayLDA) for companies, which is the one here, and the
//   Landesbeauftragter for public bodies.
import type { GermanState, Source, SupervisoryAuthority } from './types.ts';

const checked = '2026-12-21';

/** The BfDI's page for one state's authority. */
function bfdi(state: string, page: string): Source {
  return {
    title: `BfDI: Anschrift der Aufsichtsbehörde ${state}`,
    url: `https://www.bfdi.bund.de/SharedDocs/Adressen/DE/LfD/${page}.html`,
    checked,
  };
}

export const imy: SupervisoryAuthority = {
  name: 'Integritetsskyddsmyndigheten (IMY)',
  address: ['Box 8114', '104 20 Stockholm'],
  url: 'https://www.imy.se/',
  source: { title: 'IMY: Kontakta oss', url: 'https://www.imy.se/om-oss/kontakta-oss/', checked },
};

/** Where Sweden lists its authority: IMY is the only one. */
export const imyDirectory: Source = imy.source;

/** The Datenschutzkonferenz's list of every German authority, for a company without its state. */
export const germanDirectory: Source = {
  title: 'Datenschutzkonferenz: Datenschutzaufsichtsbehörden',
  url: 'https://www.datenschutzkonferenz-online.de/datenschutzaufsichtsbehoerden.html',
  checked,
};

export const germanAuthorities: Readonly<Record<GermanState, SupervisoryAuthority>> = {
  BW: {
    name: 'Der Landesbeauftragte für den Datenschutz und die Informationsfreiheit Baden-Württemberg',
    address: ['Heilbronner Straße 35', '70191 Stuttgart'],
    url: 'https://www.baden-wuerttemberg.datenschutz.de/',
    source: bfdi('Baden-Württemberg', 'BadenWuerttemberg'),
  },
  BY: {
    name: 'Bayerisches Landesamt für Datenschutzaufsicht',
    address: ['Promenade 18', '91522 Ansbach'],
    url: 'https://www.lda.bayern.de/',
    source: {
      title: 'BayLDA: Impressum',
      url: 'https://www.lda.bayern.de/de/impressum.html',
      checked,
    },
  },
  BE: {
    name: 'Berliner Beauftragte für Datenschutz und Informationsfreiheit',
    address: ['Alt-Moabit 59-61', '10555 Berlin'],
    url: 'https://www.datenschutz-berlin.de/',
    source: bfdi('Berlin', 'Berlin'),
  },
  BB: {
    name: 'Die Landesbeauftragte für den Datenschutz und für das Recht auf Akteneinsicht Brandenburg',
    address: ['Stahnsdorfer Damm 77', '14532 Kleinmachnow'],
    url: 'https://www.lda.brandenburg.de/',
    source: bfdi('Brandenburg', 'Brandenburg'),
  },
  HB: {
    name: 'Der Landesbeauftragte für Datenschutz und Informationsfreiheit der Freien Hansestadt Bremen',
    address: ['Georgstraße 122-124', '27570 Bremerhaven'],
    url: 'https://www.datenschutz.bremen.de/',
    source: {
      title: 'LfDI Bremen: Impressum',
      url: 'https://www.datenschutz.bremen.de/impressum-1478',
      checked,
    },
  },
  HH: {
    name: 'Der Hamburgische Beauftragte für Datenschutz und Informationsfreiheit',
    address: ['Ludwig-Erhard-Str. 22', '20459 Hamburg'],
    url: 'https://www.datenschutz-hamburg.de/',
    source: bfdi('Hamburg', 'Hamburg'),
  },
  HE: {
    name: 'Der Hessische Beauftragte für Datenschutz und Informationsfreiheit',
    address: ['Wilhelmstraße 7', '65185 Wiesbaden'],
    url: 'https://www.datenschutz.hessen.de/',
    source: bfdi('Hessen', 'Hessen'),
  },
  MV: {
    name: 'Der Landesbeauftragte für Datenschutz und Informationsfreiheit Mecklenburg-Vorpommern',
    address: ['Schloss Schwerin, Lennéstraße 1', '19053 Schwerin'],
    url: 'https://www.datenschutz-mv.de/',
    source: bfdi('Mecklenburg-Vorpommern', 'MecklenburgVorpommern'),
  },
  NI: {
    name: 'Der Landesbeauftragte für den Datenschutz Niedersachsen',
    address: ['Prinzenstraße 5', '30159 Hannover'],
    url: 'https://www.lfd.niedersachsen.de/',
    source: bfdi('Niedersachsen', 'Niedersachsen'),
  },
  NW: {
    name: 'Landesbeauftragte für Datenschutz und Informationsfreiheit Nordrhein-Westfalen',
    address: ['Kavalleriestr. 2-4', '40213 Düsseldorf'],
    url: 'https://www.ldi.nrw.de/',
    source: { title: 'LDI NRW: Impressum', url: 'https://www.ldi.nrw.de/impressum', checked },
  },
  RP: {
    name: 'Der Landesbeauftragte für den Datenschutz und die Informationsfreiheit Rheinland-Pfalz',
    address: ['Hintere Bleiche 34', '55116 Mainz'],
    url: 'https://www.datenschutz.rlp.de/',
    source: bfdi('Rheinland-Pfalz', 'Rheinland-Pfalz'),
  },
  SL: {
    name: 'Unabhängiges Datenschutzzentrum Saarland',
    address: ['Fritz-Dobisch-Straße 12', '66111 Saarbrücken'],
    url: 'https://www.datenschutz.saarland.de/',
    source: bfdi('Saarland', 'Saarland'),
  },
  SN: {
    name: 'Sächsische Datenschutz- und Transparenzbeauftragte',
    address: ['Maternistraße 17', '01067 Dresden'],
    url: 'https://www.datenschutz.sachsen.de/',
    source: bfdi('Sachsen', 'Sachsen'),
  },
  ST: {
    name: 'Landesbeauftragte für den Datenschutz Sachsen-Anhalt',
    address: ['Otto-von-Guericke-Straße 34a', '39104 Magdeburg'],
    url: 'https://datenschutz.sachsen-anhalt.de/',
    source: bfdi('Sachsen-Anhalt', 'Sachsen-Anhalt'),
  },
  SH: {
    name: 'Unabhängiges Landeszentrum für Datenschutz Schleswig-Holstein',
    address: ['Holstenstraße 98', '24103 Kiel'],
    url: 'https://www.datenschutzzentrum.de/',
    source: bfdi('Schleswig-Holstein', 'SchleswigHolstein'),
  },
  TH: {
    name: 'Thüringer Landesbeauftragter für den Datenschutz und die Informationsfreiheit',
    address: ['Häßlerstraße 8', '99096 Erfurt'],
    url: 'https://www.tlfdi.de/',
    source: bfdi('Thüringen', 'Thueringen'),
  },
};
