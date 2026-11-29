// Invoice rules (SPEC-jurisdiction §7). Each field quotes its law word for word, with its paragraph,
// and says when it applies. The app always issues full invoices, which satisfy both laws.
// Laws aren't protected by copyright in either country (URL 9 §, § 5 UrhG), so they're quoted.
import type {
  InvoiceField,
  InvoiceFieldCondition,
  InvoiceRules,
  InvoiceSituation,
  Source,
} from './types.ts';

const checked = '2026-11-29';

const applies: Readonly<Record<InvoiceFieldCondition, (situation: InvoiceSituation) => boolean>> = {
  always: () => true,
  'vat-registered': (situation) => !situation.smallBusinessExempt,
  'vat-charged': (situation) => !situation.smallBusinessExempt,
  exempt: (situation) => situation.smallBusinessExempt || situation.hasExemptLines,
  'supply-date-differs': (situation) => situation.supplyDateDiffers,
  'has-f-skatt': (situation) => situation.fSkatt === true,
  gmbh: (situation) => situation.gmbh === true,
  'not-in-v1': () => false,
};

function invoiceRules(
  requiredFields: readonly InvoiceField[],
  notes: Pick<InvoiceRules, 'smallBusinessExemptionNote' | 'fSkattNote'>,
): InvoiceRules {
  return {
    requiredFields,
    fieldsFor: (situation) => requiredFields.filter((field) => applies[field.when](situation)),
    ...notes,
  };
}

// ---------------------------------------------------------------------------------------------
// Sweden: mervärdesskattelagen (2023:200) 17 kap. 24 §, and skatteförfarandelagen for F-skatt.

const mervardesskattelagen: Source = {
  title: 'Mervärdesskattelag (2023:200), 17 kap. 24 §',
  url: 'https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/mervardesskattelag-2023200_sfs-2023-200/',
  checked,
};
const skatteforfarandelagen: Source = {
  title: 'Skatteförfarandelag (2011:1244), 10 kap. 12 §',
  url: 'https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/skatteforfarandelag-20111244_sfs-2011-1244/',
  checked,
};

const ml = (point: number, id: InvoiceField['id'], when: InvoiceFieldCondition, text: string) =>
  ({
    id,
    reference: `ML 17 kap. 24 § ${point}`,
    text,
    when,
    source: mervardesskattelagen,
  }) as const;

const swedishFields: readonly InvoiceField[] = [
  ml(1, 'issue-date', 'always', 'datum för utfärdandet'),
  ml(
    2,
    'invoice-number',
    'always',
    'ett löpnummer baserat på en eller flera serier, som unikt identifierar fakturan',
  ),
  ml(
    3,
    'seller-vat-number',
    'vat-registered',
    'leverantörens eller tillhandahållarens registreringsnummer för mervärdesskatt under vilket varorna har levererats eller tjänsterna har tillhandahållits',
  ),
  ml(
    4,
    'buyer-vat-number',
    'not-in-v1',
    'förvärvarens registreringsnummer för mervärdesskatt under vilket varorna eller tjänsterna har förvärvats, om förvärvaren är betalningsskyldig för mervärdesskatt för leveransen av varorna eller tillhandahållandet av tjänsterna eller det är fråga om en unionsintern varuförsäljning enligt 10 kap. 42 §',
  ),
  ml(
    5,
    'seller-name-address',
    'always',
    'leverantörens eller tillhandahållarens fullständiga namn och adress',
  ),
  ml(6, 'buyer-name-address', 'always', 'förvärvarens fullständiga namn och adress'),
  ml(
    7,
    'goods-or-services',
    'always',
    'de levererade varornas mängd och art eller de tillhandahållna tjänsternas omfattning och art',
  ),
  ml(
    8,
    'supply-date',
    'supply-date-differs',
    'datum då leveransen av varorna eller tillhandahållandet av tjänsterna utförts eller slutförts eller det datum då sådan förskotts- eller a conto-betalning som avses i 14 § gjorts, om ett sådant datum kan fastställas och det skiljer sig från datumet för fakturans utfärdande',
  ),
  ml(
    9,
    'net-per-rate',
    'always',
    'beskattningsunderlaget för varje skattesats eller undantag, enhetspriset exklusive skatt enligt denna lag, samt eventuell prisnedsättning eller rabatt om dessa inte är inkluderade i enhetspriset',
  ),
  ml(10, 'vat-rate', 'vat-charged', 'tillämpad mervärdesskattesats'),
  ml(
    11,
    'vat-amount',
    'vat-charged',
    'det mervärdesskattebelopp som ska betalas, om inte en särskild ordning tillämpas som utesluter en sådan uppgift',
  ),
  ml(
    12,
    'self-billing-note',
    'not-in-v1',
    'när faktura utfärdas av förvärvaren enligt 15 §, uppgiften självfakturering',
  ),
  ml(
    13,
    'exemption-note',
    'exempt',
    'vid undantag från skatteplikt, en hänvisning till a) den tillämpliga bestämmelsen i denna lag, b) den tillämpliga bestämmelsen i mervärdesskattedirektivet, eller c) en annan uppgift om att leveransen av varor eller tillhandahållandet av tjänster undantas från skatteplikt',
  ),
  ml(
    14,
    'reverse-charge-note',
    'not-in-v1',
    'när förvärvaren är skyldig att betala mervärdesskatten, uppgiften omvänd betalningsskyldighet',
  ),
  ml(
    15,
    'new-vehicle-details',
    'not-in-v1',
    'vid leverans av ett nytt transportmedel till ett annat EU-land, de uppgifter i 2 kap. 16 § som avgör att varan ska hänföras till ett sådant transportmedel',
  ),
  ml(
    16,
    'travel-margin-note',
    'not-in-v1',
    'vid tillämpning av den särskilda ordningen för resebyråer i 19 kap., uppgiften vinstmarginalbeskattning för resebyråer',
  ),
  ml(
    17,
    'margin-scheme-note',
    'not-in-v1',
    'vid tillämpning av den särskilda ordningen för begagnade varor, konstverk, samlarföremål och antikviteter i 20 kap., den eller de av följande uppgifter som är relevanta: a) vinstmarginalbeskattning för begagnade varor, b) vinstmarginalbeskattning för konstverk, eller c) vinstmarginalbeskattning för samlarföremål och antikviteter',
  ),
  // Not in ML: the payer may rely on F-skatt stated in a document such as the invoice.
  {
    id: 'f-skatt',
    reference: 'SFL 10 kap. 12 §',
    text: 'Den som betalar ut ersättning för arbete får godta en uppgift om godkännande för F-skatt från mottagaren om den lämnas i en handling som upprättas i samband med uppdraget och som innehåller nödvändiga identifikationsuppgifter för utbetalaren och mottagaren',
    when: 'has-f-skatt',
    source: skatteforfarandelagen,
  },
];

export const swedishInvoiceRules: InvoiceRules = invoiceRules(swedishFields, {
  // Skatteverket: "du måste skriva på fakturan att försäljningen är undantagen från momsplikt",
  // and ML 17 kap. 24 § 13 a) asks for the provision, which is 18 kap. 4 §.
  smallBusinessExemptionNote: {
    official: 'sv',
    text: {
      sv: 'Försäljningen är undantagen från momsplikt enligt 18 kap. 4 § mervärdesskattelagen.',
      en: 'The sale is exempt from VAT under Chapter 18, Section 4 of the Swedish VAT Act (mervärdesskattelagen).',
      de: 'Der Verkauf ist nach Kapitel 18 § 4 des schwedischen Mehrwertsteuergesetzes (mervärdesskattelagen) von der Mehrwertsteuer befreit.',
    },
    source: {
      title: 'Skatteverket: Fakturering när ditt företag är undantaget från momsplikt',
      url: 'https://www.skatteverket.se/momsbefrielse',
      checked,
    },
  },
  fSkattNote: {
    official: 'sv',
    text: {
      sv: 'Godkänd för F-skatt',
      en: 'Approved for F-tax (F-skatt)',
      de: 'Für F-Steuer zugelassen (F-skatt)',
    },
    source: {
      title: 'Skatteverket: F-skatt och FA-skatt',
      url: 'https://www.skatteverket.se/foretag/drivaforetag/startaochregistrera/fochfaskatt.4.58d555751259e4d661680006355.html',
      checked,
    },
  },
});

// ---------------------------------------------------------------------------------------------
// Germany: § 14 Abs. 4 Satz 1 UStG, and § 35a GmbHG for a GmbH's business letters.

const ustg14: Source = {
  title: '§ 14 UStG (Ausstellung von Rechnungen)',
  url: 'https://www.gesetze-im-internet.de/ustg_1980/__14.html',
  checked,
};
const gmbhg35a: Source = {
  title: '§ 35a GmbHG (Angaben auf Geschäftsbriefen)',
  url: 'https://www.gesetze-im-internet.de/gmbhg/__35a.html',
  checked,
};

const ustg = (number: number, id: InvoiceField['id'], when: InvoiceFieldCondition, text: string) =>
  ({ id, reference: `§ 14 Abs. 4 Satz 1 Nr. ${number} UStG`, text, when, source: ustg14 }) as const;

const nameAndAddress =
  'den vollständigen Namen und die vollständige Anschrift des leistenden Unternehmers und des Leistungsempfängers';
const rateOrExemption =
  'den anzuwendenden Steuersatz sowie den auf das Entgelt entfallenden Steuerbetrag oder im Fall einer Steuerbefreiung einen Hinweis darauf, dass für die Lieferung oder sonstige Leistung eine Steuerbefreiung gilt';

const germanFields: readonly InvoiceField[] = [
  ustg(1, 'seller-name-address', 'always', nameAndAddress),
  ustg(1, 'buyer-name-address', 'always', nameAndAddress),
  // A Kleinunternehmer has a tax number too, so this applies always.
  ustg(
    2,
    'seller-vat-number',
    'always',
    'die dem leistenden Unternehmer vom Finanzamt erteilte Steuernummer oder die ihm vom Bundeszentralamt für Steuern erteilte Umsatzsteuer-Identifikationsnummer',
  ),
  ustg(3, 'issue-date', 'always', 'das Ausstellungsdatum'),
  ustg(
    4,
    'invoice-number',
    'always',
    'eine fortlaufende Nummer mit einer oder mehreren Zahlenreihen, die zur Identifizierung der Rechnung vom Rechnungsaussteller einmalig vergeben wird (Rechnungsnummer)',
  ),
  ustg(
    5,
    'goods-or-services',
    'always',
    'die Menge und die Art (handelsübliche Bezeichnung) der gelieferten Gegenstände oder den Umfang und die Art der sonstigen Leistung',
  ),
  // Unlike Sweden, Germany asks for the supply date even when it is the issue date.
  ustg(
    6,
    'supply-date',
    'always',
    'den Zeitpunkt der Lieferung oder sonstigen Leistung; in den Fällen des Absatzes 5 Satz 1 den Zeitpunkt der Vereinnahmung des Entgelts oder eines Teils des Entgelts, sofern der Zeitpunkt der Vereinnahmung feststeht und nicht mit dem Ausstellungsdatum der Rechnung übereinstimmt',
  ),
  ustg(
    7,
    'net-per-rate',
    'always',
    'das nach Steuersätzen und einzelnen Steuerbefreiungen aufgeschlüsselte Entgelt für die Lieferung oder sonstige Leistung (§ 10) sowie jede im Voraus vereinbarte Minderung des Entgelts, sofern sie nicht bereits im Entgelt berücksichtigt ist',
  ),
  ustg(8, 'vat-rate', 'vat-charged', rateOrExemption),
  ustg(8, 'vat-amount', 'vat-charged', rateOrExemption),
  ustg(8, 'exemption-note', 'exempt', rateOrExemption),
  ustg(
    9,
    'buyer-retention-note',
    'not-in-v1',
    'in den Fällen des § 14b Abs. 1 Satz 5 einen Hinweis auf die Aufbewahrungspflicht des Leistungsempfängers',
  ),
  ustg(
    10,
    'self-billing-note',
    'not-in-v1',
    'in den Fällen der Ausstellung der Rechnung durch den Leistungsempfänger oder durch einen von ihm beauftragten Dritten gemäß Absatz 2 Satz 5 die Angabe „Gutschrift”',
  ),
  {
    id: 'company-register-details',
    reference: '§ 35a Abs. 1 Satz 1 GmbHG',
    text: 'die Rechtsform und der Sitz der Gesellschaft, das Registergericht des Sitzes der Gesellschaft und die Nummer, unter der die Gesellschaft in das Handelsregister eingetragen ist, sowie alle Geschäftsführer und, sofern die Gesellschaft einen Aufsichtsrat gebildet und dieser einen Vorsitzenden hat, der Vorsitzende des Aufsichtsrats mit dem Familiennamen und mindestens einem ausgeschriebenen Vornamen',
    when: 'gmbh',
    source: gmbhg35a,
  },
];

export const germanInvoiceRules: InvoiceRules = invoiceRules(germanFields, {
  // § 34a Satz 1 Nr. 5 UStDV asks for "einen Hinweis darauf, dass für die Lieferung oder sonstige
  // Leistung die Steuerbefreiung für Kleinunternehmer gilt (§ 19 des Gesetzes)". The BMF accepts
  // any wording that names the exemption clearly (BMF-Schreiben 18.03.2025).
  smallBusinessExemptionNote: {
    official: 'de',
    text: {
      de: 'Für diese Leistung gilt die Steuerbefreiung für Kleinunternehmer (§ 19 UStG).',
      en: 'The small-business exemption (Kleinunternehmer, § 19 UStG) applies to this supply, so no VAT is charged.',
      sv: 'För denna leverans gäller undantaget för småföretagare (Kleinunternehmer, § 19 UStG), så ingen moms tas ut.',
    },
    source: {
      title: '§ 34a UStDV (Rechnungen von Kleinunternehmern)',
      url: 'https://www.gesetze-im-internet.de/ustdv_1980/__34a.html',
      checked,
    },
  },
});
