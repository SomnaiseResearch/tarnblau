import type { LetterContext, LetterLanguage } from './types.ts';

/**
 * GDPR request letters. Each language follows the official terminology of the regulation in that language
 * (DSGVO, RGPD, AVG, RODO). Placeholders: {name}, {broker}, {ref}, {date}, {identifiers}, {agent}.
 * Texts avoid gendered pronouns for the data subject so that no gender has to be stored.
 */
export interface GdprTexts {
  labels: Record<string, string>;
  request: { subject: string; body: string };
  followup: { subject: string; body: string };
  identity: { subject: string; body: string };
  signature: string;
  dateLocale: string;
}

export const gdprTexts: Record<LetterLanguage, GdprTexts> = {
  en: {
    dateLocale: 'en-GB',
    labels: {
      name: 'Name',
      email: 'E-mail',
      workEmail: 'Work e-mail',
      phone: 'Phone',
      address: 'Postal address',
      birthDate: 'Date of birth',
      profileUrl: 'Listing',
      advertisingId: 'Advertising ID',
    },
    request: {
      subject: 'Erasure request under Article 17 GDPR · {ref}',
      body: `Dear {broker} privacy team,

We are writing on behalf of {name}, who has authorised us to exercise their data protection rights. The signed authorisation is attached to this e-mail.

On behalf of {name} we request that you:

1. erase all personal data you hold about them without undue delay (Article 17 GDPR);
2. stop using their personal data for direct marketing, including profiling. Please treat this as an objection under Article 21(2) and (3) GDPR and keep only what you need to honour it;
3. inform every recipient to whom you have disclosed their personal data of the erasure, and tell us who these recipients are (Article 19 GDPR);
4. confirm to us in writing once you have done so.

To help you find their records, these are the details we can share:

{identifiers}

Please use these details only to handle this request. Under Article 12(3) GDPR you must respond within one month of receiving it.

Please reply to this e-mail and keep the reference {ref} in the subject line. Replies reach us directly.`,
    },
    followup: {
      subject: 'Reminder: erasure request of {date} · {ref}',
      body: `Dear {broker} privacy team,

On {date} we sent you a request on behalf of {name} to erase their personal data and to stop using it for direct marketing (Articles 17 and 21 GDPR). The signed authorisation is attached again.

The one-month deadline of Article 12(3) GDPR has passed and we have not received a final answer. Please complete the request and confirm it to us within 14 days.

If we do not hear from you, {name} may lodge a complaint with the competent supervisory authority (Article 77 GDPR).

Please keep the reference {ref} in your reply.`,
    },
    identity: {
      subject: 'Re: Erasure request · {ref}',
      body: `Dear {broker} privacy team,

Thank you for your reply to our request on behalf of {name}.

The attached authorisation, signed by {name}, shows that we act on their behalf. The details in our request are enough to find their records. Under Article 12(6) GDPR you may ask for additional information only if you have reasonable doubts about the identity of the person concerned, and any such check must respect the principle of data minimisation (Article 5(1)(c) GDPR). A copy of an identity document is not needed to erase data that you can already match to these details.

Please go ahead with the erasure. If you still have a specific and reasonable doubt, please explain it so that we can address it.

Please keep the reference {ref} in your reply.`,
    },
    signature: `Kind regards

{agent}
on behalf of {name}`,
  },
  de: {
    dateLocale: 'de-DE',
    labels: {
      name: 'Name',
      email: 'E-Mail',
      workEmail: 'Geschäftliche E-Mail',
      phone: 'Telefon',
      address: 'Anschrift',
      birthDate: 'Geburtsdatum',
      profileUrl: 'Eintrag',
      advertisingId: 'Werbe-ID',
    },
    request: {
      subject: 'Antrag auf Löschung nach Art. 17 DSGVO · {ref}',
      body: `Sehr geehrte Damen und Herren,

wir schreiben Ihnen im Auftrag von {name}. {name} hat uns bevollmächtigt, die Datenschutzrechte gegenüber Ihrem Unternehmen wahrzunehmen. Die unterschriebene Vollmacht finden Sie im Anhang.

Im Namen von {name} fordern wir Sie auf,

1. alle personenbezogenen Daten zu {name} unverzüglich zu löschen (Art. 17 DSGVO),
2. die Verarbeitung dieser Daten für Zwecke der Direktwerbung einschließlich Profiling einzustellen. Bitte behandeln Sie dieses Schreiben als Widerspruch nach Art. 21 Abs. 2 und 3 DSGVO und speichern Sie nur, was zur Beachtung des Widerspruchs erforderlich ist,
3. alle Empfänger, denen Sie die Daten offengelegt haben, über die Löschung zu unterrichten und uns diese Empfänger zu nennen (Art. 19 DSGVO),
4. uns die Erledigung schriftlich zu bestätigen.

Damit Sie die Daten zuordnen können, teilen wir Ihnen folgende Angaben mit:

{identifiers}

Bitte verwenden Sie diese Angaben ausschließlich zur Bearbeitung dieses Antrags. Nach Art. 12 Abs. 3 DSGVO haben Sie innerhalb eines Monats nach Eingang zu antworten.

Bitte antworten Sie auf diese E-Mail und behalten Sie die Referenz {ref} im Betreff bei. Antworten erreichen uns direkt.`,
    },
    followup: {
      subject: 'Erinnerung: Löschantrag vom {date} · {ref}',
      body: `Sehr geehrte Damen und Herren,

am {date} haben wir Sie im Auftrag von {name} aufgefordert, die personenbezogenen Daten zu löschen und nicht mehr für Direktwerbung zu verwenden (Art. 17 und 21 DSGVO). Die unterschriebene Vollmacht liegt erneut bei.

Die Monatsfrist nach Art. 12 Abs. 3 DSGVO ist abgelaufen, ohne dass uns eine abschließende Antwort vorliegt. Bitte erledigen Sie den Antrag und bestätigen Sie uns dies innerhalb von 14 Tagen.

Andernfalls kann sich {name} bei der zuständigen Aufsichtsbehörde beschweren (Art. 77 DSGVO).

Bitte behalten Sie die Referenz {ref} in Ihrer Antwort bei.`,
    },
    identity: {
      subject: 'AW: Löschantrag · {ref}',
      body: `Sehr geehrte Damen und Herren,

vielen Dank für Ihre Antwort auf unseren Antrag im Auftrag von {name}.

Die beigefügte, von {name} unterschriebene Vollmacht belegt, dass wir im Auftrag von {name} handeln. Die Angaben in unserem Antrag genügen, um die Daten zuzuordnen. Nach Art. 12 Abs. 6 DSGVO dürfen Sie zusätzliche Informationen nur bei begründeten Zweifeln an der Identität der betroffenen Person verlangen, und jede solche Prüfung muss den Grundsatz der Datenminimierung beachten (Art. 5 Abs. 1 Buchst. c DSGVO). Eine Ausweiskopie ist nicht erforderlich, um Daten zu löschen, die Sie diesen Angaben bereits zuordnen können.

Bitte führen Sie die Löschung durch. Sollten Sie dennoch einen konkreten und begründeten Zweifel haben, teilen Sie uns diesen bitte mit, damit wir ihn ausräumen können.

Bitte behalten Sie die Referenz {ref} in Ihrer Antwort bei.`,
    },
    signature: `Mit freundlichen Grüßen

{agent}
im Auftrag von {name}`,
  },
  fr: {
    dateLocale: 'fr-FR',
    labels: {
      name: 'Nom',
      email: 'Adresse e-mail',
      workEmail: 'Adresse e-mail professionnelle',
      phone: 'Téléphone',
      address: 'Adresse postale',
      birthDate: 'Date de naissance',
      profileUrl: 'Fiche',
      advertisingId: 'Identifiant publicitaire',
    },
    request: {
      subject: "Demande d'effacement au titre de l'article 17 du RGPD · {ref}",
      body: `Madame, Monsieur,

Nous vous écrivons au nom de {name}, qui nous a mandatés pour exercer ses droits en matière de protection des données. Le mandat signé est joint à ce courriel.

Au nom de {name}, nous vous demandons :

1. d'effacer dans les meilleurs délais toutes les données personnelles que vous détenez à son sujet (article 17 du RGPD) ;
2. de cesser de traiter ses données à des fins de prospection, y compris le profilage. Veuillez considérer la présente comme une opposition au titre de l'article 21, paragraphes 2 et 3, du RGPD et ne conserver que les informations nécessaires au respect de cette opposition ;
3. d'informer de l'effacement chaque destinataire auquel vous avez communiqué ces données et de nous indiquer qui sont ces destinataires (article 19 du RGPD) ;
4. de nous confirmer par écrit l'exécution de cette demande.

Pour vous permettre de retrouver ses données, voici les informations que nous pouvons vous communiquer :

{identifiers}

Ces informations ne doivent servir qu'au traitement de la présente demande. Conformément à l'article 12, paragraphe 3, du RGPD, vous disposez d'un mois à compter de sa réception pour y répondre.

Merci de répondre à ce courriel en conservant la référence {ref} dans l'objet. Les réponses nous parviennent directement.`,
    },
    followup: {
      subject: "Relance : demande d'effacement du {date} · {ref}",
      body: `Madame, Monsieur,

Le {date}, nous vous avons demandé, au nom de {name}, d'effacer ses données personnelles et de cesser de les utiliser à des fins de prospection (articles 17 et 21 du RGPD). Le mandat signé est de nouveau joint.

Le délai d'un mois prévu à l'article 12, paragraphe 3, du RGPD est écoulé et nous n'avons pas reçu de réponse définitive. Merci de traiter la demande et de nous le confirmer sous 14 jours.

À défaut, {name} pourra introduire une réclamation auprès de l'autorité de contrôle compétente (article 77 du RGPD).

Merci de conserver la référence {ref} dans votre réponse.`,
    },
    identity: {
      subject: "RE : Demande d'effacement · {ref}",
      body: `Madame, Monsieur,

Nous vous remercions de votre réponse à notre demande présentée au nom de {name}.

Le mandat joint, signé par {name}, atteste que nous agissons en son nom. Les informations figurant dans notre demande suffisent à retrouver ses données. Selon l'article 12, paragraphe 6, du RGPD, vous ne pouvez demander des informations supplémentaires qu'en cas de doutes raisonnables quant à l'identité de la personne concernée, et toute vérification doit respecter le principe de minimisation des données (article 5, paragraphe 1, point c, du RGPD). Une copie de pièce d'identité n'est pas nécessaire pour effacer des données que vous pouvez déjà rattacher à ces informations.

Nous vous prions donc de procéder à l'effacement. Si vous avez néanmoins un doute précis et raisonnable, merci de nous l'exposer afin que nous puissions y répondre.

Merci de conserver la référence {ref} dans votre réponse.`,
    },
    signature: `Veuillez agréer, Madame, Monsieur, nos salutations distinguées.

{agent}
au nom de {name}`,
  },
  es: {
    dateLocale: 'es-ES',
    labels: {
      name: 'Nombre',
      email: 'Correo electrónico',
      workEmail: 'Correo electrónico profesional',
      phone: 'Teléfono',
      address: 'Dirección postal',
      birthDate: 'Fecha de nacimiento',
      profileUrl: 'Ficha',
      advertisingId: 'Identificador publicitario',
    },
    request: {
      subject: 'Solicitud de supresión conforme al artículo 17 del RGPD · {ref}',
      body: `Estimados señores:

Nos dirigimos a ustedes en nombre de {name}, que nos ha autorizado a ejercer sus derechos en materia de protección de datos. Adjuntamos la autorización firmada.

En nombre de {name}, les solicitamos que:

1. supriman sin dilación indebida todos los datos personales que conserven sobre esta persona (artículo 17 del RGPD);
2. dejen de tratar sus datos con fines de mercadotecnia directa, incluida la elaboración de perfiles. Consideren esta comunicación como una oposición conforme al artículo 21, apartados 2 y 3, del RGPD y conserven únicamente lo necesario para respetarla;
3. comuniquen la supresión a cada destinatario al que hayan comunicado los datos y nos indiquen quiénes son esos destinatarios (artículo 19 del RGPD);
4. nos confirmen por escrito que han atendido esta solicitud.

Para que puedan localizar sus datos, les facilitamos la siguiente información:

{identifiers}

Utilicen estos datos únicamente para tramitar esta solicitud. Conforme al artículo 12, apartado 3, del RGPD, deben responder en el plazo de un mes a partir de su recepción.

Respondan a este correo manteniendo la referencia {ref} en el asunto. Las respuestas nos llegan directamente.`,
    },
    followup: {
      subject: 'Recordatorio: solicitud de supresión del {date} · {ref}',
      body: `Estimados señores:

El {date} les solicitamos, en nombre de {name}, que suprimieran sus datos personales y dejaran de utilizarlos con fines de mercadotecnia directa (artículos 17 y 21 del RGPD). Adjuntamos de nuevo la autorización firmada.

El plazo de un mes del artículo 12, apartado 3, del RGPD ha vencido sin que hayamos recibido una respuesta definitiva. Les rogamos que atiendan la solicitud y nos lo confirmen en un plazo de 14 días.

En caso contrario, {name} podrá presentar una reclamación ante la autoridad de control competente (artículo 77 del RGPD).

Mantengan la referencia {ref} en su respuesta.`,
    },
    identity: {
      subject: 'RE: Solicitud de supresión · {ref}',
      body: `Estimados señores:

Les agradecemos su respuesta a nuestra solicitud en nombre de {name}.

La autorización adjunta, firmada por {name}, acredita que actuamos en su nombre. Los datos facilitados en nuestra solicitud bastan para localizar sus registros. Según el artículo 12, apartado 6, del RGPD, solo pueden solicitar información adicional cuando tengan dudas razonables sobre la identidad de la persona interesada, y cualquier comprobación debe respetar el principio de minimización de datos (artículo 5, apartado 1, letra c, del RGPD). No es necesaria una copia de un documento de identidad para suprimir datos que ya pueden vincular a esta información.

Les rogamos que procedan a la supresión. Si aun así tienen una duda concreta y razonable, indíquennosla para que podamos resolverla.

Mantengan la referencia {ref} en su respuesta.`,
    },
    signature: `Atentamente,

{agent}
en nombre de {name}`,
  },
  it: {
    dateLocale: 'it-IT',
    labels: {
      name: 'Nome',
      email: 'E-mail',
      workEmail: 'E-mail di lavoro',
      phone: 'Telefono',
      address: 'Indirizzo postale',
      birthDate: 'Data di nascita',
      profileUrl: 'Scheda',
      advertisingId: 'ID pubblicitario',
    },
    request: {
      subject: "Richiesta di cancellazione ai sensi dell'articolo 17 del GDPR · {ref}",
      body: `Gentili Signore e Signori,

vi scriviamo per conto di {name}, che ci ha autorizzati a esercitare i propri diritti in materia di protezione dei dati. In allegato trovate la delega firmata.

Per conto di {name} vi chiediamo di:

1. cancellare senza ingiustificato ritardo tutti i dati personali che riguardano {name} (articolo 17 del GDPR);
2. cessare il trattamento dei suoi dati per finalità di marketing diretto, compresa la profilazione. Vi preghiamo di considerare la presente come opposizione ai sensi dell'articolo 21, paragrafi 2 e 3, del GDPR e di conservare soltanto quanto necessario per rispettarla;
3. comunicare la cancellazione a ciascun destinatario cui avete comunicato i dati e indicarci tali destinatari (articolo 19 del GDPR);
4. confermarci per iscritto di aver dato seguito alla richiesta.

Per consentirvi di individuare i dati, vi comunichiamo le seguenti informazioni:

{identifiers}

Utilizzate queste informazioni esclusivamente per gestire la presente richiesta. Ai sensi dell'articolo 12, paragrafo 3, del GDPR, siete tenuti a rispondere entro un mese dal ricevimento.

Vi preghiamo di rispondere a questa e-mail mantenendo il riferimento {ref} nell'oggetto. Le risposte ci arrivano direttamente.`,
    },
    followup: {
      subject: 'Sollecito: richiesta di cancellazione del {date} · {ref}',
      body: `Gentili Signore e Signori,

il {date} vi abbiamo chiesto, per conto di {name}, di cancellare i dati personali che riguardano {name} e di non utilizzarli più per finalità di marketing diretto (articoli 17 e 21 del GDPR). Alleghiamo nuovamente la delega firmata.

Il termine di un mese previsto dall'articolo 12, paragrafo 3, del GDPR è scaduto senza che abbiamo ricevuto una risposta definitiva. Vi preghiamo di dare seguito alla richiesta e di confermarcelo entro 14 giorni.

In caso contrario, {name} potrà proporre reclamo all'autorità di controllo competente (articolo 77 del GDPR).

Vi preghiamo di mantenere il riferimento {ref} nella risposta.`,
    },
    identity: {
      subject: 'R: Richiesta di cancellazione · {ref}',
      body: `Gentili Signore e Signori,

vi ringraziamo per la risposta alla nostra richiesta per conto di {name}.

La delega allegata, firmata da {name}, dimostra che agiamo per suo conto. Le informazioni contenute nella richiesta sono sufficienti per individuare i dati. Ai sensi dell'articolo 12, paragrafo 6, del GDPR potete richiedere informazioni aggiuntive solo in presenza di ragionevoli dubbi circa l'identità dell'interessato, e ogni verifica deve rispettare il principio di minimizzazione dei dati (articolo 5, paragrafo 1, lettera c, del GDPR). Una copia di un documento d'identità non è necessaria per cancellare dati che potete già ricondurre a queste informazioni.

Vi preghiamo pertanto di procedere alla cancellazione. Se aveste comunque un dubbio concreto e ragionevole, vi preghiamo di indicarcelo affinché possiamo chiarirlo.

Vi preghiamo di mantenere il riferimento {ref} nella risposta.`,
    },
    signature: `Cordiali saluti,

{agent}
per conto di {name}`,
  },
  nl: {
    dateLocale: 'nl-NL',
    labels: {
      name: 'Naam',
      email: 'E-mailadres',
      workEmail: 'Zakelijk e-mailadres',
      phone: 'Telefoon',
      address: 'Postadres',
      birthDate: 'Geboortedatum',
      profileUrl: 'Vermelding',
      advertisingId: 'Advertentie-ID',
    },
    request: {
      subject: 'Verzoek om wissing op grond van artikel 17 AVG · {ref}',
      body: `Geachte heer, mevrouw,

Wij schrijven u namens {name}, die ons heeft gemachtigd de rechten op grond van de AVG uit te oefenen. De ondertekende machtiging is bijgevoegd.

Namens {name} verzoeken wij u:

1. alle persoonsgegevens over {name} zonder onredelijke vertraging te wissen (artikel 17 AVG);
2. de verwerking van deze gegevens voor direct marketing, met inbegrip van profilering, te staken. Beschouw dit als bezwaar op grond van artikel 21, leden 2 en 3, AVG en bewaar alleen wat nodig is om dit bezwaar te respecteren;
3. elke ontvanger aan wie u de gegevens hebt verstrekt van de wissing op de hoogte te stellen en ons te laten weten wie deze ontvangers zijn (artikel 19 AVG);
4. ons schriftelijk te bevestigen dat u aan dit verzoek hebt voldaan.

Om de gegevens te kunnen terugvinden, delen wij de volgende informatie:

{identifiers}

Gebruik deze gegevens uitsluitend voor de behandeling van dit verzoek. Op grond van artikel 12, lid 3, AVG moet u binnen een maand na ontvangst reageren.

Wilt u op deze e-mail antwoorden en de referentie {ref} in de onderwerpregel laten staan? Antwoorden komen rechtstreeks bij ons aan.`,
    },
    followup: {
      subject: 'Herinnering: verzoek om wissing van {date} · {ref}',
      body: `Geachte heer, mevrouw,

Op {date} hebben wij u namens {name} verzocht de persoonsgegevens te wissen en niet langer voor direct marketing te gebruiken (artikelen 17 en 21 AVG). De ondertekende machtiging is opnieuw bijgevoegd.

De termijn van een maand uit artikel 12, lid 3, AVG is verstreken zonder dat wij een definitief antwoord hebben ontvangen. Wij verzoeken u het verzoek af te handelen en dit binnen 14 dagen aan ons te bevestigen.

Anders kan {name} een klacht indienen bij de bevoegde toezichthoudende autoriteit (artikel 77 AVG).

Wilt u de referentie {ref} in uw antwoord laten staan?`,
    },
    identity: {
      subject: 'Re: Verzoek om wissing · {ref}',
      body: `Geachte heer, mevrouw,

Hartelijk dank voor uw reactie op ons verzoek namens {name}.

De bijgevoegde, door {name} ondertekende machtiging toont aan dat wij namens deze persoon optreden. De gegevens in ons verzoek zijn voldoende om de persoonsgegevens terug te vinden. Op grond van artikel 12, lid 6, AVG mag u alleen aanvullende informatie vragen als u redelijke twijfel hebt over de identiteit van de betrokkene, en elke controle moet het beginsel van minimale gegevensverwerking respecteren (artikel 5, lid 1, onder c, AVG). Een kopie van een identiteitsbewijs is niet nodig om gegevens te wissen die u al aan deze informatie kunt koppelen.

Wij verzoeken u daarom de wissing uit te voeren. Hebt u toch een concrete en redelijke twijfel, laat ons die dan weten zodat wij die kunnen wegnemen.

Wilt u de referentie {ref} in uw antwoord laten staan?`,
    },
    signature: `Met vriendelijke groet,

{agent}
namens {name}`,
  },
  pl: {
    dateLocale: 'pl-PL',
    labels: {
      name: 'Imię i nazwisko',
      email: 'Adres e-mail',
      workEmail: 'Służbowy adres e-mail',
      phone: 'Telefon',
      address: 'Adres pocztowy',
      birthDate: 'Data urodzenia',
      profileUrl: 'Wpis',
      advertisingId: 'Identyfikator reklamowy',
    },
    request: {
      subject: 'Żądanie usunięcia danych na podstawie art. 17 RODO · {ref}',
      body: `Szanowni Państwo,

działamy w imieniu następującej osoby: {name}, na podstawie udzielonego nam upoważnienia do wykonywania praw wynikających z RODO. Podpisane upoważnienie załączamy do tej wiadomości.

W imieniu tej osoby wnosimy o:

1. niezwłoczne usunięcie wszystkich danych osobowych tej osoby (art. 17 RODO);
2. zaprzestanie przetwarzania jej danych na potrzeby marketingu bezpośredniego, w tym profilowania. Prosimy traktować niniejsze pismo jako sprzeciw na podstawie art. 21 ust. 2 i 3 RODO i przechowywać wyłącznie informacje niezbędne do jego uwzględnienia;
3. poinformowanie o usunięciu każdego odbiorcy, któremu ujawniono dane, oraz wskazanie nam tych odbiorców (art. 19 RODO);
4. pisemne potwierdzenie wykonania żądania.

Aby umożliwić Państwu odnalezienie danych, przekazujemy następujące informacje:

{identifiers}

Prosimy wykorzystać te informacje wyłącznie do rozpatrzenia niniejszego żądania. Zgodnie z art. 12 ust. 3 RODO odpowiedź powinna nastąpić w terminie miesiąca od otrzymania żądania.

Prosimy o odpowiedź na tę wiadomość z zachowaniem numeru referencyjnego {ref} w temacie. Odpowiedzi trafiają bezpośrednio do nas.`,
    },
    followup: {
      subject: 'Przypomnienie: żądanie usunięcia danych z dnia {date} · {ref}',
      body: `Szanowni Państwo,

w dniu {date} zwróciliśmy się do Państwa w imieniu następującej osoby: {name}, o usunięcie jej danych osobowych i zaprzestanie ich wykorzystywania na potrzeby marketingu bezpośredniego (art. 17 i 21 RODO). Ponownie załączamy podpisane upoważnienie.

Termin miesiąca określony w art. 12 ust. 3 RODO upłynął, a nie otrzymaliśmy ostatecznej odpowiedzi. Prosimy o wykonanie żądania i potwierdzenie tego w ciągu 14 dni.

W przeciwnym razie osoba ta może wnieść skargę do właściwego organu nadzorczego (art. 77 RODO).

Prosimy o zachowanie numeru referencyjnego {ref} w odpowiedzi.`,
    },
    identity: {
      subject: 'Odp.: Żądanie usunięcia danych · {ref}',
      body: `Szanowni Państwo,

dziękujemy za odpowiedź na nasze żądanie złożone w imieniu następującej osoby: {name}.

Załączone upoważnienie, podpisane przez tę osobę, potwierdza, że działamy w jej imieniu. Informacje zawarte w żądaniu wystarczają do odnalezienia danych. Zgodnie z art. 12 ust. 6 RODO mogą Państwo zażądać dodatkowych informacji wyłącznie w przypadku uzasadnionych wątpliwości co do tożsamości osoby, której dane dotyczą, a każda weryfikacja musi uwzględniać zasadę minimalizacji danych (art. 5 ust. 1 lit. c RODO). Kopia dokumentu tożsamości nie jest potrzebna do usunięcia danych, które mogą Państwo już powiązać z tymi informacjami.

Prosimy zatem o usunięcie danych. Jeśli mimo to mają Państwo konkretne i uzasadnione wątpliwości, prosimy o ich wskazanie, abyśmy mogli je wyjaśnić.

Prosimy o zachowanie numeru referencyjnego {ref} w odpowiedzi.`,
    },
    signature: `Z poważaniem

{agent}
w imieniu: {name}`,
  },
};

export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

export function formatDate(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    date,
  );
}

export function identifierLines(context: LetterContext, labels: Record<string, string>): string {
  return [`${labels.name}: ${context.subjectName}`]
    .concat(context.identifiers.map((line) => `${labels[line.kind] ?? line.kind}: ${line.value}`))
    .map((line) => `  ${line}`)
    .join('\n');
}
