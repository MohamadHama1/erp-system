// README.txt, the first thing a person opens in an export (SPEC-privacy §5.2): what the export is
// and what each file holds, in the Owner's language and then in English.
import type { CompanyInfo, Described, ExportLanguage } from './types.ts';

export interface ReadmeFacts {
  readonly company: CompanyInfo;
  /** The member or customer the export is about; undefined for the whole company. */
  readonly person: string | undefined;
  readonly at: Date;
  readonly files: readonly { readonly path: string; readonly about: Described }[];
}

interface Words {
  title: string;
  company: string;
  what: string;
  wholeCompany: string;
  aboutPerson: (name: string) => string;
  exported: string;
  filesTitle: string;
  notesTitle: string;
  notes: readonly string[];
}

const words: Record<ExportLanguage, Words> = {
  en: {
    title: 'ERP System: data export',
    company: 'Company',
    what: 'What',
    wholeCompany: 'All of the company’s data',
    aboutPerson: (name) => `The data about ${name}`,
    exported: 'Exported',
    filesTitle: 'What each file holds',
    notesTitle: 'About the files',
    notes: [
      'JSON files hold everything, nested as it belongs together. CSV files open in a spreadsheet: UTF-8, commas, one row per record.',
      "A CSV cell that starts with = + - or @ has a ' in front, so a spreadsheet shows it as text and never runs it as a formula.",
      'manifest.json lists every file with its SHA-256 checksum, so you can check that none has changed.',
      'Passwords, two-step sign-in keys, backup codes and the tokens in links are never exported.',
    ],
  },
  sv: {
    title: 'ERP System: dataexport',
    company: 'Företag',
    what: 'Innehåll',
    wholeCompany: 'Alla företagets uppgifter',
    aboutPerson: (name) => `Uppgifterna om ${name}`,
    exported: 'Exporterad',
    filesTitle: 'Vad varje fil innehåller',
    notesTitle: 'Om filerna',
    notes: [
      'JSON-filerna innehåller allt, ordnat som det hör ihop. CSV-filerna öppnas i ett kalkylprogram: UTF-8, kommatecken, en rad per post.',
      "En cell i en CSV-fil som börjar med = + - eller @ har ett ' framför, så att kalkylprogrammet visar den som text och aldrig kör den som en formel.",
      'manifest.json listar varje fil med dess SHA-256-kontrollsumma, så att du kan kontrollera att ingen har ändrats.',
      'Lösenord, nycklar för inloggning i två steg, reservkoder och koderna i länkar exporteras aldrig.',
    ],
  },
  de: {
    title: 'ERP System: Datenexport',
    company: 'Unternehmen',
    what: 'Inhalt',
    wholeCompany: 'Alle Daten des Unternehmens',
    aboutPerson: (name) => `Die Daten über ${name}`,
    exported: 'Exportiert',
    filesTitle: 'Was jede Datei enthält',
    notesTitle: 'Zu den Dateien',
    notes: [
      'JSON-Dateien enthalten alles, verschachtelt, wie es zusammengehört. CSV-Dateien öffnen sich in einer Tabellenkalkulation: UTF-8, Kommas, eine Zeile pro Eintrag.',
      "Eine CSV-Zelle, die mit = + - oder @ beginnt, hat ein ' davor, damit die Tabellenkalkulation sie als Text zeigt und nie als Formel ausführt.",
      'manifest.json führt jede Datei mit ihrer SHA-256-Prüfsumme auf, damit Sie prüfen können, dass keine verändert wurde.',
      'Passwörter, Schlüssel der Anmeldung in zwei Schritten, Backup-Codes und die Tokens in Links werden nie exportiert.',
    ],
  },
  ar: {
    title: 'ERP System: تصدير البيانات',
    company: 'الشركة',
    what: 'المحتوى',
    wholeCompany: 'كل بيانات الشركة',
    aboutPerson: (name) => `البيانات الخاصة بـ ${name}`,
    exported: 'تاريخ التصدير',
    filesTitle: 'ما يحتويه كل ملف',
    notesTitle: 'عن الملفات',
    notes: [
      'تحتوي ملفات JSON على كل شيء مرتّبًا كما يترابط. وتُفتح ملفات CSV في برنامج جداول البيانات: ترميز UTF-8 وفواصل وصف لكل سجل.',
      "الخلية في ملف CSV التي تبدأ بـ = أو + أو - أو @ تسبقها علامة '، فيعرضها برنامج الجداول نصًا ولا ينفذها كصيغة أبدًا.",
      'يسرد manifest.json كل ملف مع بصمة SHA-256 الخاصة به، لتتمكن من التحقق من أن أيًا منها لم يتغير.',
      'لا تُصدَّر أبدًا كلمات المرور ولا مفاتيح تسجيل الدخول بخطوتين ولا الرموز الاحتياطية ولا الرموز الموجودة في الروابط.',
    ],
  },
};

function section(language: ExportLanguage, facts: ReadmeFacts): string[] {
  const w = words[language];
  const at = new Intl.DateTimeFormat(language, {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(facts.at);
  const lines = [
    w.title,
    '='.repeat(w.title.length),
    '',
    `${w.company}: ${facts.company.name} (${facts.company.workspace})`,
    `${w.what}: ${facts.person === undefined ? w.wholeCompany : w.aboutPerson(facts.person)}`,
    `${w.exported}: ${at} (UTC)`,
    '',
    w.filesTitle,
    '-'.repeat(w.filesTitle.length),
  ];
  for (const file of facts.files) lines.push(file.path, `  ${file.about[language]}`, '');
  lines.push(w.notesTitle, '-'.repeat(w.notesTitle.length));
  for (const note of w.notes) lines.push(`- ${note}`);
  return lines;
}

/** The README's text: the Owner's language, then English unless that was English already. */
export function readme(language: ExportLanguage, facts: ReadmeFacts): Buffer {
  const lines = section(language, facts);
  if (language !== 'en') lines.push('', '', ...section('en', facts));
  return Buffer.from(`${lines.join('\r\n')}\r\n`, 'utf8');
}
