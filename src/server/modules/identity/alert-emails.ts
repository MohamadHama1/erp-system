// Security alert emails (LOG-3, SPEC-identity "T24: design", part 3), in the four interface
// languages. Plain text, like every identity email, and subjects never hold anything a user typed.
// - To the Owners and the person concerned: a change to who is an Owner.
// - To the person: two-step sign-in locked after 10 wrong codes.
// - To an Owner: a sign-in on a new device or from a new country.
// - To the operator (in English): many refused sign-ins from one address, or many server errors.
import { browserOf } from '../../../shared/user-agent.ts';
import type { Role } from '../../db/schema/index.ts';
import { roleNames, type EmailLanguage } from './emails.ts';

interface Email {
  subject: string;
  text: string;
}

/** What changed among a company's Owners. */
export type OwnerChange =
  | { kind: 'invited'; email: string }
  | { kind: 'promoted'; person: string }
  | { kind: 'demoted'; person: string; role: Role }
  | { kind: 'switched-off'; person: string }
  | { kind: 'switched-on'; person: string };

export interface OwnerChangeDetails {
  /** Who gets this email. */
  readonly name: string;
  /** The Owner who made the change. */
  readonly actorName: string;
  readonly companyName: string;
  readonly change: OwnerChange;
  /** The company's security log page. */
  readonly logLink: string;
}

function ownerChangeLine(language: EmailLanguage, d: OwnerChangeDetails): string {
  const { actorName: actor, companyName: company, change } = d;
  const role = (value: Role) => roleNames[language][value];
  const lines: Record<EmailLanguage, () => string> = {
    en: () => {
      switch (change.kind) {
        case 'invited':
          return `${actor} invited ${change.email} to join ${company} as an Owner.`;
        case 'promoted':
          return `${actor} made ${change.person} an Owner of ${company}.`;
        case 'demoted':
          return `${actor} changed the role of ${change.person} at ${company} from Owner to ${role(change.role)}.`;
        case 'switched-off':
          return `${actor} switched off the account of ${change.person}, an Owner of ${company}. They were signed out everywhere.`;
        case 'switched-on':
          return `${actor} switched the account of ${change.person}, an Owner of ${company}, on again.`;
      }
    },
    sv: () => {
      switch (change.kind) {
        case 'invited':
          return `${actor} har bjudit in ${change.email} till ${company} som ägare.`;
        case 'promoted':
          return `${actor} har gjort ${change.person} till ägare av ${company}.`;
        case 'demoted':
          return `${actor} har ändrat rollen för ${change.person} på ${company} från Ägare till ${role(change.role)}.`;
        case 'switched-off':
          return `${actor} har stängt av kontot för ${change.person}, ägare av ${company}. Personen har loggats ut överallt.`;
        case 'switched-on':
          return `${actor} har aktiverat kontot för ${change.person}, ägare av ${company}, igen.`;
      }
    },
    de: () => {
      switch (change.kind) {
        case 'invited':
          return `${actor} hat ${change.email} als Inhaber zu ${company} eingeladen.`;
        case 'promoted':
          return `${actor} hat ${change.person} zum Inhaber von ${company} gemacht.`;
        case 'demoted':
          return `${actor} hat die Rolle von ${change.person} bei ${company} von Inhaber zu ${role(change.role)} geändert.`;
        case 'switched-off':
          return `${actor} hat das Konto von ${change.person}, Inhaber von ${company}, deaktiviert. Die Person wurde überall abgemeldet.`;
        case 'switched-on':
          return `${actor} hat das Konto von ${change.person}, Inhaber von ${company}, wieder aktiviert.`;
      }
    },
    ar: () => {
      switch (change.kind) {
        case 'invited':
          return `دعا ${actor} العنوان ${change.email} للانضمام إلى ${company} بدور المالك.`;
        case 'promoted':
          return `جعل ${actor} ${change.person} مالكًا في ${company}.`;
        case 'demoted':
          return `غيّر ${actor} دور ${change.person} في ${company} من المالك إلى ${role(change.role)}.`;
        case 'switched-off':
          return `أوقف ${actor} حساب ${change.person}، أحد مالكي ${company}، وتم تسجيل خروجه من كل مكان.`;
        case 'switched-on':
          return `أعاد ${actor} تشغيل حساب ${change.person}، أحد مالكي ${company}.`;
      }
    },
  };
  return lines[language]();
}

const ownerChange: Record<EmailLanguage, (d: OwnerChangeDetails, line: string) => Email> = {
  en: (d, line) => ({
    subject: 'Security alert: a change to the Owners of your company',
    text: `Hi ${d.name},

${line}

Owners can do everything in ${d.companyName}, so every Owner hears when someone becomes one or stops being one. If you didn't expect this, talk to the other Owners at once. The security log shows who did what, and from where:
${d.logLink}`,
  }),
  sv: (d, line) => ({
    subject: 'Säkerhetsvarning: en ändring bland ägarna av ditt företag',
    text: `Hej ${d.name},

${line}

Ägare kan göra allt i ${d.companyName}, så alla ägare får veta när någon blir eller slutar vara ägare. Om du inte väntade dig det här: prata med de andra ägarna direkt. Säkerhetsloggen visar vem som gjorde vad, och varifrån:
${d.logLink}`,
  }),
  de: (d, line) => ({
    subject: 'Sicherheitshinweis: eine Änderung bei den Inhabern Ihrer Firma',
    text: `Hallo ${d.name},

${line}

Inhaber können in ${d.companyName} alles tun, deshalb erfahren alle Inhaber, wenn jemand Inhaber wird oder es nicht mehr ist. Falls Sie das nicht erwartet haben, sprechen Sie sofort mit den anderen Inhabern. Das Sicherheitsprotokoll zeigt, wer was von wo getan hat:
${d.logLink}`,
  }),
  ar: (d, line) => ({
    subject: 'تنبيه أمني: تغيير في مالكي شركتك',
    text: `مرحبًا ${d.name}،

${line}

يمكن للمالكين فعل كل شيء في ${d.companyName}، لذلك يعلم كل المالكين عندما يصبح شخص مالكًا أو يتوقف عن ذلك. إذا لم تكن تتوقع هذا، فتحدث مع المالكين الآخرين فورًا. يعرض سجل الأمان من فعل ماذا ومن أين:
${d.logLink}`,
  }),
};

export function ownerChangeEmail(language: EmailLanguage, details: OwnerChangeDetails): Email {
  return ownerChange[language](details, ownerChangeLine(language, details));
}

export interface TwoFactorLockedDetails {
  readonly name: string;
  readonly companyName: string;
  readonly minutes: number;
  /** Where to reset the password. */
  readonly resetLink: string;
}

const twoFactorLocked: Record<EmailLanguage, (d: TwoFactorLockedDetails) => Email> = {
  en: (d) => ({
    subject: 'Security alert: two-step sign-in is locked on your account',
    text: `Hi ${d.name},

Someone entered 10 wrong codes while signing in to your ERP System account at ${d.companyName}, so two-step sign-in is locked for ${d.minutes} minutes.

To get that far, they needed your password. If it wasn't you, reset your password now:
${d.resetLink}`,
  }),
  sv: (d) => ({
    subject: 'Säkerhetsvarning: inloggningen i två steg är låst för ditt konto',
    text: `Hej ${d.name},

Någon angav 10 felaktiga koder vid inloggning på ditt konto i ERP System hos ${d.companyName}, så inloggningen i två steg är låst i ${d.minutes} minuter.

För att komma så långt behövdes ditt lösenord. Om det inte var du: återställ ditt lösenord nu:
${d.resetLink}`,
  }),
  de: (d) => ({
    subject: 'Sicherheitshinweis: Die Anmeldung in zwei Schritten ist für Ihr Konto gesperrt',
    text: `Hallo ${d.name},

jemand hat bei der Anmeldung an Ihrem Konto in ERP System bei ${d.companyName} 10 falsche Codes eingegeben, deshalb ist die Anmeldung in zwei Schritten für ${d.minutes} Minuten gesperrt.

Dafür war Ihr Passwort nötig. Falls Sie das nicht waren, setzen Sie Ihr Passwort jetzt zurück:
${d.resetLink}`,
  }),
  ar: (d) => ({
    subject: 'تنبيه أمني: قُفل تسجيل الدخول بخطوتين لحسابك',
    text: `مرحبًا ${d.name}،

أدخل شخص ما 10 رموز خاطئة عند تسجيل الدخول إلى حسابك على ERP System في ${d.companyName}، لذلك قُفل تسجيل الدخول بخطوتين لمدة ${d.minutes} دقيقة.

للوصول إلى هذه الخطوة كانت كلمة مرورك مطلوبة. إذا لم تكن أنت، فأعد تعيين كلمة مرورك الآن:
${d.resetLink}`,
  }),
};

export function twoFactorLockedEmail(
  language: EmailLanguage,
  details: TwoFactorLockedDetails,
): Email {
  return twoFactorLocked[language](details);
}

export interface NewSignInDetails {
  readonly name: string;
  readonly companyName: string;
  readonly at: Date;
  readonly ip: string;
  readonly userAgent: string;
  /** ISO 3166-1 alpha-2, when the address has one. */
  readonly country: string | undefined;
  readonly newDevice: boolean;
  readonly newCountry: boolean;
  readonly resetLink: string;
  readonly logLink: string;
}

/** DB-IP's licence (CC BY 4.0) asks for this wherever its data is used (data/README.md). */
export const dbIpCredit = 'IP Geolocation by DB-IP (https://db-ip.com)';

const newSignInWords: Record<
  EmailLanguage,
  {
    where: { both: string; device: string; country: string };
    on: string;
    unknownDevice: string;
    labels: [when: string, device: string, ip: string, country: string];
    subject: string;
    body: (d: NewSignInDetails, where: string, facts: string) => string;
  }
> = {
  en: {
    where: {
      both: 'on a device and from a country not seen before',
      device: 'on a device not seen before',
      country: 'from a country not seen before',
    },
    on: 'on',
    unknownDevice: 'an unknown browser',
    labels: ['When', 'Device', 'IP address', 'Country'],
    subject: 'Security alert: a new sign-in to your ERP System account',
    body: (d, where, facts) => `Hi ${d.name},

Your Owner account at ${d.companyName} was just signed in to ${where}:

${facts}

If this was you, there's nothing to do. If it wasn't, someone has your password and a code from your authenticator app: reset your password now, and check the security log.
Reset your password: ${d.resetLink}
Security log: ${d.logLink}`,
  },
  sv: {
    where: {
      both: 'på en enhet och från ett land som inte setts förut',
      device: 'på en enhet som inte setts förut',
      country: 'från ett land som inte setts förut',
    },
    on: 'på',
    unknownDevice: 'en okänd webbläsare',
    labels: ['När', 'Enhet', 'IP-adress', 'Land'],
    subject: 'Säkerhetsvarning: en ny inloggning på ditt konto i ERP System',
    body: (d, where, facts) => `Hej ${d.name},

Någon loggade just in på ditt ägarkonto hos ${d.companyName} ${where}:

${facts}

Om det var du behöver du inte göra något. Om det inte var du har någon ditt lösenord och en kod från din autentiseringsapp: återställ ditt lösenord nu och titta i säkerhetsloggen.
Återställ lösenordet: ${d.resetLink}
Säkerhetslogg: ${d.logLink}`,
  },
  de: {
    where: {
      both: 'auf einem Gerät und aus einem Land, die bisher nicht bekannt waren,',
      device: 'auf einem Gerät, das bisher nicht bekannt war,',
      country: 'aus einem Land, das bisher nicht bekannt war,',
    },
    on: 'unter',
    unknownDevice: 'ein unbekannter Browser',
    labels: ['Wann', 'Gerät', 'IP-Adresse', 'Land'],
    subject: 'Sicherheitshinweis: eine neue Anmeldung an Ihrem Konto in ERP System',
    body: (d, where, facts) => `Hallo ${d.name},

an Ihrem Inhaber-Konto bei ${d.companyName} hat sich gerade jemand ${where} angemeldet:

${facts}

Wenn Sie das waren, ist nichts zu tun. Wenn nicht, kennt jemand Ihr Passwort und hat einen Code aus Ihrer Authenticator-App: Setzen Sie Ihr Passwort jetzt zurück und prüfen Sie das Sicherheitsprotokoll.
Passwort zurücksetzen: ${d.resetLink}
Sicherheitsprotokoll: ${d.logLink}`,
  },
  ar: {
    where: {
      both: 'من جهاز ومن بلد لم يُشاهدا من قبل',
      device: 'من جهاز لم يُشاهد من قبل',
      country: 'من بلد لم يُشاهد من قبل',
    },
    on: 'على',
    unknownDevice: 'متصفح غير معروف',
    labels: ['الوقت', 'الجهاز', 'عنوان IP', 'البلد'],
    subject: 'تنبيه أمني: تسجيل دخول جديد إلى حسابك على ERP System',
    body: (d, where, facts) => `مرحبًا ${d.name}،

سُجّل الدخول للتو إلى حساب المالك الخاص بك في ${d.companyName} ${where}:

${facts}

إذا كنت أنت، فلا داعي لفعل شيء. وإذا لم تكن أنت، فهناك من يعرف كلمة مرورك ولديه رمز من تطبيق المصادقة: أعد تعيين كلمة مرورك الآن وراجع سجل الأمان.
إعادة تعيين كلمة المرور: ${d.resetLink}
سجل الأمان: ${d.logLink}`,
  },
};

export function newSignInEmail(language: EmailLanguage, d: NewSignInDetails): Email {
  const words = newSignInWords[language];
  let where = words.where.country;
  if (d.newDevice) where = d.newCountry ? words.where.both : words.where.device;
  const named = browserOf(d.userAgent);
  let device = words.unknownDevice;
  if (named !== undefined) {
    device =
      named.system === undefined ? named.browser : `${named.browser} ${words.on} ${named.system}`;
  }
  const at = new Intl.DateTimeFormat(language, {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(d.at);
  const [whenLabel, deviceLabel, ipLabel, countryLabel] = words.labels;
  const facts = [`${whenLabel}: ${at} (UTC)`, `${deviceLabel}: ${device}`, `${ipLabel}: ${d.ip}`];
  if (d.country !== undefined) {
    const countryName =
      new Intl.DisplayNames([language], { type: 'region' }).of(d.country) ?? d.country;
    facts.push(`${countryLabel}: ${countryName}`);
  }
  const text = words.body(d, where, facts.join('\n'));
  return {
    subject: words.subject,
    text: d.country === undefined ? text : `${text}\n\n${dbIpCredit}`,
  };
}
