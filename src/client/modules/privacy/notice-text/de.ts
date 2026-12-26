// Die Datenschutzhinweise für Beschäftigte auf Deutsch (SPEC-privacy §8.2, T29), für deutsche
// Firmen. Weichen die Sprachen voneinander ab, gilt die englische Fassung.
import type { NoticeText } from './types.ts';

const de: NoticeText = {
  language: 'de',
  name: 'Deutsch',
  // A soft hyphen, so the title breaks well on a narrow phone.
  title: 'Datenschutz\u00adhinweise für Beschäftigte',
  intro: (company) =>
    `${company} nutzt ERP System für die tägliche Arbeit. Diese Hinweise erklären, was die App ` +
    'über Sie speichert, wenn Sie dort arbeiten, warum, auf welcher Rechtsgrundlage und wie ' +
    'lange, und welche Rechte Sie haben.',
  controller: {
    title: 'Verantwortlich',
    text: (company) =>
      `${company} entscheidet, was die App über Sie speichert, und ist dafür verantwortlich: ` +
      'Die Firma ist Verantwortlicher im Sinne der DSGVO.',
    contact: 'Fragen zu Ihren Daten:',
    noContact:
      'Die Firma hat noch keinen Kontakt für Datenschutz angegeben. Fragen Sie einen ihrer ' +
      'Inhaber.',
  },
  sections: {
    title: 'Was die App über Sie speichert',
    intro:
      'Nur, was die Teile der App brauchen, die Ihre Firma nutzt. Jeder Teil sagt, was er ' +
      'speichert.',
    why: 'Zweck',
    basis: 'Rechtsgrundlage',
    kept: 'Speicherdauer',
    parts: {
      'identity.account': {
        title: 'Ihr Konto',
        what:
          'Ihr Name, Ihre dienstliche E-Mail-Adresse, Ihre Rolle in der Firma, die Sprache der ' +
          'E-Mails, die Sie bekommen, und Ihr Passwort, gespeichert nur als Hash, aus dem es ' +
          'sich nicht zurückrechnen lässt. Wenn Sie eingeladen wurden: die Einladung, mit Ihrer ' +
          'E-Mail-Adresse, Ihrer Rolle und wer sie geschickt hat.',
        why:
          'Um Ihnen ein Konto zu geben, Sie anzumelden, Ihren Namen Ihren Kolleginnen und ' +
          'Kollegen zu zeigen und die E-Mails zu schicken, die die App braucht, etwa ' +
          'Einladungen und neue Passwörter.',
        basis:
          'Ihr Beschäftigungsverhältnis: Die Firma braucht die Daten, um Ihre Arbeit zu ' +
          'organisieren (Art. 6 Abs. 1 lit. b DSGVO).',
        kept:
          'Solange Sie zur Firma gehören. Löscht ein Inhaber Sie aus der App oder löscht er die ' +
          'Firma, wird es sofort gelöscht. Eine Kopie bleibt in den verschlüsselten Backups der ' +
          'App, bis diese nach 30 Tagen gelöscht werden. Eine Einladung wird 30 Tage nach ihrer ' +
          'Annahme, ihrer Rücknahme oder ihrem Ablauf gelöscht.',
      },
      'identity.security': {
        title: 'Anmeldung und Sicherheit',
        what:
          'Der Schlüssel und die Backup-Codes für die Anmeldung in zwei Schritten, verschlüsselt ' +
          'oder als Hash gespeichert. Solange Sie angemeldet sind: wann die Sitzung begann, Ihre ' +
          'IP-Adresse und die Kennung Ihres Browsers. Ein Sicherheitsprotokoll mit Ereignissen ' +
          'wie Anmeldungen, abgelehnten Anmeldungen, Rollenwechseln, Exporten und Löschungen, ' +
          'mit Zeit, IP-Adresse und Browser. Bei Inhabern außerdem die Länder, aus denen sie ' +
          'sich angemeldet haben, und eine zufällige Kennung für jeden Browser, um sie vor neuen ' +
          'zu warnen.',
        why:
          'Um die Daten der Firma zu schützen: zu prüfen, dass Sie es sind, Sie abzumelden, wenn ' +
          'Sie länger weg waren, und Missbrauch zu erkennen und aufzuklären. Die Inhaber der ' +
          'Firma können das Sicherheitsprotokoll lesen.',
        basis:
          'Die Pflicht der Firma, personenbezogene Daten zu schützen (Art. 6 Abs. 1 lit. c und ' +
          'Art. 32 DSGVO), und ihr berechtigtes Interesse, Missbrauch zu erkennen (Art. 6 Abs. 1 ' +
          'lit. f DSGVO).',
        kept:
          'Sitzungen bis zur Abmeldung, höchstens 12 Stunden. Einträge im Sicherheitsprotokoll ' +
          '90 Tage; vorher kann sie nichts ändern oder löschen. Fehlgeschlagene Anmeldungen 24 ' +
          'Stunden nach der letzten. Länder und Browser eines Inhabers 400 Tage nach der letzten ' +
          'Nutzung.',
      },
      'staff.profile': {
        title: 'Ihre Arbeitsdaten',
        what:
          'Ihre dienstliche Telefonnummer, Ihre Position, Ihr Eintrittsdatum, Ihre Urlaubstage ' +
          'pro Jahr, Tage, die Ihnen für ein Urlaubsjahr gutgeschrieben oder abgezogen wurden, ' +
          'etwa übertragene, und wer Ihnen vorgesetzt ist. Sehen können sie die Inhaber der ' +
          'Firma, die Ihnen vorgesetzte Person und Sie selbst, sonst niemand. Die Telefonnummer ' +
          'können Sie selbst ändern.',
        why:
          'Um Sie zu erreichen, die Arbeit zu organisieren und zu wissen, wie viel Urlaub Ihnen ' +
          'zusteht.',
        basis:
          'Ihr Beschäftigungsverhältnis (Art. 6 Abs. 1 lit. b DSGVO), für die Urlaubstage auch ' +
          'das Bundesurlaubsgesetz (Art. 6 Abs. 1 lit. c DSGVO).',
        kept:
          'Solange Sie zur Firma gehören. Löscht ein Inhaber Sie aus der App oder löscht er die ' +
          'Firma, werden sie sofort gelöscht.',
      },
      'staff.leave': {
        title: 'Ihre Abwesenheiten',
        what:
          'Der Urlaub, den Sie beantragen, und die Krankmeldungen, die Sie abgeben: Art, Tage, ' +
          'Ihr Kommentar, ob die Abwesenheit genehmigt wurde, die Notiz zu einer Ablehnung und ' +
          'wer sie zuletzt geändert hat. Dass Sie krankgemeldet sind, ist eine Angabe zu Ihrer ' +
          'Gesundheit. Die App fragt nie, was Ihnen fehlt, und Sie müssen es nicht sagen. Sehen ' +
          'können Ihre Abwesenheiten die Ihnen vorgesetzte Person, die Inhaber der Firma und Sie ' +
          'selbst. Ihre Kolleginnen und Kollegen sehen im Kalender ab der laufenden Woche, dass ' +
          'Sie an Tagen mit genehmigter Abwesenheit nicht da sind, aber nie, warum. Die Art, Ihr ' +
          'Kommentar und die Notiz werden verschlüsselt gespeichert.',
        why:
          'Um über Ihren Urlaub zu entscheiden, die Arbeit zu planen und Ihnen den Urlaub und ' +
          'die Entgeltfortzahlung zu geben, die Ihnen gesetzlich zustehen.',
        basis:
          'Ihr Beschäftigungsverhältnis (Art. 6 Abs. 1 lit. b DSGVO) sowie das ' +
          'Bundesurlaubsgesetz und das Entgeltfortzahlungsgesetz (Art. 6 Abs. 1 lit. c DSGVO). ' +
          'Für Krankmeldungen die arbeitsrechtlichen Pflichten der Firma (Art. 9 Abs. 2 lit. b ' +
          'DSGVO mit § 26 Abs. 3 BDSG).',
        kept:
          'Zwei Jahre nach dem Ende des Kalenderjahres, in dem die Abwesenheit endete. Löscht ' +
          'ein Inhaber Sie aus der App oder löscht er die Firma, werden die Daten sofort gelöscht.',
      },
      'notifications.bell': {
        title: 'Benachrichtigungen',
        what:
          'Die Meldungen in der Glocke zu Dingen, die Sie betreffen, etwa dass jemand Neues ' +
          'dazugekommen ist, mit der Person, die es ausgelöst hat, und ob Sie sie gelesen haben.',
        why: 'Um Sie über Ihre Arbeit in der App zu informieren.',
        basis: 'Ihr Beschäftigungsverhältnis (Art. 6 Abs. 1 lit. b DSGVO).',
        kept: '90 Tage nach der letzten Änderung, und nur die neuesten 500.',
      },
      'customers.notes': {
        title: 'Notizen zu Kunden',
        what:
          'Die Notizen, die Sie zu den Kunden der Firma schreiben, mit Ihrem Namen, wann Sie sie ' +
          'geschrieben und wann Sie sie zuletzt geändert haben. Alle in der Firma können sie ' +
          'lesen.',
        why:
          'Damit Ihre Kolleginnen und Kollegen sehen, wer mehr über einen Kunden weiß, und Sie ' +
          'fragen können.',
        basis:
          'Das berechtigte Interesse der Firma, zu wissen, wer was über ihre Kunden geschrieben ' +
          'hat (Art. 6 Abs. 1 lit. f DSGVO).',
        kept:
          'Bis Sie, ein Inhaber oder ein Manager die Notiz löscht oder der Kunde gelöscht wird. ' +
          'Werden Sie aus der App gelöscht, verschwindet Ihr Name, die Notizen bleiben.',
      },
      'tasks.work': {
        title: 'Ihre Projekte, Aufgaben und Kommentare',
        what:
          'In welchen Projekten Sie sind, welche Aufgaben Ihre sind, bis wann und wann sie ' +
          'erledigt wurden, welche Projekte und Aufgaben Sie angelegt haben, welche Aufgaben Sie ' +
          'zuletzt geändert haben, und was Sie in Kommentaren geschrieben haben und wann. Die ' +
          'Inhaber und Manager der Firma können all das sehen. Die anderen in einem Projekt ' +
          'sehen, dass Sie dabei sind, und dessen Aufgaben und Kommentare mit Ihrem Namen. ' +
          'Ebenso, wer eine Aufgabe hat, die Sie kommentiert haben.',
        why:
          'Damit sich die Arbeit verteilen lässt, die richtigen Personen jedes Projekt öffnen ' +
          'können und alle sehen und besprechen können, was noch zu tun ist. Die App erstellt ' +
          'daraus keine Statistiken über Personen.',
        basis:
          'Das berechtigte Interesse der Firma, ihre Arbeit zu organisieren (Art. 6 Abs. 1 lit. f ' +
          'DSGVO).',
        kept:
          'Bis jemand Sie aus dem Projekt nimmt, die Aufgabe jemand anderem gibt oder eines von ' +
          'beiden löscht. Ein Kommentar verschwindet mit seiner Aufgabe, oder wenn Sie, ein ' +
          'Inhaber oder ein Manager ihn löschen. Werden Sie aus der App gelöscht, werden Sie aus ' +
          'Ihren Projekten genommen, und Ihre Aufgaben, Ihre Kommentare und was Sie angelegt ' +
          'haben bleiben ohne Ihren Namen.',
      },
      'sales.documents': {
        title: 'Angebote und Rechnungen, an denen Sie gearbeitet haben',
        what:
          'Welche Angebote und Rechnungen Sie angelegt, welche Sie versendet, ausgestellt oder ' +
          'storniert und welche Zahlungen Sie eingetragen haben, und wann. Die Inhaber und Manager ' +
          'der Firma können das sehen. Ihr Name wird auf keinem davon gedruckt.',
        why: 'Damit Kollegen wissen, wen sie zu einem Angebot oder einer Rechnung fragen können.',
        basis:
          'Das berechtigte Interesse der Firma zu wissen, wer ihre Angebote und Rechnungen ' +
          'bearbeitet hat (Art. 6 Abs. 1 lit. f DSGVO).',
        kept:
          'So lange wie das Angebot oder die Rechnung. Werden Sie aus der App gelöscht, ' +
          'verschwindet Ihr Name, die Dokumente bleiben.',
      },
      'calendar.appointments': {
        title: 'Ihre Termine',
        what:
          'Bei welchen Terminen Sie dabei sind, mit Titel, Zeit, Ort, Notizen und Kunde, und ' +
          'welche Sie angelegt oder zuletzt geändert haben. Alle in der Firma können all das ' +
          'sehen. Wer bei einem Termin dabei ist, erfährt, wenn er angelegt, verschoben oder ' +
          'gelöscht wird, und von wem.',
        why:
          'Damit alle wissen, wer wann wo ist, und niemand doppelt verplant wird. Die App ' +
          'erstellt daraus keine Statistiken über Personen.',
        basis:
          'Das berechtigte Interesse der Firma, ihre Arbeit zu organisieren (Art. 6 Abs. 1 lit. f ' +
          'DSGVO).',
        kept:
          'Zwei Jahre nach dem Ende des Termins, wenn ihn niemand vorher löscht. Werden Sie aus ' +
          'der App gelöscht, werden Sie aus Ihren Terminen genommen, die nur Ihre waren, werden ' +
          'gelöscht, und die Sie für andere angelegt haben, bleiben ohne Ihren Namen.',
      },
      'finance.expenses': {
        title: 'Ihre Ausgaben',
        what:
          'Die Ausgaben, die Sie eintragen oder bezahlt haben: Tag, Lieferant, Betrag, wofür es ' +
          'war, und der Beleg als Foto oder PDF. Wo ein Foto aufgenommen wurde, wird daraus ' +
          'entfernt. Außerdem, wer eine Ausgabe genehmigt, abgelehnt oder storniert hat und ' +
          'warum, und wann Sie Ihr Geld zurückbekommen haben. Sie und die Inhaber und Manager der ' +
          'Firma können das sehen.',
        why:
          'Damit die Firma ihre Kosten prüfen, Ihnen Ausgelegtes erstatten und ihre Bücher ' +
          'führen kann.',
        basis:
          'Ihr Beschäftigungsverhältnis, um Ihnen Geld zu erstatten (Art. 6 Abs. 1 lit. b DSGVO), und ' +
          'die Pflicht der Firma, Bücher und Belege aufzubewahren (Art. 6 Abs. 1 lit. c DSGVO).',
        kept:
          'Genehmigte und stornierte Ausgaben bis zum Ende des achten Jahres nach der Ausgabe, ' +
          'weil das Gesetz es verlangt. Abgelehnte ein Jahr nach der Antwort, und eine wartende, ' +
          'bis jemand antwortet oder Sie sie löschen. Werden Sie aus der App gelöscht, werden ' +
          'wartende und abgelehnte gelöscht, und die anderen bleiben ohne Ihren Namen. Auf einem ' +
          'Beleg kann er noch stehen.',
      },
      'company.details': {
        title: 'Die Firmendaten',
        what:
          'Wenn die Firma Sie in ihren Firmendaten nennt, als Kontakt für Datenschutz oder, bei ' +
          'einer GmbH oder UG, als Geschäftsführer oder Vorsitz des Aufsichtsrats: Ihren Namen ' +
          'oder Ihre E-Mail-Adresse.',
        why:
          'Über den Kontakt für Datenschutz erreichen Beschäftigte und Kunden die Firma zu ihren ' +
          'Daten. Die Geschäftsbriefe einer GmbH oder UG, etwa ihre Angebote und Rechnungen, ' +
          'müssen die Geschäftsführer und den Vorsitz des Aufsichtsrats nennen.',
        basis:
          'Für die Namen auf Geschäftsbriefen eine rechtliche Pflicht (Art. 6 Abs. 1 lit. c ' +
          'DSGVO mit § 35a GmbHG). Für den Kontakt das berechtigte Interesse der Firma, zu ' +
          'Datenschutzfragen erreichbar zu sein (Art. 6 Abs. 1 lit. f DSGVO).',
        kept: 'Solange die Firma Sie dort nennt.',
      },
    },
  },
  processor: {
    title: 'Wer die App betreibt',
    text: (company) =>
      `ERP System betreibt die App für ${company} und verarbeitet die Daten nur nach deren ` +
      'Weisung (Art. 28 DSGVO). Hostinger stellt Server, Datenbank und E-Mail der App in einem ' +
      'Rechenzentrum in der EU bereit. Niemand sonst erhält Ihre Daten, und sie bleiben in der EU.',
    link: 'Die Datenschutzerklärung von ERP System',
  },
  rights: {
    title: 'Ihre Rechte',
    text:
      'Sie können Auskunft über Ihre Daten verlangen, sie berichtigen oder löschen lassen, ihre ' +
      'Verarbeitung einschränken, sie in einer Datei erhalten, die Sie mitnehmen können, und ' +
      'Verarbeitungen widersprechen, die auf berechtigtem Interesse beruhen (Art. 15 bis 21 ' +
      'DSGVO).',
    how:
      'Wenden Sie sich an die Firma, über den Kontakt oben, oder an einen ihrer Inhaber. Die ' +
      'Inhaber können Ihre Daten in der App exportieren und löschen.',
  },
  complaint: {
    title: 'Beschwerde',
    text:
      'Wenn Sie meinen, dass die Firma mit Ihren Daten falsch umgeht, können Sie sich bei der ' +
      'Datenschutzaufsichtsbehörde beschweren:',
    noAuthority:
      'Wenn Sie meinen, dass die Firma mit Ihren Daten falsch umgeht, können Sie sich bei der ' +
      'Datenschutzaufsichtsbehörde des Bundeslands beschweren, in dem die Firma ihren Sitz hat. ' +
      'Diese Liste nennt jede:',
    list: 'Die Datenschutzaufsichtsbehörden in Deutschland',
  },
};

export default de;
