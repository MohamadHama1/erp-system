// The sign-up emails (SPEC-identity §6), in the four interface languages. Plain text, so a company
// or person's name can't add markup. Subjects contain nothing the user typed, so no header can be
// added through them. Tokens are in the link's #fragment, which browsers never send to a server,
// so they can't end up in access logs or a Referer header.
import type { languages, Role } from '../../db/schema/index.ts';
import { throttleAfterFailures as throttleNotice } from './throttle.ts';

export type EmailLanguage = (typeof languages)[number];

interface Email {
  subject: string;
  text: string;
}

export interface VerificationDetails {
  readonly name: string;
  readonly companyName: string;
  readonly workspaceUrl: string;
  readonly link: string;
}

const verification: Record<EmailLanguage, (d: VerificationDetails) => Email> = {
  en: (d) => ({
    subject: 'Confirm your email to create your workspace',
    text: `Hi ${d.name},

Confirm your email address to finish creating ${d.companyName} on ERP System. Your workspace address will be ${d.workspaceUrl}.

${d.link}

The link works once and expires in 24 hours. If you didn't sign up, you can ignore this email: nothing is created until the link is opened.`,
  }),
  sv: (d) => ({
    subject: 'Bekräfta din e-postadress för att skapa din arbetsyta',
    text: `Hej ${d.name},

Bekräfta din e-postadress för att slutföra registreringen av ${d.companyName} i ERP System. Din arbetsytas adress blir ${d.workspaceUrl}.

${d.link}

Länken fungerar en gång och gäller i 24 timmar. Om det inte var du som registrerade dig kan du ignorera det här mejlet: ingenting skapas förrän länken öppnas.`,
  }),
  de: (d) => ({
    subject: 'Bestätigen Sie Ihre E-Mail-Adresse, um Ihren Arbeitsbereich zu erstellen',
    text: `Hallo ${d.name},

bestätigen Sie Ihre E-Mail-Adresse, um ${d.companyName} in ERP System anzulegen. Die Adresse Ihres Arbeitsbereichs lautet dann ${d.workspaceUrl}.

${d.link}

Der Link funktioniert einmal und ist 24 Stunden gültig. Falls Sie sich nicht registriert haben, können Sie diese E-Mail ignorieren: Es wird nichts angelegt, solange der Link nicht geöffnet wird.`,
  }),
  ar: (d) => ({
    subject: 'أكّد بريدك الإلكتروني لإنشاء مساحة العمل',
    text: `مرحبًا ${d.name}،

أكّد عنوان بريدك الإلكتروني لإكمال إنشاء ${d.companyName} على ERP System. سيكون عنوان مساحة عملك ${d.workspaceUrl}.

${d.link}

يعمل الرابط مرة واحدة وتنتهي صلاحيته بعد 24 ساعة. إذا لم تكن أنت من سجّل، يمكنك تجاهل هذه الرسالة: لن يُنشأ أي شيء ما لم يُفتح الرابط.`,
  }),
};

const accountExists: Record<EmailLanguage, (loginLink: string) => Email> = {
  en: (loginLink) => ({
    subject: 'Someone tried to sign up with your email',
    text: `Hi,

Someone tried to create a company on ERP System with this email address. You already have an account, so nothing was created.

If it was you, sign in to your workspace: ${loginLink}
If you've forgotten your password, you can reset it from the sign-in page.

If it wasn't you, you can ignore this email. Your account hasn't changed.`,
  }),
  sv: (loginLink) => ({
    subject: 'Någon försökte registrera sig med din e-postadress',
    text: `Hej,

Någon försökte skapa ett företag i ERP System med den här e-postadressen. Du har redan ett konto, så ingenting skapades.

Om det var du kan du logga in på din arbetsyta: ${loginLink}
Om du har glömt ditt lösenord kan du återställa det från inloggningssidan.

Om det inte var du kan du ignorera det här mejlet. Ditt konto har inte ändrats.`,
  }),
  de: (loginLink) => ({
    subject: 'Jemand hat versucht, sich mit Ihrer E-Mail-Adresse zu registrieren',
    text: `Hallo,

jemand hat versucht, mit dieser E-Mail-Adresse ein Unternehmen in ERP System anzulegen. Sie haben bereits ein Konto, deshalb wurde nichts angelegt.

Wenn Sie das waren, melden Sie sich bei Ihrem Arbeitsbereich an: ${loginLink}
Falls Sie Ihr Passwort vergessen haben, können Sie es auf der Anmeldeseite zurücksetzen.

Wenn Sie das nicht waren, können Sie diese E-Mail ignorieren. An Ihrem Konto hat sich nichts geändert.`,
  }),
  ar: (loginLink) => ({
    subject: 'حاول شخص ما التسجيل باستخدام بريدك الإلكتروني',
    text: `مرحبًا،

حاول شخص ما إنشاء شركة على ERP System باستخدام عنوان البريد الإلكتروني هذا. لديك حساب بالفعل، لذلك لم يُنشأ أي شيء.

إذا كنت أنت، فسجّل الدخول إلى مساحة عملك: ${loginLink}
إذا نسيت كلمة المرور، يمكنك إعادة تعيينها من صفحة تسجيل الدخول.

إذا لم تكن أنت، يمكنك تجاهل هذه الرسالة. لم يتغير شيء في حسابك.`,
  }),
};

export function signupVerificationEmail(
  language: EmailLanguage,
  details: VerificationDetails,
): Email {
  return verification[language](details);
}

export function signupAccountExistsEmail(language: EmailLanguage, loginLink: string): Email {
  return accountExists[language](loginLink);
}

// Sign-in emails (SPEC-identity §7, §13, T19).

const loginSlowdown: Record<EmailLanguage, (name: string) => Email> = {
  en: (name) => ({
    subject: 'Several failed sign-ins to your account',
    text: `Hi ${name},

There have been ${throttleNotice} failed attempts in a row to sign in with your email address on ERP System. To protect your account, each further attempt now has to wait a little longer.

If it was you, wait a minute and try again. If you've forgotten your password, you can reset it from the sign-in page.

If it wasn't you, nobody has signed in: that takes your password. You don't need to do anything.`,
  }),
  sv: (name) => ({
    subject: 'Flera misslyckade inloggningar på ditt konto',
    text: `Hej ${name},

Det har gjorts ${throttleNotice} misslyckade försök i rad att logga in med din e-postadress i ERP System. För att skydda ditt konto måste varje nytt försök nu vänta lite längre.

Om det var du kan du vänta en minut och försöka igen. Om du har glömt ditt lösenord kan du återställa det från inloggningssidan.

Om det inte var du har ingen loggat in: det kräver ditt lösenord. Du behöver inte göra något.`,
  }),
  de: (name) => ({
    subject: 'Mehrere fehlgeschlagene Anmeldungen bei Ihrem Konto',
    text: `Hallo ${name},

es gab ${throttleNotice} fehlgeschlagene Versuche in Folge, sich mit Ihrer E-Mail-Adresse bei ERP System anzumelden. Zum Schutz Ihres Kontos muss jeder weitere Versuch jetzt etwas länger warten.

Wenn Sie das waren, warten Sie eine Minute und versuchen Sie es erneut. Falls Sie Ihr Passwort vergessen haben, können Sie es auf der Anmeldeseite zurücksetzen.

Wenn Sie das nicht waren, hat sich niemand angemeldet: Dafür ist Ihr Passwort nötig. Sie müssen nichts tun.`,
  }),
  ar: (name) => ({
    subject: 'عدة محاولات فاشلة لتسجيل الدخول إلى حسابك',
    text: `مرحبًا ${name}،

جرت ${throttleNotice} محاولات متتالية فاشلة لتسجيل الدخول باستخدام بريدك الإلكتروني على ERP System. لحماية حسابك، يجب على كل محاولة جديدة الآن أن تنتظر وقتًا أطول قليلًا.

إذا كنت أنت، فانتظر دقيقة وحاول مرة أخرى. إذا نسيت كلمة المرور، يمكنك إعادة تعيينها من صفحة تسجيل الدخول.

إذا لم تكن أنت، فلم يسجّل أحد الدخول: فذلك يتطلب كلمة مرورك. لا تحتاج إلى فعل أي شيء.`,
  }),
};

export interface WorkspaceLink {
  readonly name: string;
  readonly link: string;
}

const list = (workspaces: readonly WorkspaceLink[]) =>
  workspaces.map((w) => `${w.name}\n${w.link}`).join('\n\n');

const workspaceReminder: Record<
  EmailLanguage,
  (name: string, workspaces: readonly WorkspaceLink[]) => Email
> = {
  en: (name, workspaces) => ({
    subject: 'Your workspaces on ERP System',
    text: `Hi ${name},

You asked which workspaces you can sign in to with this email address:

${list(workspaces)}

If you didn't ask, you can ignore this email.`,
  }),
  sv: (name, workspaces) => ({
    subject: 'Dina arbetsytor i ERP System',
    text: `Hej ${name},

Du frågade vilka arbetsytor du kan logga in på med den här e-postadressen:

${list(workspaces)}

Om det inte var du som frågade kan du ignorera det här mejlet.`,
  }),
  de: (name, workspaces) => ({
    subject: 'Ihre Arbeitsbereiche in ERP System',
    text: `Hallo ${name},

Sie haben gefragt, bei welchen Arbeitsbereichen Sie sich mit dieser E-Mail-Adresse anmelden können:

${list(workspaces)}

Falls Sie nicht gefragt haben, können Sie diese E-Mail ignorieren.`,
  }),
  ar: (name, workspaces) => ({
    subject: 'مساحات عملك على ERP System',
    text: `مرحبًا ${name}،

طلبت معرفة مساحات العمل التي يمكنك تسجيل الدخول إليها باستخدام عنوان البريد الإلكتروني هذا:

${list(workspaces)}

إذا لم تطلب ذلك، يمكنك تجاهل هذه الرسالة.`,
  }),
};

export function loginSlowdownEmail(language: EmailLanguage, name: string): Email {
  return loginSlowdown[language](name);
}

export function workspaceReminderEmail(
  language: EmailLanguage,
  name: string,
  workspaces: readonly WorkspaceLink[],
): Email {
  return workspaceReminder[language](name, workspaces);
}

export interface InvitationDetails {
  readonly inviterName: string;
  readonly companyName: string;
  readonly role: Role;
  readonly link: string;
}

/** The role names, as the app shows them in each language. */
export const roleNames: Record<EmailLanguage, Record<Role, string>> = {
  en: { owner: 'Owner', manager: 'Manager', employee: 'Employee' },
  sv: { owner: 'Ägare', manager: 'Chef', employee: 'Anställd' },
  de: { owner: 'Inhaber', manager: 'Manager', employee: 'Mitarbeiter' },
  ar: { owner: 'المالك', manager: 'المدير', employee: 'الموظف' },
};

const invitation: Record<EmailLanguage, (d: InvitationDetails, role: string) => Email> = {
  en: (d, role) => ({
    subject: 'You’re invited to join a workspace on ERP System',
    text: `Hi,

${d.inviterName} has invited you to join ${d.companyName} on ERP System, as ${role}.

Accept the invitation here:
${d.link}

The link works once and expires in 7 days. If you weren't expecting this, you can ignore this email: nothing happens unless the link is opened and accepted.`,
  }),
  sv: (d, role) => ({
    subject: 'Du har bjudits in till en arbetsyta i ERP System',
    text: `Hej,

${d.inviterName} har bjudit in dig till ${d.companyName} i ERP System, med rollen ${role}.

Tacka ja till inbjudan här:
${d.link}

Länken fungerar en gång och gäller i 7 dagar. Om du inte väntade dig det här kan du ignorera mejlet: ingenting händer om länken inte öppnas och inbjudan accepteras.`,
  }),
  de: (d, role) => ({
    subject: 'Sie wurden zu einem Arbeitsbereich in ERP System eingeladen',
    text: `Hallo,

${d.inviterName} hat Sie zu ${d.companyName} in ERP System eingeladen, mit der Rolle ${role}.

Hier nehmen Sie die Einladung an:
${d.link}

Der Link funktioniert einmal und ist 7 Tage gültig. Falls Sie damit nicht gerechnet haben, können Sie diese E-Mail ignorieren: Es passiert nichts, solange der Link nicht geöffnet und die Einladung angenommen wird.`,
  }),
  ar: (d, role) => ({
    subject: 'تمت دعوتك للانضمام إلى مساحة عمل على ERP System',
    text: `مرحبًا،

دعاك ${d.inviterName} للانضمام إلى ${d.companyName} على ERP System بدور ${role}.

اقبل الدعوة من هنا:
${d.link}

يعمل الرابط مرة واحدة وتنتهي صلاحيته بعد 7 أيام. إذا لم تكن تتوقع هذه الرسالة، يمكنك تجاهلها: لن يحدث شيء ما لم يُفتح الرابط وتُقبل الدعوة.`,
  }),
};

/** The invitation to join a company (SPEC-identity §9, T21), in the Owner's language. */
export function invitationEmail(language: EmailLanguage, details: InvitationDetails): Email {
  return invitation[language](details, roleNames[language][details.role]);
}

// Password reset emails (SPEC-identity §9, "T22: design and threat model").

export interface PasswordResetDetails {
  readonly name: string;
  readonly link: string;
}

const passwordReset: Record<EmailLanguage, (d: PasswordResetDetails) => Email> = {
  en: (d) => ({
    subject: 'Reset your ERP System password',
    text: `Hi ${d.name},

Someone asked to reset the password for this email address on ERP System. To choose a new password, open this link:
${d.link}

The link works once and expires in 30 minutes. If you didn't ask for this, you can ignore this email: your password stays as it is.`,
  }),
  sv: (d) => ({
    subject: 'Återställ ditt lösenord till ERP System',
    text: `Hej ${d.name},

Någon har bett om att återställa lösenordet för den här e-postadressen i ERP System. Öppna den här länken för att välja ett nytt lösenord:
${d.link}

Länken fungerar en gång och gäller i 30 minuter. Om du inte bad om det här kan du ignorera mejlet: ditt lösenord förblir som det är.`,
  }),
  de: (d) => ({
    subject: 'Setzen Sie Ihr Passwort für ERP System zurück',
    text: `Hallo ${d.name},

jemand hat darum gebeten, das Passwort für diese E-Mail-Adresse in ERP System zurückzusetzen. Öffnen Sie diesen Link, um ein neues Passwort zu wählen:
${d.link}

Der Link funktioniert einmal und ist 30 Minuten gültig. Falls Sie das nicht angefordert haben, können Sie diese E-Mail ignorieren: Ihr Passwort bleibt, wie es ist.`,
  }),
  ar: (d) => ({
    subject: 'أعد تعيين كلمة مرورك على ERP System',
    text: `مرحبًا ${d.name}،

طلب شخص ما إعادة تعيين كلمة المرور لعنوان البريد الإلكتروني هذا على ERP System. لاختيار كلمة مرور جديدة، افتح هذا الرابط:
${d.link}

يعمل الرابط مرة واحدة وتنتهي صلاحيته بعد 30 دقيقة. إذا لم تطلب ذلك، يمكنك تجاهل هذه الرسالة: ستبقى كلمة مرورك كما هي.`,
  }),
};

/** The link to choose a new password, in the language of the page it was asked for from. */
export function passwordResetEmail(language: EmailLanguage, details: PasswordResetDetails): Email {
  return passwordReset[language](details);
}

export interface PasswordChangedDetails {
  readonly name: string;
  /** Where to ask for a new link, if it wasn't them. */
  readonly resetLink: string;
}

const passwordChanged: Record<EmailLanguage, (d: PasswordChangedDetails) => Email> = {
  en: (d) => ({
    subject: 'Your ERP System password was changed',
    text: `Hi ${d.name},

The password for your ERP System account was just changed, and you were signed out everywhere. Sign in again with your new password and the code from your authenticator app.

If you didn't change it, reset your password at once and tell your company's Owner:
${d.resetLink}`,
  }),
  sv: (d) => ({
    subject: 'Ditt lösenord till ERP System har ändrats',
    text: `Hej ${d.name},

Lösenordet för ditt konto i ERP System har just ändrats, och du har loggats ut överallt. Logga in igen med ditt nya lösenord och koden från din autentiseringsapp.

Om det inte var du som ändrade det: återställ lösenordet direkt och berätta det för ditt företags ägare:
${d.resetLink}`,
  }),
  de: (d) => ({
    subject: 'Ihr Passwort für ERP System wurde geändert',
    text: `Hallo ${d.name},

das Passwort für Ihr Konto in ERP System wurde gerade geändert, und Sie wurden überall abgemeldet. Melden Sie sich mit Ihrem neuen Passwort und dem Code aus Ihrer Authenticator-App wieder an.

Falls Sie es nicht geändert haben, setzen Sie Ihr Passwort sofort zurück und informieren Sie den Inhaber Ihres Unternehmens:
${d.resetLink}`,
  }),
  ar: (d) => ({
    subject: 'تم تغيير كلمة مرورك على ERP System',
    text: `مرحبًا ${d.name}،

تم للتو تغيير كلمة المرور لحسابك على ERP System، وتم تسجيل خروجك من كل مكان. سجّل الدخول مجددًا بكلمة مرورك الجديدة والرمز من تطبيق المصادقة.

إذا لم تغيّرها أنت، فأعد تعيين كلمة مرورك فورًا وأبلغ مالك شركتك:
${d.resetLink}`,
  }),
};

/** The notice that the password changed (AUTH-6), in the language of the page it was changed on. */
export function passwordChangedEmail(
  language: EmailLanguage,
  details: PasswordChangedDetails,
): Email {
  return passwordChanged[language](details);
}

export interface TwoFactorResetDetails {
  readonly name: string;
  /** The Owner who reset it. */
  readonly ownerName: string;
  readonly companyName: string;
  /** Where to reset the password, if the person didn't ask for this. */
  readonly resetLink: string;
}

const twoFactorReset: Record<EmailLanguage, (d: TwoFactorResetDetails) => Email> = {
  en: (d) => ({
    subject: 'Your two-step sign-in for ERP System was reset',
    text: `Hi ${d.name},

${d.ownerName} at ${d.companyName} reset the two-step sign-in for your ERP System account, and you were signed out everywhere. The next time you sign in, you'll set it up again with your authenticator app and get new backup codes.

If you didn't ask for this, reset your password at once and tell ${d.ownerName}:
${d.resetLink}`,
  }),
  sv: (d) => ({
    subject: 'Din inloggning i två steg till ERP System har återställts',
    text: `Hej ${d.name},

${d.ownerName} på ${d.companyName} har återställt inloggningen i två steg för ditt konto i ERP System, och du har loggats ut överallt. Nästa gång du loggar in ställer du in den igen med din autentiseringsapp och får nya reservkoder.

Om du inte bad om det här: återställ ditt lösenord direkt och berätta det för ${d.ownerName}:
${d.resetLink}`,
  }),
  de: (d) => ({
    subject: 'Ihre Anmeldung in zwei Schritten für ERP System wurde zurückgesetzt',
    text: `Hallo ${d.name},

${d.ownerName} bei ${d.companyName} hat die Anmeldung in zwei Schritten für Ihr Konto in ERP System zurückgesetzt, und Sie wurden überall abgemeldet. Bei Ihrer nächsten Anmeldung richten Sie sie mit Ihrer Authenticator-App neu ein und erhalten neue Backup-Codes.

Falls Sie das nicht veranlasst haben, setzen Sie Ihr Passwort sofort zurück und informieren Sie ${d.ownerName}:
${d.resetLink}`,
  }),
  ar: (d) => ({
    subject: 'تمت إعادة تعيين تسجيل الدخول بخطوتين على ERP System',
    text: `مرحبًا ${d.name}،

أعاد ${d.ownerName} في ${d.companyName} تعيين تسجيل الدخول بخطوتين لحسابك على ERP System، وتم تسجيل خروجك من كل مكان. في المرة القادمة التي تسجّل فيها الدخول، ستُعدّه من جديد بتطبيق المصادقة وتحصل على رموز احتياطية جديدة.

إذا لم تطلب ذلك، فأعد تعيين كلمة مرورك فورًا وأبلغ ${d.ownerName}:
${d.resetLink}`,
  }),
};

/** The notice that an Owner reset the person's 2FA (T23), in the language the Owner was using. */
export function twoFactorResetEmail(
  language: EmailLanguage,
  details: TwoFactorResetDetails,
): Email {
  return twoFactorReset[language](details);
}
