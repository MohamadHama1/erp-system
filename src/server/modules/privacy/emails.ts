// The emails export and deletion send (SPEC-privacy §5.3, §7). Identity's alerts send each in its
// recipient's language and log it as `alert_sent`.
// - A whole company's export: every Owner, naming who exported it and when.
// - The company's deletion: every member, before anything is removed.
import type { AlertRecipient } from '../identity/alerts.ts';

type Message = { subject: string; text: string };

export interface CompanyExport {
  readonly actorName: string;
  readonly companyName: string;
  readonly at: Date;
  /** The security log, to see who exported it and from where. */
  readonly logLink: string;
}

export interface CompanyDeleted {
  readonly actorName: string;
  readonly companyName: string;
}

const exportMessages: Record<
  AlertRecipient['language'],
  (to: string, e: CompanyExport, at: string) => Message
> = {
  en: (to, e, at) => ({
    subject: `Security alert: all of ${e.companyName}’s data was exported`,
    text: `Hi ${to},

${e.actorName} exported all of ${e.companyName}’s data from ERP System on ${at} (UTC): every member’s account details, the company profile with its bank details, and the rest.

If you didn’t expect this, talk to the other Owners at once, and check the security log:
${e.logLink}`,
  }),
  sv: (to, e, at) => ({
    subject: `Säkerhetsvarning: alla uppgifter för ${e.companyName} har exporterats`,
    text: `Hej ${to},

${e.actorName} exporterade alla uppgifter för ${e.companyName} från ERP System ${at} (UTC): varje medlems kontouppgifter, företagsprofilen med bankuppgifterna, och resten.

Om du inte väntade dig det här: prata med de andra ägarna direkt och kontrollera säkerhetsloggen:
${e.logLink}`,
  }),
  de: (to, e, at) => ({
    subject: `Sicherheitshinweis: Alle Daten von ${e.companyName} wurden exportiert`,
    text: `Hallo ${to},

${e.actorName} hat am ${at} (UTC) alle Daten von ${e.companyName} aus ERP System exportiert: die Kontodaten aller Mitglieder, das Unternehmensprofil mit der Bankverbindung und alles Weitere.

Falls Sie das nicht erwartet haben, sprechen Sie sofort mit den anderen Inhabern und prüfen Sie das Sicherheitsprotokoll:
${e.logLink}`,
  }),
  ar: (to, e, at) => ({
    subject: `تنبيه أمني: صُدّرت كل بيانات شركة ${e.companyName}`,
    text: `مرحبًا ${to}،

صدّر ${e.actorName} كل بيانات شركة ${e.companyName} من ERP System في ${at} (UTC): بيانات حساب كل عضو، وملف الشركة مع بياناتها المصرفية، وكل ما سوى ذلك.

إذا لم تكن تتوقع هذا، فتحدث مع المالكين الآخرين فورًا وتحقق من سجل الأمان:
${e.logLink}`,
  }),
};

const deletedMessages: Record<
  AlertRecipient['language'],
  (to: string, d: CompanyDeleted) => Message
> = {
  en: (to, d) => ({
    subject: `${d.companyName} was deleted from ERP System`,
    text: `Hi ${to},

${d.actorName} deleted ${d.companyName} from ERP System, with everything in it, your account included. You can’t sign in to it any more, and it can’t be undone.

If you need anything from it, ask ${d.actorName}, who could download all of its data before deleting it.

You can use this email address for a new account whenever you like.`,
  }),
  sv: (to, d) => ({
    subject: `${d.companyName} har raderats från ERP System`,
    text: `Hej ${to},

${d.actorName} har raderat ${d.companyName} från ERP System, med allt innehåll, även ditt konto. Du kan inte logga in där längre, och det går inte att ångra.

Om du behöver något därifrån, fråga ${d.actorName}, som kunde ladda ner alla uppgifter innan företaget raderades.

Du kan använda den här e-postadressen för ett nytt konto när du vill.`,
  }),
  de: (to, d) => ({
    subject: `${d.companyName} wurde aus ERP System gelöscht`,
    text: `Hallo ${to},

${d.actorName} hat ${d.companyName} mit allen Inhalten aus ERP System gelöscht, auch Ihr Konto. Sie können sich dort nicht mehr anmelden, und das lässt sich nicht rückgängig machen.

Wenn Sie etwas daraus brauchen, fragen Sie ${d.actorName}: Vor dem Löschen konnten alle Daten heruntergeladen werden.

Sie können diese E-Mail-Adresse jederzeit für ein neues Konto verwenden.`,
  }),
  ar: (to, d) => ({
    subject: `حُذفت شركة ${d.companyName} من ERP System`,
    text: `مرحبًا ${to}،

حذف ${d.actorName} شركة ${d.companyName} من ERP System بكل ما فيها، بما في ذلك حسابك. لم يعد بإمكانك تسجيل الدخول إليها، ولا يمكن التراجع عن ذلك.

إذا كنت تحتاج شيئًا منها، فاسأل ${d.actorName}: كان بالإمكان تنزيل كل بياناتها قبل حذفها.

يمكنك استخدام عنوان البريد الإلكتروني هذا لحساب جديد متى شئت.`,
  }),
};

export function companyExportEmail(to: AlertRecipient, details: CompanyExport): Message {
  const at = new Intl.DateTimeFormat(to.language, {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(details.at);
  return exportMessages[to.language](to.name, details, at);
}

export function companyDeletedEmail(to: AlertRecipient, details: CompanyDeleted): Message {
  return deletedMessages[to.language](to.name, details);
}
