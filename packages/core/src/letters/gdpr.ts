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
  /**
   * Requests of later rounds: the paragraph `{renewed}` after the introduction, naming the earlier request
   * (`{previousDate}`) and that the objection made then stays in force.
   */
  renewed: string;
  /**
   * Letters under the UK GDPR or the Swiss FADP: the paragraph `{gdprAlso}` in the request, used when the person lives
   * in the EU or the EEA. The GDPR then binds the broker too, insofar as Art. 3(2) GDPR applies.
   */
  gdprAlso?: string;
}

export const gdprTexts: Record<LetterLanguage, GdprTexts> = {
  en: {
    renewed: `This is a renewed request. Data brokers regularly collect new data, and since our request of {previousDate} you may have obtained personal data about {name} again. This request concerns all personal data you hold today. Our objection of {previousDate} under Article 21 GDPR remains in force.`,
    dateLocale: 'en-GB',
    labels: {
      name: 'Name',
      email: 'E-mail',
      workEmail: 'Work e-mail',
      phone: 'Phone',
      address: 'Postal address',
      birthDate: 'Date of birth',
      otherNames: 'Other names',
      profileUrl: 'Listing',
      advertisingId: 'Advertising ID',
    },
    request: {
      subject: 'Erasure request under Article 17 GDPR · {ref}',
      body: `Dear {broker} privacy team,

We are writing on behalf of {name}, who has authorised us to exercise their data protection rights. The signed authorisation is attached to this e-mail.

{renewed}

On behalf of {name} we request that you:

1. erase all personal data you hold about them without undue delay (Article 17 GDPR);
2. stop using their personal data for direct marketing, including profiling. Please treat this as an objection under Article 21(2) and (3) GDPR and keep only what you need to honour it;
3. inform every recipient to whom you have disclosed their personal data of the erasure, and tell us who these recipients are (Article 19 GDPR);
4. confirm to us in writing once you have done so.

Where you have made their personal data public, please also take reasonable steps to inform other controllers that process it, including search engine providers, of this erasure request (Article 17(2) GDPR).

To help you find their records, these are the details we can share:

{identifiers}

Please use these details only to handle this request. Under Article 12(3) GDPR you must respond without undue delay and in any event within one month of receiving it.

Please reply to this e-mail and keep the reference {ref} in the subject line. Replies reach us directly.`,
    },
    followup: {
      subject: 'Reminder: erasure request of {date} · {ref}',
      body: `Dear {broker} privacy team,

On {date} we sent you a request on behalf of {name} to erase their personal data and to stop using it for direct marketing (Articles 17 and 21 GDPR). The signed authorisation is attached again.

The one-month period under Article 12(3) GDPR has ended. You have not informed us of an extension with reasons (Article 12(3), second and third sentences, GDPR) or of the reasons for not taking action (Article 12(4) GDPR), and we have not received a final answer. Please complete the request and confirm it to us within 14 days.

If we do not hear from you, {name} may lodge a complaint with the competent supervisory authority (Article 77 GDPR).

Please keep the reference {ref} in your reply.`,
    },
    identity: {
      subject: 'Re: Erasure request · {ref}',
      body: `Dear {broker} privacy team,

Thank you for your reply to our request on behalf of {name}.

The attached authorisation, signed by {name}, shows that we act on their behalf. Under Article 12(6) GDPR, a controller that has reasonable doubts concerning the identity of the natural person making the request may request the additional information necessary to confirm the identity of the data subject. If you have such a doubt, please tell us what your doubt is and which information you need, so that we can pass your question on to {name}. If you want {name} to confirm our authorisation or the e-mail address in our request directly to you, please reply to this e-mail and we will arrange this. If our details match more than one record, please tell us which additional detail you need to find the right one.

Please keep the reference {ref} in your reply.`,
    },
    signature: `Kind regards

{agent}
on behalf of {name}`,
  },
  de: {
    renewed: `Dies ist ein erneuter Antrag. Datenhändler erheben regelmäßig neue Daten, und seit unserem Antrag vom {previousDate} können Sie erneut Daten über {name} erhalten haben. Dieser Antrag betrifft alle Daten, die Sie heute über {name} verarbeiten. Unser Widerspruch nach Art. 21 DSGVO vom {previousDate} gilt fort.`,
    dateLocale: 'de-DE',
    labels: {
      name: 'Name',
      email: 'E-Mail',
      workEmail: 'Geschäftliche E-Mail',
      phone: 'Telefon',
      address: 'Anschrift',
      birthDate: 'Geburtsdatum',
      otherNames: 'Weitere Namen',
      profileUrl: 'Eintrag',
      advertisingId: 'Werbe-ID',
    },
    request: {
      subject: 'Antrag auf Löschung nach Art. 17 DSGVO · {ref}',
      body: `Sehr geehrte Damen und Herren,

wir schreiben Ihnen im Auftrag von {name}. {name} hat uns bevollmächtigt, die Datenschutzrechte gegenüber Ihrem Unternehmen wahrzunehmen. Die unterschriebene Vollmacht finden Sie im Anhang.

{renewed}

Im Namen von {name} fordern wir Sie auf,

1. alle personenbezogenen Daten zu {name} unverzüglich zu löschen (Art. 17 DSGVO),
2. die Verarbeitung dieser Daten für Zwecke der Direktwerbung einschließlich Profiling einzustellen. Bitte behandeln Sie dieses Schreiben als Widerspruch nach Art. 21 Abs. 2 und 3 DSGVO und speichern Sie nur, was zur Beachtung des Widerspruchs erforderlich ist,
3. alle Empfänger, denen Sie die Daten offengelegt haben, über die Löschung zu unterrichten und uns diese Empfänger zu nennen (Art. 19 DSGVO),
4. uns die Erledigung schriftlich zu bestätigen.

Soweit Sie die Daten öffentlich gemacht haben, informieren Sie bitte auch andere Verantwortliche, die sie verarbeiten, einschließlich Suchmaschinenbetreibern, mit angemessenen Maßnahmen über dieses Löschverlangen (Art. 17 Abs. 2 DSGVO).

Damit Sie die Daten zuordnen können, teilen wir Ihnen folgende Angaben mit:

{identifiers}

Bitte verwenden Sie diese Angaben ausschließlich zur Bearbeitung dieses Antrags. Nach Art. 12 Abs. 3 DSGVO haben Sie unverzüglich, spätestens aber innerhalb eines Monats nach Eingang zu antworten.

Bitte antworten Sie auf diese E-Mail und behalten Sie die Referenz {ref} im Betreff bei. Antworten erreichen uns direkt.`,
    },
    followup: {
      subject: 'Erinnerung: Löschantrag vom {date} · {ref}',
      body: `Sehr geehrte Damen und Herren,

am {date} haben wir Sie im Auftrag von {name} aufgefordert, die personenbezogenen Daten zu löschen und nicht mehr für Direktwerbung zu verwenden (Art. 17 und 21 DSGVO). Die unterschriebene Vollmacht liegt erneut bei.

Die Monatsfrist nach Art. 12 Abs. 3 DSGVO ist abgelaufen. Sie haben uns weder eine Fristverlängerung mit Gründen mitgeteilt (Art. 12 Abs. 3 Satz 2 und 3 DSGVO) noch die Gründe genannt, aus denen Sie nicht tätig werden (Art. 12 Abs. 4 DSGVO), und eine abschließende Antwort liegt uns nicht vor. Bitte erledigen Sie den Antrag und bestätigen Sie uns dies innerhalb von 14 Tagen.

Andernfalls kann sich {name} bei der zuständigen Aufsichtsbehörde beschweren (Art. 77 DSGVO).

Bitte behalten Sie die Referenz {ref} in Ihrer Antwort bei.`,
    },
    identity: {
      subject: 'AW: Löschantrag · {ref}',
      body: `Sehr geehrte Damen und Herren,

vielen Dank für Ihre Antwort auf unseren Antrag im Auftrag von {name}.

Die beigefügte, von {name} unterschriebene Vollmacht belegt, dass wir im Auftrag von {name} handeln. Nach Art. 12 Abs. 6 DSGVO kann der Verantwortliche bei begründeten Zweifeln an der Identität der natürlichen Person, die den Antrag stellt, zusätzliche Informationen anfordern, die zur Bestätigung der Identität der betroffenen Person erforderlich sind. Haben Sie einen solchen Zweifel, teilen Sie uns bitte mit, welcher Zweifel besteht und welche Angaben Sie benötigen, damit wir Ihre Frage an {name} weiterleiten können. Soll {name} Ihnen die Vollmacht oder die in unserem Antrag genannte E-Mail-Adresse direkt bestätigen, antworten Sie bitte auf diese E-Mail; wir veranlassen das dann. Passen unsere Angaben auf mehrere Datensätze, nennen Sie uns bitte die zusätzliche Angabe, die Sie zur richtigen Zuordnung benötigen.

Bitte behalten Sie die Referenz {ref} in Ihrer Antwort bei.`,
    },
    signature: `Mit freundlichen Grüßen

{agent}
im Auftrag von {name}`,
  },
  fr: {
    renewed: `Il s'agit d'une demande renouvelée. Les courtiers en données collectent régulièrement de nouvelles données, et depuis notre demande du {previousDate}, vous avez pu obtenir de nouveau des données personnelles concernant {name}. La présente demande porte sur toutes les données personnelles que vous détenez aujourd'hui. Notre opposition du {previousDate} fondée sur l'article 21 du RGPD reste en vigueur.`,
    dateLocale: 'fr-FR',
    labels: {
      name: 'Nom',
      email: 'Adresse e-mail',
      workEmail: 'Adresse e-mail professionnelle',
      phone: 'Téléphone',
      address: 'Adresse postale',
      birthDate: 'Date de naissance',
      otherNames: 'Autres noms',
      profileUrl: 'Fiche',
      advertisingId: 'Identifiant publicitaire',
    },
    request: {
      subject: "Demande d'effacement au titre de l'article 17 du RGPD · {ref}",
      body: `Madame, Monsieur,

Nous vous écrivons au nom de {name}, qui nous a mandatés pour exercer ses droits en matière de protection des données. Le mandat signé est joint à ce courriel.

{renewed}

Au nom de {name}, nous vous demandons :

1. d'effacer dans les meilleurs délais toutes les données personnelles que vous détenez à son sujet (article 17 du RGPD) ;
2. de cesser de traiter ses données à des fins de prospection, y compris le profilage. Veuillez considérer la présente comme une opposition au titre de l'article 21, paragraphes 2 et 3, du RGPD et ne conserver que les informations nécessaires au respect de cette opposition ;
3. d'informer de l'effacement chaque destinataire auquel vous avez communiqué ces données et de nous indiquer qui sont ces destinataires (article 19 du RGPD) ;
4. de nous confirmer par écrit l'exécution de cette demande.

Si vous avez rendu publiques ses données personnelles, merci de prendre également des mesures raisonnables pour informer de la présente demande d'effacement les autres responsables du traitement qui les traitent, y compris les fournisseurs de moteurs de recherche (article 17, paragraphe 2, du RGPD).

Pour vous permettre de retrouver ses données, voici les informations que nous pouvons vous communiquer :

{identifiers}

Ces informations ne doivent servir qu'au traitement de la présente demande. Conformément à l'article 12, paragraphe 3, du RGPD, vous devez y répondre dans les meilleurs délais et en tout état de cause dans un délai d'un mois à compter de sa réception.

Merci de répondre à ce courriel en conservant la référence {ref} dans l'objet. Les réponses nous parviennent directement.`,
    },
    followup: {
      subject: "Relance : demande d'effacement du {date} · {ref}",
      body: `Madame, Monsieur,

Le {date}, nous vous avons demandé, au nom de {name}, d'effacer ses données personnelles et de cesser de les utiliser à des fins de prospection (articles 17 et 21 du RGPD). Le mandat signé est de nouveau joint.

Le délai d'un mois prévu à l'article 12, paragraphe 3, du RGPD est écoulé. Vous ne nous avez informés ni d'une prolongation motivée (article 12, paragraphe 3, deuxième et troisième phrases, du RGPD) ni des motifs de votre inaction (article 12, paragraphe 4, du RGPD), et nous n'avons pas reçu de réponse définitive. Merci de traiter la demande et de nous le confirmer sous 14 jours.

À défaut, {name} pourra introduire une réclamation auprès de l'autorité de contrôle compétente (article 77 du RGPD).

Merci de conserver la référence {ref} dans votre réponse.`,
    },
    identity: {
      subject: "RE : Demande d'effacement · {ref}",
      body: `Madame, Monsieur,

Nous vous remercions de votre réponse à notre demande présentée au nom de {name}.

Le mandat joint, signé par {name}, atteste que nous agissons en son nom. Selon l'article 12, paragraphe 6, du RGPD, lorsque le responsable du traitement a des doutes raisonnables quant à l'identité de la personne physique présentant la demande, il peut demander que lui soient fournies des informations supplémentaires nécessaires pour confirmer l'identité de la personne concernée. Si vous avez un tel doute, merci de nous indiquer en quoi il consiste et de quelles informations vous avez besoin, afin que nous puissions transmettre votre question à {name}. Si vous souhaitez que {name} vous confirme directement notre mandat ou l'adresse e-mail figurant dans notre demande, merci de répondre à ce courriel et nous organiserons cette confirmation. Si nos informations correspondent à plusieurs enregistrements, merci de nous indiquer quelle information supplémentaire vous permettrait d'identifier le bon.

Merci de conserver la référence {ref} dans votre réponse.`,
    },
    signature: `Veuillez agréer, Madame, Monsieur, nos salutations distinguées.

{agent}
au nom de {name}`,
  },
  es: {
    renewed: `Se trata de una solicitud renovada. Los intermediarios de datos recopilan datos nuevos con regularidad y, desde nuestra solicitud del {previousDate}, es posible que hayan vuelto a obtener datos personales de {name}. Esta solicitud se refiere a todos los datos personales que tratan hoy. Nuestra oposición del {previousDate} conforme al artículo 21 del RGPD sigue vigente.`,
    dateLocale: 'es-ES',
    labels: {
      name: 'Nombre',
      email: 'Correo electrónico',
      workEmail: 'Correo electrónico profesional',
      phone: 'Teléfono',
      address: 'Dirección postal',
      birthDate: 'Fecha de nacimiento',
      otherNames: 'Otros nombres',
      profileUrl: 'Ficha',
      advertisingId: 'Identificador publicitario',
    },
    request: {
      subject: 'Solicitud de supresión conforme al artículo 17 del RGPD · {ref}',
      body: `Estimados señores:

Nos dirigimos a ustedes en nombre de {name}, que nos ha autorizado a ejercer sus derechos en materia de protección de datos. Adjuntamos la autorización firmada.

{renewed}

En nombre de {name}, les solicitamos que:

1. supriman sin dilación indebida todos los datos personales que conserven sobre esta persona (artículo 17 del RGPD);
2. dejen de tratar sus datos con fines de mercadotecnia directa, incluida la elaboración de perfiles. Consideren esta comunicación como una oposición conforme al artículo 21, apartados 2 y 3, del RGPD y conserven únicamente lo necesario para respetarla;
3. comuniquen la supresión a cada destinatario al que hayan comunicado los datos y nos indiquen quiénes son esos destinatarios (artículo 19 del RGPD);
4. nos confirmen por escrito que han atendido esta solicitud.

Si han hecho públicos sus datos personales, adopten también medidas razonables para informar de esta solicitud de supresión a los demás responsables que los traten, incluidos los proveedores de motores de búsqueda (artículo 17, apartado 2, del RGPD).

Para que puedan localizar sus datos, les facilitamos la siguiente información:

{identifiers}

Utilicen estos datos únicamente para tramitar esta solicitud. Conforme al artículo 12, apartado 3, del RGPD, deben responder sin dilación indebida y, en cualquier caso, en el plazo de un mes a partir de su recepción.

Respondan a este correo manteniendo la referencia {ref} en el asunto. Las respuestas nos llegan directamente.`,
    },
    followup: {
      subject: 'Recordatorio: solicitud de supresión del {date} · {ref}',
      body: `Estimados señores:

El {date} les solicitamos, en nombre de {name}, que suprimieran sus datos personales y dejaran de utilizarlos con fines de mercadotecnia directa (artículos 17 y 21 del RGPD). Adjuntamos de nuevo la autorización firmada.

El plazo de un mes del artículo 12, apartado 3, del RGPD ha vencido. No nos han informado de ninguna prórroga indicando los motivos de la dilación (artículo 12, apartado 3, del RGPD) ni de las razones de su no actuación (artículo 12, apartado 4, del RGPD), y no hemos recibido una respuesta definitiva. Les rogamos que atiendan la solicitud y nos lo confirmen en un plazo de 14 días.

En caso contrario, {name} podrá presentar una reclamación ante la autoridad de control competente (artículo 77 del RGPD).

Mantengan la referencia {ref} en su respuesta.`,
    },
    identity: {
      subject: 'RE: Solicitud de supresión · {ref}',
      body: `Estimados señores:

Les agradecemos su respuesta a nuestra solicitud en nombre de {name}.

La autorización adjunta, firmada por {name}, acredita que actuamos en su nombre. Según el artículo 12, apartado 6, del RGPD, cuando el responsable del tratamiento tenga dudas razonables en relación con la identidad de la persona física que cursa la solicitud, podrá solicitar que se facilite la información adicional necesaria para confirmar la identidad del interesado. Si tienen una duda de este tipo, indíquennos en qué consiste y qué información necesitan, para que podamos trasladar su pregunta a {name}. Si desean que {name} les confirme directamente nuestra autorización o la dirección de correo electrónico indicada en nuestra solicitud, respondan a este correo y lo organizaremos. Si nuestros datos coinciden con más de un registro, indíquennos qué dato adicional necesitan para identificar el correcto.

Mantengan la referencia {ref} en su respuesta.`,
    },
    signature: `Atentamente,

{agent}
en nombre de {name}`,
  },
  it: {
    renewed: `Si tratta di una richiesta rinnovata. I data broker raccolgono regolarmente nuovi dati e, dalla nostra richiesta del {previousDate}, potreste aver ottenuto di nuovo dati personali che riguardano {name}. La presente richiesta riguarda tutti i dati personali che trattate oggi. La nostra opposizione del {previousDate} ai sensi dell'articolo 21 del GDPR resta valida.`,
    dateLocale: 'it-IT',
    labels: {
      name: 'Nome',
      email: 'E-mail',
      workEmail: 'E-mail di lavoro',
      phone: 'Telefono',
      address: 'Indirizzo postale',
      birthDate: 'Data di nascita',
      otherNames: 'Altri nomi',
      profileUrl: 'Scheda',
      advertisingId: 'ID pubblicitario',
    },
    request: {
      subject: "Richiesta di cancellazione ai sensi dell'articolo 17 del GDPR · {ref}",
      body: `Gentili Signore e Signori,

vi scriviamo per conto di {name}, che ci ha autorizzati a esercitare i propri diritti in materia di protezione dei dati. In allegato trovate la delega firmata.

{renewed}

Per conto di {name} vi chiediamo di:

1. cancellare senza ingiustificato ritardo tutti i dati personali che riguardano {name} (articolo 17 del GDPR);
2. cessare il trattamento dei suoi dati per finalità di marketing diretto, compresa la profilazione. Vi preghiamo di considerare la presente come opposizione ai sensi dell'articolo 21, paragrafi 2 e 3, del GDPR e di conservare soltanto quanto necessario per rispettarla;
3. comunicare la cancellazione a ciascun destinatario cui avete comunicato i dati e indicarci tali destinatari (articolo 19 del GDPR);
4. confermarci per iscritto di aver dato seguito alla richiesta.

Se avete reso pubblici i suoi dati personali, vi preghiamo di adottare anche misure ragionevoli per informare della presente richiesta di cancellazione gli altri titolari del trattamento che li trattano, compresi i fornitori di motori di ricerca (articolo 17, paragrafo 2, del GDPR).

Per consentirvi di individuare i dati, vi comunichiamo le seguenti informazioni:

{identifiers}

Utilizzate queste informazioni esclusivamente per gestire la presente richiesta. Ai sensi dell'articolo 12, paragrafo 3, del GDPR, siete tenuti a rispondere senza ingiustificato ritardo e comunque al più tardi entro un mese dal ricevimento.

Vi preghiamo di rispondere a questa e-mail mantenendo il riferimento {ref} nell'oggetto. Le risposte ci arrivano direttamente.`,
    },
    followup: {
      subject: 'Sollecito: richiesta di cancellazione del {date} · {ref}',
      body: `Gentili Signore e Signori,

il {date} vi abbiamo chiesto, per conto di {name}, di cancellare i dati personali che riguardano {name} e di non utilizzarli più per finalità di marketing diretto (articoli 17 e 21 del GDPR). Alleghiamo nuovamente la delega firmata.

Il termine di un mese previsto dall'articolo 12, paragrafo 3, del GDPR è scaduto. Non ci avete comunicato né una proroga motivata (articolo 12, paragrafo 3, secondo e terzo periodo, del GDPR) né i motivi dell'inottemperanza (articolo 12, paragrafo 4, del GDPR), e non abbiamo ricevuto una risposta definitiva. Vi preghiamo di dare seguito alla richiesta e di confermarcelo entro 14 giorni.

In caso contrario, {name} potrà proporre reclamo all'autorità di controllo competente (articolo 77 del GDPR).

Vi preghiamo di mantenere il riferimento {ref} nella risposta.`,
    },
    identity: {
      subject: 'R: Richiesta di cancellazione · {ref}',
      body: `Gentili Signore e Signori,

vi ringraziamo per la risposta alla nostra richiesta per conto di {name}.

La delega allegata, firmata da {name}, dimostra che agiamo per suo conto. Ai sensi dell'articolo 12, paragrafo 6, del GDPR, qualora il titolare del trattamento nutra ragionevoli dubbi circa l'identità della persona fisica che presenta la richiesta, può richiedere ulteriori informazioni necessarie per confermare l'identità dell'interessato. Se avete un dubbio di questo tipo, vi preghiamo di indicarci in che cosa consiste e quali informazioni vi servono, affinché possiamo inoltrare la vostra domanda a {name}. Se desiderate che {name} vi confermi direttamente la delega o l'indirizzo e-mail indicato nella nostra richiesta, vi preghiamo di rispondere a questa e-mail e ce ne occuperemo noi. Se i nostri dati corrispondono a più registrazioni, vi preghiamo di indicarci quale dato aggiuntivo vi serve per individuare quella corretta.

Vi preghiamo di mantenere il riferimento {ref} nella risposta.`,
    },
    signature: `Cordiali saluti,

{agent}
per conto di {name}`,
  },
  nl: {
    renewed: `Dit is een hernieuwd verzoek. Databrokers verzamelen regelmatig nieuwe gegevens, en sinds ons verzoek van {previousDate} kunt u opnieuw persoonsgegevens over {name} hebben verkregen. Dit verzoek betreft alle persoonsgegevens die u vandaag verwerkt. Ons bezwaar van {previousDate} op grond van artikel 21 AVG blijft van kracht.`,
    dateLocale: 'nl-NL',
    labels: {
      name: 'Naam',
      email: 'E-mailadres',
      workEmail: 'Zakelijk e-mailadres',
      phone: 'Telefoon',
      address: 'Postadres',
      birthDate: 'Geboortedatum',
      otherNames: 'Andere namen',
      profileUrl: 'Vermelding',
      advertisingId: 'Advertentie-ID',
    },
    request: {
      subject: 'Verzoek om wissing op grond van artikel 17 AVG · {ref}',
      body: `Geachte heer, mevrouw,

Wij schrijven u namens {name}, die ons heeft gemachtigd de rechten op grond van de AVG uit te oefenen. De ondertekende machtiging is bijgevoegd.

{renewed}

Namens {name} verzoeken wij u:

1. alle persoonsgegevens over {name} zonder onredelijke vertraging te wissen (artikel 17 AVG);
2. de verwerking van deze gegevens voor direct marketing, met inbegrip van profilering, te staken. Beschouw dit als bezwaar op grond van artikel 21, leden 2 en 3, AVG en bewaar alleen wat nodig is om dit bezwaar te respecteren;
3. elke ontvanger aan wie u de gegevens hebt verstrekt van de wissing op de hoogte te stellen en ons te laten weten wie deze ontvangers zijn (artikel 19 AVG);
4. ons schriftelijk te bevestigen dat u aan dit verzoek hebt voldaan.

Hebt u de persoonsgegevens openbaar gemaakt, neem dan ook redelijke maatregelen om andere verwerkingsverantwoordelijken die ze verwerken, waaronder aanbieders van zoekmachines, van dit verzoek om wissing op de hoogte te stellen (artikel 17, lid 2, AVG).

Om de gegevens te kunnen terugvinden, delen wij de volgende informatie:

{identifiers}

Gebruik deze gegevens uitsluitend voor de behandeling van dit verzoek. Op grond van artikel 12, lid 3, AVG moet u onverwijld en in ieder geval binnen een maand na ontvangst reageren.

Wilt u op deze e-mail antwoorden en de referentie {ref} in de onderwerpregel laten staan? Antwoorden komen rechtstreeks bij ons aan.`,
    },
    followup: {
      subject: 'Herinnering: verzoek om wissing van {date} · {ref}',
      body: `Geachte heer, mevrouw,

Op {date} hebben wij u namens {name} verzocht de persoonsgegevens te wissen en niet langer voor direct marketing te gebruiken (artikelen 17 en 21 AVG). De ondertekende machtiging is opnieuw bijgevoegd.

De termijn van een maand uit artikel 12, lid 3, AVG is verstreken. U hebt ons niet in kennis gesteld van een verlenging met de redenen daarvoor (artikel 12, lid 3, tweede en derde zin, AVG) of van de redenen waarom u geen gevolg geeft aan het verzoek (artikel 12, lid 4, AVG), en wij hebben geen definitief antwoord ontvangen. Wij verzoeken u het verzoek af te handelen en dit binnen 14 dagen aan ons te bevestigen.

Anders kan {name} een klacht indienen bij de bevoegde toezichthoudende autoriteit (artikel 77 AVG).

Wilt u de referentie {ref} in uw antwoord laten staan?`,
    },
    identity: {
      subject: 'Re: Verzoek om wissing · {ref}',
      body: `Geachte heer, mevrouw,

Hartelijk dank voor uw reactie op ons verzoek namens {name}.

De bijgevoegde, door {name} ondertekende machtiging toont aan dat wij namens deze persoon optreden. Op grond van artikel 12, lid 6, AVG kan de verwerkingsverantwoordelijke, wanneer hij redenen heeft om te twijfelen aan de identiteit van de natuurlijke persoon die het verzoek indient, om aanvullende informatie vragen die nodig is ter bevestiging van de identiteit van de betrokkene. Hebt u zo'n twijfel, laat ons dan weten waaruit die bestaat en welke informatie u nodig hebt, zodat wij uw vraag aan {name} kunnen doorgeven. Wilt u dat {name} onze machtiging of het e-mailadres in ons verzoek rechtstreeks aan u bevestigt, antwoord dan op deze e-mail; wij regelen dat dan. Komen onze gegevens overeen met meer dan één registratie, laat ons dan weten welk aanvullend gegeven u nodig hebt om de juiste te vinden.

Wilt u de referentie {ref} in uw antwoord laten staan?`,
    },
    signature: `Met vriendelijke groet,

{agent}
namens {name}`,
  },
  pl: {
    renewed: `Jest to ponowne żądanie. Brokerzy danych regularnie gromadzą nowe dane, a od naszego żądania z dnia {previousDate} mogli Państwo ponownie uzyskać dane osobowe tej osoby. Niniejsze żądanie dotyczy wszystkich danych osobowych, które Państwo dziś przetwarzają. Nasz sprzeciw z dnia {previousDate} na podstawie art. 21 RODO pozostaje w mocy.`,
    dateLocale: 'pl-PL',
    labels: {
      name: 'Imię i nazwisko',
      email: 'Adres e-mail',
      workEmail: 'Służbowy adres e-mail',
      phone: 'Telefon',
      address: 'Adres pocztowy',
      birthDate: 'Data urodzenia',
      otherNames: 'Inne nazwiska',
      profileUrl: 'Wpis',
      advertisingId: 'Identyfikator reklamowy',
    },
    request: {
      subject: 'Żądanie usunięcia danych na podstawie art. 17 RODO · {ref}',
      body: `Szanowni Państwo,

działamy w imieniu następującej osoby: {name}, na podstawie udzielonego nam upoważnienia do wykonywania praw wynikających z RODO. Podpisane upoważnienie załączamy do tej wiadomości.

{renewed}

W imieniu tej osoby wnosimy o:

1. niezwłoczne usunięcie wszystkich danych osobowych tej osoby (art. 17 RODO);
2. zaprzestanie przetwarzania jej danych na potrzeby marketingu bezpośredniego, w tym profilowania. Prosimy traktować niniejsze pismo jako sprzeciw na podstawie art. 21 ust. 2 i 3 RODO i przechowywać wyłącznie informacje niezbędne do jego uwzględnienia;
3. poinformowanie o usunięciu każdego odbiorcy, któremu ujawniono dane, oraz wskazanie nam tych odbiorców (art. 19 RODO);
4. pisemne potwierdzenie wykonania żądania.

Jeżeli upublicznili Państwo dane osobowe tej osoby, prosimy również o podjęcie rozsądnych działań w celu poinformowania innych administratorów, którzy je przetwarzają, w tym dostawców wyszukiwarek, o niniejszym żądaniu usunięcia danych (art. 17 ust. 2 RODO).

Aby umożliwić Państwu odnalezienie danych, przekazujemy następujące informacje:

{identifiers}

Prosimy wykorzystać te informacje wyłącznie do rozpatrzenia niniejszego żądania. Zgodnie z art. 12 ust. 3 RODO odpowiedź powinna nastąpić bez zbędnej zwłoki, a w każdym razie w terminie miesiąca od otrzymania żądania.

Prosimy o odpowiedź na tę wiadomość z zachowaniem numeru referencyjnego {ref} w temacie. Odpowiedzi trafiają bezpośrednio do nas.`,
    },
    followup: {
      subject: 'Przypomnienie: żądanie usunięcia danych z dnia {date} · {ref}',
      body: `Szanowni Państwo,

w dniu {date} zwróciliśmy się do Państwa w imieniu następującej osoby: {name}, o usunięcie jej danych osobowych i zaprzestanie ich wykorzystywania na potrzeby marketingu bezpośredniego (art. 17 i 21 RODO). Ponownie załączamy podpisane upoważnienie.

Termin miesiąca określony w art. 12 ust. 3 RODO upłynął. Nie poinformowali nas Państwo ani o przedłużeniu terminu wraz z jego przyczynami (art. 12 ust. 3 zdanie drugie i trzecie RODO), ani o powodach niepodjęcia działań (art. 12 ust. 4 RODO), a ostatecznej odpowiedzi nie otrzymaliśmy. Prosimy o wykonanie żądania i potwierdzenie tego w ciągu 14 dni.

W przeciwnym razie osoba ta może wnieść skargę do właściwego organu nadzorczego (art. 77 RODO).

Prosimy o zachowanie numeru referencyjnego {ref} w odpowiedzi.`,
    },
    identity: {
      subject: 'Odp.: Żądanie usunięcia danych · {ref}',
      body: `Szanowni Państwo,

dziękujemy za odpowiedź na nasze żądanie złożone w imieniu następującej osoby: {name}.

Załączone upoważnienie, podpisane przez tę osobę, potwierdza, że działamy w jej imieniu. Zgodnie z art. 12 ust. 6 RODO, jeżeli administrator ma uzasadnione wątpliwości co do tożsamości osoby fizycznej składającej żądanie, może zażądać dodatkowych informacji niezbędnych do potwierdzenia tożsamości osoby, której dane dotyczą. Jeśli mają Państwo takie wątpliwości, prosimy o wskazanie, na czym one polegają i jakich informacji Państwo potrzebują, abyśmy mogli przekazać Państwa pytanie tej osobie. Jeśli chcą Państwo, aby ta osoba bezpośrednio potwierdziła Państwu nasze upoważnienie lub adres e-mail podany w naszym żądaniu, prosimy o odpowiedź na tę wiadomość, a my to zorganizujemy. Jeśli nasze dane pasują do więcej niż jednego rekordu, prosimy o wskazanie, jakiej dodatkowej informacji Państwo potrzebują, aby zidentyfikować właściwy.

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
