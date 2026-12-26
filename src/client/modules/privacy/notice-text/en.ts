// The staff privacy notice in English (SPEC-privacy §8.2, T29), for every company. Where the
// languages differ, this one applies.
import type { NoticeSectionText, NoticeText } from './types.ts';

const companyDetailsWhy =
  'The privacy contact is how staff and customers reach the company about their data.';

const companyDetails: Record<'SE' | 'DE', NoticeSectionText> = {
  SE: {
    title: 'The company’s details',
    what: 'If the company names you as its privacy contact in its details: your email address.',
    why: companyDetailsWhy,
    basis:
      'The company’s legitimate interest in being reachable about personal data (GDPR Article 6(1)(f)).',
    kept: 'As long as the company names you there.',
  },
  DE: {
    title: 'The company’s details',
    what:
      'If the company names you in its details, as its privacy contact or, for a GmbH or UG, as a ' +
      'managing director or the chair of its supervisory board: your name or email address.',
    why:
      `${companyDetailsWhy} A GmbH’s or UG’s business letters, such as its quotes and invoices, ` +
      'must name its managing directors and the chair of its supervisory board.',
    basis:
      'For the names on business letters, a legal duty (GDPR Article 6(1)(c), with § 35a GmbHG). ' +
      'For the privacy contact, the company’s legitimate interest in being reachable about ' +
      'personal data (Article 6(1)(f)).',
    kept: 'As long as the company names you there.',
  },
};

const leaveWhat =
  'The leave you ask for and the sick leave you report: its type, its days, your comment, whether ' +
  'it was approved, the note if it wasn’t, and who last changed it. That you’re on sick leave is ' +
  'health data. The app never asks what’s wrong, and you don’t need to say. You, your manager and ' +
  'the company’s Owners can see your leave. Your colleagues see in the calendar that you’re ' +
  'absent on days with approved leave, from the current week on, and never why. Its type, your ' +
  'comment and the note are stored encrypted.';
const leaveWhy =
  'To decide on your leave, plan the work, and give you the leave and the sick pay the law gives you.';

const leave: Record<'SE' | 'DE', NoticeSectionText> = {
  SE: {
    title: 'Your leave',
    what: leaveWhat,
    why: leaveWhy,
    basis:
      'Your employment (GDPR Article 6(1)(b)) and the laws on paid leave and sick pay (Article ' +
      '6(1)(c)). For sick leave, the company’s duties under employment law (Article 9(2)(b), with ' +
      'chapter 3, section 2 of Sweden’s Data Protection Act, 2018:218).',
    kept:
      'Two years after the end of the leave year your leave ended in. The leave year runs from 1 ' +
      'April to 31 March. When an Owner deletes you from the app, or deletes the company, it’s ' +
      'deleted at once.',
  },
  DE: {
    title: 'Your leave',
    what: leaveWhat,
    why: leaveWhy,
    basis:
      'Your employment (GDPR Article 6(1)(b)) and the laws on paid leave and sick pay (Article ' +
      '6(1)(c)). For sick leave, the company’s duties under employment law (Article 9(2)(b), with ' +
      '§ 26(3) of Germany’s Federal Data Protection Act, BDSG).',
    kept:
      'Two years after the end of the calendar year your leave ended in. When an Owner deletes ' +
      'you from the app, or deletes the company, it’s deleted at once.',
  },
};

const en: NoticeText = {
  language: 'en',
  name: 'English',
  title: 'Privacy notice for staff',
  intro: (company) =>
    `${company} uses ERP System for its daily work. This notice tells you what the app keeps ` +
    'about you as one of its staff, why, on what legal basis and for how long, and what you can ' +
    'ask for.',
  controller: {
    title: 'Who is responsible',
    text: (company) =>
      `${company} decides what the app keeps about you, and answers for it: it’s the controller ` +
      'under the GDPR.',
    contact: 'Questions about your data:',
    noContact: 'The company hasn’t named a privacy contact yet. Ask one of its Owners.',
  },
  sections: {
    title: 'What the app keeps about you',
    intro: 'Only what the parts of the app your company uses need. Each part says what it keeps.',
    why: 'Why',
    basis: 'Legal basis',
    kept: 'Kept',
    parts: {
      'identity.account': {
        title: 'Your account',
        what:
          'Your name, your work email address, your role in the company, the language of the ' +
          'emails you get, and your password, stored only as a hash that can’t be turned back ' +
          'into it. If you were invited: the invitation, with your email address, your role and ' +
          'who sent it.',
        why:
          'To give you an account, sign you in, show your name to your colleagues, and send the ' +
          'emails the app needs, such as invitations and password resets.',
        basis:
          'Your employment: the company needs it to organise your work (GDPR Article 6(1)(b)).',
        kept:
          'As long as you belong to the company. When an Owner deletes you from the app, or ' +
          'deletes the company, it’s deleted straight away. A copy stays in the app’s encrypted ' +
          'backups until they’re deleted after 30 days. An invitation is deleted 30 days after ' +
          'it’s used, withdrawn or runs out.',
      },
      'identity.security': {
        title: 'Signing in and security',
        what:
          'Your two-step sign-in key and backup codes, stored encrypted or as hashes. While ' +
          'you’re signed in: when the session started, your IP address and your browser’s ' +
          'description. A security log of events such as sign-ins, refused sign-ins, role ' +
          'changes, exports and deletions, with the time, the IP address and the browser. For ' +
          'Owners, also the countries they’ve signed in from and a random identifier for each ' +
          'browser, to warn them about new ones.',
        why:
          'To keep the company’s data safe: to check that it’s you, sign you out when you’ve ' +
          'been away, and spot and look into misuse. The company’s Owners can read the security ' +
          'log.',
        basis:
          'The company’s duty to keep personal data secure (GDPR Articles 6(1)(c) and 32), and ' +
          'its legitimate interest in spotting misuse (Article 6(1)(f)).',
        kept:
          'Sessions until you sign out, and 12 hours at most. Security log entries 90 days, and ' +
          'nothing can change or delete them before then. Failed sign-ins 24 hours after the ' +
          'last one. An Owner’s countries and browsers 400 days after they were last used.',
      },
      'staff.profile': {
        title: 'Your work details',
        what:
          'Your phone number at work, your position, the day you started, your leave days a year, ' +
          'days added to a leave year or taken off it, such as saved ones, and who your manager ' +
          'is. The company’s Owners, your manager and you can see them, and nobody else. You can ' +
          'change the phone number yourself.',
        why: 'To reach you, organise the work and know how much leave you have.',
        basis:
          'Your employment (GDPR Article 6(1)(b)), and for your leave days the law on paid leave ' +
          '(Article 6(1)(c)).',
        kept:
          'As long as you belong to the company. When an Owner deletes you from the app, or ' +
          'deletes the company, they’re deleted at once.',
      },
      'staff.leave': leave,
      'notifications.bell': {
        title: 'Notifications',
        what:
          'The messages in the bell about things that concern you, such as a colleague joining, ' +
          'with who did it and whether you’ve read them.',
        why: 'To tell you about your work in the app.',
        basis: 'Your employment (GDPR Article 6(1)(b)).',
        kept: '90 days after the last change, and only the newest 500.',
      },
      'customers.notes': {
        title: 'Notes on customers',
        what:
          'The notes you write on the company’s customers, with your name, when you wrote them ' +
          'and when you last changed them. Everyone in the company can read them.',
        why: 'So your colleagues can see who knows more about a customer, and ask you.',
        basis:
          'The company’s legitimate interest in knowing who wrote what about its customers ' +
          '(GDPR Article 6(1)(f)).',
        kept:
          'Until you, an Owner or a Manager deletes the note, or the customer is deleted. If ' +
          'you’re deleted from the app, your name goes and the notes stay.',
      },
      'tasks.work': {
        title: 'Your projects, tasks and comments',
        what:
          'Which projects you’re on, which tasks are yours, by when, and when they were ' +
          'finished, which projects and tasks you created, which tasks you changed last, and ' +
          'what you wrote in comments and when. The company’s Owners and Managers can see all of ' +
          'it. The other people on a project can see that you’re on it, and its tasks and ' +
          'comments with your name. So can whoever has a task you commented on.',
        why:
          'So the work can be shared out, the right people can open each project, and everyone ' +
          'can see what’s left to do and talk about it. The app makes no statistics about people ' +
          'from it.',
        basis: 'The company’s legitimate interest in organising its work (GDPR Article 6(1)(f)).',
        kept:
          'Until someone takes you off the project, gives the task to someone else, or deletes ' +
          'either. A comment goes with its task, or when you, an Owner or a Manager deletes it. ' +
          'If you’re deleted from the app, you’re taken off your projects, and your tasks, your ' +
          'comments and what you created stay without your name.',
      },
      'sales.documents': {
        title: 'Quotes and invoices you worked on',
        what:
          'Which quotes and invoices you created, which you sent, issued or cancelled, and which ' +
          'payments you entered, and when. The company’s Owners and Managers can see it. Neither ' +
          'prints your name.',
        why: 'So colleagues know whom to ask about a quote or an invoice.',
        basis:
          'The company’s legitimate interest in knowing who handled its quotes and invoices ' +
          '(GDPR Article 6(1)(f)).',
        kept:
          'As long as the quote or the invoice. If you’re deleted from the app, your name goes ' +
          'and they stay.',
      },
      'calendar.appointments': {
        title: 'Your appointments',
        what:
          'Which appointments you’re on, with their title, time, place, notes and customer, and ' +
          'which you made or changed last. Everyone in the company can see all of it. The people ' +
          'on an appointment are told when it’s made, moved or deleted, and by whom.',
        why:
          'So everyone knows who is where and when, and nobody is booked twice. The app makes no ' +
          'statistics about people from it.',
        basis: 'The company’s legitimate interest in organising its work (GDPR Article 6(1)(f)).',
        kept:
          'Two years after the appointment ended, unless someone deletes it before. If you’re ' +
          'deleted from the app, you’re taken off your appointments, the ones that were only ' +
          'yours are deleted, and the ones you made for others stay without your name.',
      },
      'finance.expenses': {
        title: 'Your expenses',
        what:
          'The expenses you enter or paid for: the day, the supplier, the amount, what it was ' +
          'for, and the receipt as a photo or PDF. Where a photo was taken is removed from it. ' +
          'Also who approved, rejected or cancelled an expense and why, and when you were paid ' +
          'back. You and the company’s Owners and Managers can see it.',
        why:
          'So the company can check its costs, pay you back what you paid for it, and keep its ' +
          'books.',
        basis:
          'Your employment, for paying you back (GDPR Article 6(1)(b)), and the company’s duty ' +
          'to keep its books and receipts (Article 6(1)(c)).',
        kept:
          'Approved and cancelled expenses to the end of the eighth year after the expense, ' +
          'since the law asks for them. Rejected ones a year after the answer, and one that’s ' +
          'waiting until someone answers it or you delete it. If you’re deleted from the app, ' +
          'the ones that wait or were rejected are deleted, and the others stay without your ' +
          'name. It can still be on a receipt.',
      },
      'company.details': companyDetails,
    },
  },
  processor: {
    title: 'Who runs the app',
    text: (company) =>
      `ERP System runs the app for ${company} and handles the data only on its instructions ` +
      '(GDPR Article 28). Hostinger hosts the app’s server, database and email in a data centre ' +
      'in the EU. Nobody else receives your data, and it stays in the EU.',
    link: 'ERP System’s own privacy notice',
  },
  rights: {
    title: 'Your rights',
    text:
      'You can ask for a copy of the data about you, have it corrected or deleted, limit how ' +
      'it’s used, get it in a file you can take elsewhere, and object to uses that rest on ' +
      'legitimate interest (GDPR Articles 15 to 21).',
    how:
      'Ask the company, at the contact above, or one of its Owners: they can export your data ' +
      'and delete it in the app.',
  },
  complaint: {
    title: 'Complaints',
    text:
      'If you think the company handles your data wrongly, you can complain to the data ' +
      'protection authority:',
    noAuthority:
      'If you think the company handles your data wrongly, you can complain to the data ' +
      'protection authority of the federal state the company is in. This list names each one:',
    list: 'Germany’s data protection authorities',
  },
};

export default en;
