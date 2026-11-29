// The sign-up emails (SPEC-identity §6), in the four interface languages. Plain text, so a company
// or person's name can't add markup. Subjects contain nothing the user typed, so no header can be
// added through them. Tokens are in the link's #fragment, which browsers never send to a server,
// so they can't end up in access logs or a Referer header.
import type { languages } from '../../db/schema/index.ts';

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
