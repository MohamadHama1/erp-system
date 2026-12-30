// Integritetsmeddelandet för personalen på svenska (SPEC-privacy §8.2, T29), för svenska företag.
// Den engelska versionen gäller om de skiljer sig åt.
import type { NoticeText } from './types.ts';

const sv: NoticeText = {
  language: 'sv',
  name: 'Svenska',
  title: 'Integritets\u00admeddelande för personalen',
  intro: (company) =>
    `${company} använder ERP System i sitt dagliga arbete. Här står vad appen sparar om dig som ` +
    'arbetar där, varför, med vilken rättslig grund och hur länge, och vad du kan begära.',
  controller: {
    title: 'Vem som ansvarar',
    text: (company) =>
      `${company} bestämmer vad appen sparar om dig och ansvarar för det: företaget är ` +
      'personuppgiftsansvarigt enligt GDPR.',
    contact: 'Frågor om dina uppgifter:',
    noContact:
      'Företaget har inte angett någon kontakt för personuppgifter än. Fråga någon av dess ägare.',
  },
  sections: {
    title: 'Vad appen sparar om dig',
    intro:
      'Bara det som de delar av appen som ditt företag använder behöver. Varje del säger vad den ' +
      'sparar.',
    why: 'Varför',
    basis: 'Rättslig grund',
    kept: 'Sparas',
    parts: {
      'identity.account': {
        title: 'Ditt konto',
        what:
          'Ditt namn, din e-postadress i jobbet, din roll i företaget, språket i e-postmeddelandena ' +
          'du får och ditt lösenord, sparat bara som en hash som inte går att räkna tillbaka. Om ' +
          'du blev inbjuden: inbjudan, med din e-postadress, din roll och vem som skickade den.',
        why:
          'För att ge dig ett konto, logga in dig, visa ditt namn för dina kollegor och skicka de ' +
          'e-postmeddelanden som appen behöver, som inbjudningar och nya lösenord.',
        basis:
          'Din anställning: företaget behöver uppgifterna för att organisera ditt arbete (GDPR ' +
          'artikel 6.1 b).',
        kept:
          'Så länge du hör till företaget. När en ägare raderar dig ur appen, eller raderar ' +
          'företaget, raderas det direkt. En kopia finns kvar i appens krypterade ' +
          'säkerhetskopior tills de raderas efter 30 dagar. En inbjudan raderas 30 dagar efter ' +
          'att den har använts, dragits tillbaka eller gått ut.',
      },
      'identity.security': {
        title: 'Inloggning och säkerhet',
        what:
          'Nyckeln och reservkoderna för inloggning i två steg, sparade krypterade eller som ' +
          'hashar. Medan du är inloggad: när sessionen började, din IP-adress och din ' +
          'webbläsares beskrivning. En säkerhetslogg över händelser som inloggningar, nekade ' +
          'inloggningar, ändrade roller, exporter och raderingar, med tid, IP-adress och ' +
          'webbläsare. För ägare dessutom länderna de har loggat in från och en slumpmässig ' +
          'identifierare för varje webbläsare, för att varna dem om nya.',
        why:
          'För att skydda företagets uppgifter: kontrollera att det är du, logga ut dig när du ' +
          'har varit borta och upptäcka och utreda missbruk. Företagets ägare kan läsa ' +
          'säkerhetsloggen.',
        basis:
          'Företagets skyldighet att skydda personuppgifter (GDPR artikel 6.1 c och artikel 32) ' +
          'och dess berättigade intresse av att upptäcka missbruk (artikel 6.1 f).',
        kept:
          'Sessioner tills du loggar ut, och högst 12 timmar. Händelser i säkerhetsloggen 90 ' +
          'dagar, och inget kan ändra eller radera dem innan dess. Misslyckade inloggningar 24 ' +
          'timmar efter den senaste. En ägares länder och webbläsare 400 dagar efter att de ' +
          'senast användes.',
      },
      'staff.profile': {
        title: 'Dina anställningsuppgifter',
        what:
          'Ditt telefonnummer i jobbet, din befattning, dagen du började, dina semesterdagar per ' +
          'år, dagar som lagts till eller dragits av för ett semesterår, till exempel sparade ' +
          'dagar, och vem som är din chef. Företagets ägare, din chef och du kan se dem, och ' +
          'ingen annan. Telefonnumret kan du ändra själv.',
        why: 'För att nå dig, organisera arbetet och veta hur mycket semester du har.',
        basis:
          'Din anställning (GDPR artikel 6.1 b), och för semesterdagarna lagen om betald semester ' +
          '(artikel 6.1 c).',
        kept:
          'Så länge du hör till företaget. När en ägare raderar dig ur appen, eller raderar ' +
          'företaget, raderas de direkt.',
      },
      'staff.leave': {
        title: 'Din ledighet',
        what:
          'Ledigheten du ansöker om och sjukfrånvaron du anmäler: typ, dagar, din kommentar, om ' +
          'den har godkänts, anteckningen om den fick avslag och vem som ändrade den senast. Att ' +
          'du är sjukskriven är en uppgift om hälsa. Appen frågar aldrig vad du har för sjukdom, ' +
          'och du behöver inte berätta det. Du, din chef och företagets ägare kan se din ' +
          'ledighet. Dina kollegor ser i kalendern att du är frånvarande de dagar du har godkänd ' +
          'ledighet, från och med den aktuella veckan, och aldrig varför. Typen, din kommentar ' +
          'och anteckningen lagras krypterade.',
        why:
          'För att besluta om din ledighet, planera arbetet och ge dig den ledighet och den ' +
          'sjuklön du har rätt till enligt lag.',
        basis:
          'Din anställning (GDPR artikel 6.1 b) samt semesterlagen och sjuklönelagen (artikel ' +
          '6.1 c). För sjukfrånvaro: företagets skyldigheter inom arbetsrätten (artikel 9.2 b ' +
          'och 3 kap. 2 § dataskyddslagen, 2018:218).',
        kept:
          'Två år efter slutet av det semesterår då ledigheten tog slut. Semesteråret går från 1 ' +
          'april till 31 mars. När en ägare raderar dig ur appen, eller raderar företaget, ' +
          'raderas den direkt.',
      },
      'notifications.bell': {
        title: 'Aviseringar',
        what:
          'Meddelandena i klockan om sådant som rör dig, till exempel att en kollega har gått ' +
          'med, med vem som gjorde det och om du har läst dem.',
        why: 'För att berätta om ditt arbete i appen.',
        basis: 'Din anställning (GDPR artikel 6.1 b).',
        kept: '90 dagar efter den senaste ändringen, och bara de 500 senaste.',
      },
      'customers.notes': {
        title: 'Anteckningar om kunder',
        what:
          'Anteckningarna du skriver om företagets kunder, med ditt namn, när du skrev dem och ' +
          'när du senast ändrade dem. Alla i företaget kan läsa dem.',
        why: 'För att dina kollegor ska se vem som vet mer om en kund och kunna fråga dig.',
        basis:
          'Företagets berättigade intresse av att veta vem som har skrivit vad om kunderna ' +
          '(GDPR artikel 6.1 f).',
        kept:
          'Tills du, en ägare eller en chef raderar anteckningen, eller kunden raderas. Om du ' +
          'raderas ur appen försvinner ditt namn, men anteckningarna finns kvar.',
      },
      'tasks.work': {
        title: 'Dina projekt, uppgifter och kommentarer',
        what:
          'Vilka projekt du är med i, vilka uppgifter som är dina, till när och när de blev ' +
          'klara, vilka projekt och uppgifter du har skapat, vilka uppgifter du senast har ' +
          'ändrat, och vad du har skrivit i kommentarer och när. Företagets ägare och chefer kan ' +
          'se allt det. De andra i ett projekt kan se att du är med i det, och projektets ' +
          'uppgifter och kommentarer med ditt namn. Det kan också den som har en uppgift som du ' +
          'har kommenterat.',
        why:
          'För att kunna fördela arbetet, låta rätt personer öppna varje projekt och låta alla se ' +
          'vad som är kvar att göra och prata om det. Appen gör ingen statistik om personer av ' +
          'det.',
        basis: 'Företagets berättigade intresse av att organisera arbetet (GDPR artikel 6.1 f).',
        kept:
          'Tills någon tar bort dig från projektet, ger uppgiften till någon annan eller raderar ' +
          'något av dem. En kommentar försvinner med sin uppgift, eller när du, en ägare eller en ' +
          'chef raderar den. Om du raderas ur appen tas du bort från dina projekt, och dina ' +
          'uppgifter, dina kommentarer och det du har skapat finns kvar utan ditt namn.',
      },
      'sales.documents': {
        title: 'Offerter och fakturor du har arbetat med',
        what:
          'Vilka offerter och fakturor du har skapat, vilka du har skickat, utfärdat eller ' +
          'krediterat, vilka betalningar du har registrerat, och när. Företagets ägare och chefer ' +
          'kan se det. Ditt namn trycks inte på någon av dem.',
        why: 'För att kollegor ska veta vem de kan fråga om en offert eller en faktura.',
        basis:
          'Företagets berättigade intresse av att veta vem som har hanterat dess offerter och ' +
          'fakturor (GDPR artikel 6.1 f).',
        kept:
          'Lika länge som offerten eller fakturan. Om du raderas ur appen försvinner ditt namn, ' +
          'men de finns kvar.',
      },
      'calendar.appointments': {
        title: 'Dina bokningar',
        what:
          'Vilka bokningar du är med på, med titel, tid, plats, anteckningar och kund, och vilka ' +
          'du har skapat eller senast ändrat. Alla på företaget kan se allt det. De som är med på ' +
          'en bokning får veta när den skapas, flyttas eller raderas, och av vem.',
        why:
          'För att alla ska veta vem som är var och när, och för att ingen ska bli dubbelbokad. ' +
          'Appen gör ingen statistik om personer av det.',
        basis: 'Företagets berättigade intresse av att organisera arbetet (GDPR artikel 6.1 f).',
        kept:
          'Två år efter att bokningen tog slut, om ingen raderar den tidigare. Om du raderas ur ' +
          'appen tas du bort från dina bokningar, de som bara var dina raderas, och de du har ' +
          'skapat åt andra finns kvar utan ditt namn.',
      },
      'finance.expenses': {
        title: 'Dina utgifter',
        what:
          'Utgifterna som du anger eller har betalat: dagen, leverantören, beloppet, vad det ' +
          'gällde, och kvittot som bild eller PDF. Var en bild togs tas bort ur den. Också vem ' +
          'som godkände, avslog eller makulerade en utgift och varför, och när du fick pengarna ' +
          'tillbaka. Du och företagets ägare och chefer kan se det.',
        why:
          'För att företaget ska kunna kontrollera sina kostnader, betala tillbaka det du har ' +
          'lagt ut och sköta sin bokföring.',
        basis:
          'Din anställning, för att betala tillbaka dig (GDPR artikel 6.1 b), och företagets ' +
          'skyldighet att spara bokföring och kvitton (artikel 6.1 c).',
        kept:
          'Godkända och makulerade utgifter till slutet av det åttonde året efter utgiften, ' +
          'eftersom lagen kräver det. Avslagna i ett år efter svaret, och en som väntar tills ' +
          'någon svarar eller du raderar den. Om du raderas ur appen raderas de som väntar eller ' +
          'har avslagits, och de andra finns kvar utan ditt namn. Det kan fortfarande stå på ett ' +
          'kvitto.',
      },
      'company.details': {
        title: 'Företagsuppgifterna',
        what:
          'Om företaget anger dig som kontakt för personuppgifter i sina företagsuppgifter: din ' +
          'e-postadress.',
        why: 'Kontakten är hur personal och kunder når företaget om sina personuppgifter.',
        basis:
          'Företagets berättigade intresse av att gå att nå om personuppgifter (GDPR artikel ' +
          '6.1 f).',
        kept: 'Så länge företaget anger dig där.',
      },
    },
  },
  processor: {
    title: 'Vem som driver appen',
    text: (company) =>
      `ERP System driver appen åt ${company} och behandlar uppgifterna bara enligt företagets ` +
      'instruktioner (GDPR artikel 28). Hostinger står för appens server, databas och e-post i ' +
      'ett datacenter i EU. Ingen annan får dina uppgifter, och de stannar i EU.',
    link: 'ERP Systems egen integritetspolicy',
  },
  rights: {
    title: 'Dina rättigheter',
    text:
      'Du kan begära en kopia av uppgifterna om dig, få dem rättade eller raderade, begränsa hur ' +
      'de används, få dem i en fil som du kan ta med dig och invända mot användning som bygger ' +
      'på berättigat intresse (GDPR artiklarna 15–21).',
    how:
      'Fråga företaget, via kontakten ovan, eller någon av dess ägare: de kan exportera och ' +
      'radera dina uppgifter i appen.',
  },
  complaint: {
    title: 'Klagomål',
    text:
      'Om du tycker att företaget hanterar dina uppgifter fel kan du klaga hos ' +
      'tillsynsmyndigheten:',
    noAuthority:
      'Om du tycker att företaget hanterar dina uppgifter fel kan du klaga hos ' +
      'tillsynsmyndigheten i det förbundsland där företaget finns. Den här listan tar upp alla:',
    list: 'Tysklands dataskyddsmyndigheter',
  },
};

export default sv;
