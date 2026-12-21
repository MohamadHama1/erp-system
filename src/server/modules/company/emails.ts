// The email every Owner gets when the bank details change (SPEC-company §8): which fields changed
// and who changed them, never the values, and what to do if it wasn't expected. Identity's alerts
// send it in each Owner's language and log it as `alert_sent`.
import type { AlertRecipient } from '../identity/alerts.ts';

export interface BankChange {
  readonly actorName: string;
  readonly companyName: string;
  /** Bankgiro, Plusgiro, IBAN or BIC: the same words in every language. */
  readonly fields: readonly string[];
  /** The company settings page, to check them. */
  readonly settingsLink: string;
  /** The security log, to see who changed them and from where. */
  readonly logLink: string;
}

const fieldNames: Readonly<Record<string, string>> = {
  bankgiro: 'Bankgiro',
  plusgiro: 'Plusgiro',
  iban: 'IBAN',
  bic: 'BIC',
};

type Message = { subject: string; text: string };

const messages: Record<
  AlertRecipient['language'],
  (to: string, c: BankChange, fields: string) => Message
> = {
  en: (to, c, fields) => ({
    subject: `Security alert: the bank details of ${c.companyName} changed`,
    text: `Hi ${to},

${c.actorName} changed the bank details of ${c.companyName}: ${fields}. Invoices print them, so customers will pay to them from now on.

If you didn't expect this, check them in the company settings at once and talk to the other Owners. Changing where customers send money is a common kind of fraud.
${c.settingsLink}

The security log shows who changed them, and from where:
${c.logLink}`,
  }),
  sv: (to, c, fields) => ({
    subject: `Säkerhetsvarning: bankuppgifterna för ${c.companyName} har ändrats`,
    text: `Hej ${to},

${c.actorName} har ändrat bankuppgifterna för ${c.companyName}: ${fields}. Fakturorna visar dem, så kunderna betalar dit från och med nu.

Om du inte väntade dig det här: kontrollera dem i företagsinställningarna direkt och prata med de andra ägarna. Att ändra vart kunderna skickar pengar är ett vanligt sätt att bedra företag.
${c.settingsLink}

Säkerhetsloggen visar vem som ändrade dem, och varifrån:
${c.logLink}`,
  }),
  de: (to, c, fields) => ({
    subject: `Sicherheitshinweis: Die Bankverbindung von ${c.companyName} wurde geändert`,
    text: `Hallo ${to},

${c.actorName} hat die Bankverbindung von ${c.companyName} geändert: ${fields}. Rechnungen enthalten sie, deshalb zahlen Kunden ab jetzt dorthin.

Falls Sie das nicht erwartet haben, prüfen Sie sie sofort in den Firmeneinstellungen und sprechen Sie mit den anderen Inhabern. Die Bankverbindung zu ändern, an die Kunden zahlen, ist eine häufige Betrugsmasche.
${c.settingsLink}

Das Sicherheitsprotokoll zeigt, wer sie geändert hat und von wo:
${c.logLink}`,
  }),
  ar: (to, c, fields) => ({
    subject: `تنبيه أمني: تغيّرت البيانات المصرفية لشركة ${c.companyName}`,
    text: `مرحبًا ${to}،

غيّر ${c.actorName} البيانات المصرفية لشركة ${c.companyName}: ${fields}. تظهر هذه البيانات على الفواتير، لذلك سيدفع العملاء إليها من الآن.

إذا لم تكن تتوقع هذا، فتحقق منها في إعدادات الشركة فورًا وتحدث مع المالكين الآخرين. تغيير الحساب الذي يدفع إليه العملاء طريقة احتيال شائعة.
${c.settingsLink}

يعرض سجل الأمان من غيّرها ومن أين:
${c.logLink}`,
  }),
};

export function bankChangeEmail(to: AlertRecipient, change: BankChange): Message {
  const fields = new Intl.ListFormat(to.language, { type: 'conjunction' }).format(
    change.fields.map((field) => fieldNames[field] ?? field),
  );
  return messages[to.language](to.name, change, fields);
}
