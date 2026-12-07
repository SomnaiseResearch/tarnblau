import type { GdprTexts } from './gdpr.ts';
import { gdprTexts } from './gdpr.ts';

/**
 * Letters outside the GDPR: UK GDPR (same article numbers plus Article 12A, complaints to the controller first and
 * then to the Information Commission), the revised Swiss Federal Act on Data Protection (FADP/DSG/LPD), the
 * California Consumer Privacy Act and a generic request for residents without a statutory erasure right.
 */

const en = gdprTexts.en;

export const ukGdprTexts: GdprTexts = {
  ...en,
  renewed: `This is a renewed request. Data brokers regularly collect new data, and since our request of {previousDate} you may have obtained personal data about {name} again. This request concerns all personal data you hold today. Our objection of {previousDate} under Article 21 UK GDPR remains in force.`,
  gdprAlso: `Insofar as your processing of the personal data of {name} relates to offering goods or services to people in the European Union or to monitoring their behaviour there, the General Data Protection Regulation (Regulation (EU) 2016/679) applies as well (Article 3(2) GDPR). This request is then also made under Articles 17, 19 and 21 GDPR.`,
  request: {
    subject: 'Erasure request under Article 17 UK GDPR · {ref}',
    body: `Dear {broker} privacy team,

We are writing on behalf of {name}, who has authorised us to exercise their data protection rights. The signed authorisation is attached to this e-mail.

{renewed}

On behalf of {name} we request that you:

1. erase all personal data you hold about them without undue delay (Article 17 UK GDPR);
2. stop using their personal data for direct marketing, including profiling. Please treat this as an objection under Article 21(2) and (3) UK GDPR and keep only what you need to honour it;
3. inform every recipient to whom you have disclosed their personal data of the erasure, and tell us who these recipients are (Article 19 UK GDPR);
4. confirm to us in writing once you have done so.

Where you have made their personal data public, please also take reasonable steps to inform other controllers that process it, including search engine providers, of this erasure request (Article 17(2) UK GDPR).

{gdprAlso}

To help you find their records, these are the details we can share:

{identifiers}

Please use these details only to handle this request. Under Articles 12(3) and 12A UK GDPR you must respond without undue delay and in any event within one month of receiving this request.

Please reply to this e-mail and keep the reference {ref} in the subject line. Replies reach us directly.`,
  },
  followup: {
    subject: en.followup.subject,
    body: `Dear {broker} privacy team,

On {date} we sent you a request on behalf of {name} to erase their personal data and to stop using it for direct marketing (Articles 17 and 21 UK GDPR). The signed authorisation is attached again.

The applicable time period under Articles 12(3) and 12A UK GDPR has ended, and you have not given us notice of an extension under Article 12A(3). Please treat this message as a complaint to you under section 164A of the Data Protection Act 2018, acknowledge it within 30 days and complete the request. If the matter is not resolved, {name} may complain to the Information Commission under section 165 of the Data Protection Act 2018.

Please keep the reference {ref} in your reply.`,
  },
  identity: {
    subject: en.identity.subject,
    body: `Dear {broker} privacy team,

Thank you for your reply to our request on behalf of {name}.

The attached authorisation, signed by {name}, shows that we act on their behalf. Under Article 12(6) UK GDPR, a controller that has reasonable doubts concerning the identity of the natural person making the request may request the additional information necessary to confirm the identity of the data subject and may delay dealing with the request until the identity is confirmed. If you have such a doubt, please tell us what your doubt is and which information you need, so that we can pass your question on to {name}. If you want {name} to confirm our authorisation or the e-mail address in our request directly to you, please reply to this e-mail and we will arrange this. If our details match more than one record, please tell us which additional detail you need to find the right one.

Please keep the reference {ref} in your reply.`,
  },
};

export const ccpaTexts: GdprTexts = {
  ...en,
  renewed: `This is a renewed request. Since our request of {previousDate} you may have collected personal information about {name} again. This request concerns all personal information you hold today. Our request of {previousDate} to opt out of the sale and sharing of their personal information remains in effect.`,
  dateLocale: 'en-US',
  request: {
    subject: 'Request to delete and to opt out of sale or sharing (CCPA) · {ref}',
    body: `Hello {broker} privacy team,

We are an authorized agent acting on behalf of {name}, a California resident. Their signed permission for us to act on their behalf is attached to this e-mail.

{renewed}

On behalf of {name} we request that you:

1. delete the personal information you have collected about them, direct your service providers and contractors to delete it and notify all third parties to whom you have sold or shared it to delete it (Cal. Civ. Code § 1798.105(c)(1); Cal. Code Regs. tit. 11, § 7022(b));
2. stop selling and sharing their personal information as soon as feasibly possible and no later than 15 business days after receiving this request, and notify the third parties that received it after this request (Cal. Civ. Code §§ 1798.120 and 1798.135(e); Cal. Code Regs. tit. 11, § 7026(f)). This opt-out request does not require verification (§§ 7026(d) and 7060(b)); the signed permission is attached (§ 7026(j));
3. confirm to us in writing once you have done so.

To help you find their records, these are the details we can share:

{identifiers}

Please use these details only to process this request. Please confirm receipt of the deletion request within 10 business days and respond within 45 calendar days of receipt (Cal. Civ. Code § 1798.130(a)(2)(A); Cal. Code Regs. tit. 11, § 7021).

Please reply to this e-mail and keep the reference {ref} in the subject line. Replies reach us directly.`,
  },
  followup: {
    subject: 'Reminder: deletion request of {date} · {ref}',
    body: `Hello {broker} privacy team,

On {date} we sent you a request on behalf of {name}, a California resident, to delete their personal information and to stop selling or sharing it. The signed permission is attached again.

The 45-day period under Cal. Civ. Code § 1798.130(a)(2)(A) has passed and you have not notified us of an extension. The 15 business days for the opt-out under Cal. Code Regs. tit. 11, § 7026(f)(1) have passed as well. Please complete the request and confirm it to us within 14 days.

Please keep the reference {ref} in your reply.`,
  },
  identity: {
    subject: 'Re: Deletion request · {ref}',
    body: `Hello {broker} privacy team,

Thank you for your reply to our request on behalf of {name}.

The attached permission is signed by {name} (Cal. Code Regs. tit. 11, § 7063). The request to opt out of sale and sharing does not require verification (§§ 7026(d) and 7060(b)); please process it now. For the deletion request, if you need {name} to verify their identity or to confirm our permission directly with you, please tell us how, and we will pass it on.

Please keep the reference {ref} in your reply.`,
  },
  signature: `Kind regards

{agent}
Authorized agent for {name}`,
};

export const genericTexts: GdprTexts = {
  ...en,
  renewed: `This is a renewed request. Since our request of {previousDate} you may have collected personal data about {name} again. This request concerns all personal data you hold today.`,
  request: {
    subject: 'Request to delete personal data · {ref}',
    body: `Dear {broker} privacy team,

We are writing on behalf of {name}, who has authorised us to act for them in privacy matters. The signed authorisation is attached to this e-mail.

{renewed}

On behalf of {name} we ask you to:

1. delete the personal data you hold about them and remove any public listing;
2. stop selling, sharing or using their personal data for marketing;
3. confirm to us in writing once you have done so.

Where a privacy law applies to their data, please treat this as a request under that law.

To help you find their records, these are the details we can share:

{identifiers}

Please use these details only to handle this request. Please reply to this e-mail and keep the reference {ref} in the subject line.`,
  },
  followup: {
    subject: 'Reminder: deletion request of {date} · {ref}',
    body: `Dear {broker} privacy team,

On {date} we asked you on behalf of {name} to delete their personal data and to stop selling or sharing it. The signed authorisation is attached again. We have not received a final answer yet.

Please complete the request and confirm it to us within 14 days, keeping the reference {ref} in your reply.`,
  },
  identity: {
    subject: 'Re: Deletion request · {ref}',
    body: `Dear {broker} privacy team,

Thank you for your reply to our request on behalf of {name}.

The attached signed authorisation shows that we act on their behalf. Please go ahead with the deletion if you can match the details in our request to your records. If you need anything specific to verify the request, please tell us exactly what and why, and we will pass your question on to {name}.

Please keep the reference {ref} in your reply.`,
  },
};

const chDe: GdprTexts = {
  ...gdprTexts.de,
  renewed: `Dies ist ein erneutes Begehren. Datenhändler erheben regelmässig neue Daten, und seit unserem Begehren vom {previousDate} können Sie erneut Personendaten über {name} erhalten haben. Dieses Begehren betrifft alle Personendaten, die Sie heute über {name} bearbeiten. Unser Widerspruch vom {previousDate} nach Art. 30 Abs. 2 Bst. b DSG gilt fort.`,
  dateLocale: 'de-CH',
  gdprAlso: `Soweit die Bearbeitung der Personendaten von {name} im Zusammenhang damit steht, Personen in der Europäischen Union Waren oder Dienstleistungen anzubieten oder ihr Verhalten in der Union zu beobachten, gilt zusätzlich die Datenschutz-Grundverordnung (Verordnung (EU) 2016/679, Art. 3 Abs. 2 DSGVO). Dieses Begehren stützt sich dann auch auf Art. 17, 19 und 21 DSGVO.`,
  request: {
    subject: 'Löschbegehren nach dem Datenschutzgesetz (DSG) · {ref}',
    body: `Sehr geehrte Damen und Herren

Wir schreiben Ihnen im Auftrag von {name}. {name} hat uns bevollmächtigt, die Datenschutzrechte gegenüber Ihrem Unternehmen wahrzunehmen. Die unterzeichnete Vollmacht liegt dieser E-Mail bei.

{renewed}

Im Namen von {name} verlangen wir, dass Sie

1. jede Bearbeitung der Personendaten über {name} einstellen. {name} widerspricht hiermit ausdrücklich jeder Bearbeitung dieser Personendaten, insbesondere zu Werbezwecken (Art. 30 Abs. 2 Bst. b DSG). Eine Bearbeitung entgegen diesem Widerspruch ist widerrechtlich, soweit sie nicht nach Art. 31 DSG gerechtfertigt ist,
2. sämtliche Personendaten über {name} löschen (vgl. Art. 32 Abs. 2 Bst. c DSG),
3. die Löschung allen Empfängern mitteilen, denen Sie die Daten bekanntgegeben haben (vgl. Art. 32 Abs. 4 DSG), und
4. uns die Erledigung schriftlich bestätigen.

{gdprAlso}

Damit Sie die Daten zuordnen können, teilen wir Ihnen folgende Angaben mit:

{identifiers}

Bitte verwenden Sie diese Angaben ausschliesslich zur Bearbeitung dieses Begehrens und erledigen Sie es innert 30 Tagen.

Bitte antworten Sie auf diese E-Mail und behalten Sie die Referenz {ref} im Betreff bei. Antworten erreichen uns direkt.`,
  },
  followup: {
    subject: 'Erinnerung: Löschbegehren vom {date} · {ref}',
    body: `Sehr geehrte Damen und Herren

Am {date} haben wir Sie im Auftrag von {name} aufgefordert, die Personendaten zu löschen und nicht mehr für Werbezwecke zu bearbeiten (Art. 30 Abs. 2 Bst. b und Art. 32 Abs. 2 Bst. c DSG). Die unterzeichnete Vollmacht liegt erneut bei.

Eine abschliessende Antwort liegt uns bisher nicht vor. Bitte erledigen Sie das Begehren und bestätigen Sie uns dies innert 14 Tagen. Andernfalls kann sich {name} an den Eidgenössischen Datenschutz- und Öffentlichkeitsbeauftragten wenden.

Bitte behalten Sie die Referenz {ref} in Ihrer Antwort bei.`,
  },
  identity: {
    subject: 'AW: Löschbegehren · {ref}',
    body: `Sehr geehrte Damen und Herren

Vielen Dank für Ihre Antwort auf unser Begehren im Auftrag von {name}.

Die beigefügte, von {name} unterzeichnete Vollmacht belegt, dass wir im Auftrag von {name} handeln. Nach Art. 16 Abs. 5 DSV treffen Sie angemessene Massnahmen, um die betroffene Person zu identifizieren. Haben Sie einen konkreten Zweifel, teilen Sie uns bitte mit, welche Angaben Sie benötigen, damit wir Ihre Frage an {name} weiterleiten können. Soll {name} Ihnen die Vollmacht oder die in unserem Begehren genannte E-Mail-Adresse direkt bestätigen, antworten Sie bitte auf diese E-Mail; wir veranlassen das dann.

Bitte behalten Sie die Referenz {ref} in Ihrer Antwort bei.`,
  },
  signature: `Freundliche Grüsse

{agent}
im Auftrag von {name}`,
};

const chFr: GdprTexts = {
  ...gdprTexts.fr,
  renewed: `Il s'agit d'une demande renouvelée. Les courtiers en données collectent régulièrement de nouvelles données, et depuis notre demande du {previousDate}, vous avez pu obtenir de nouveau des données personnelles concernant {name}. La présente demande porte sur toutes les données personnelles que vous traitez aujourd'hui. Notre opposition du {previousDate} selon l'art. 30, al. 2, let. b, LPD reste valable.`,
  dateLocale: 'fr-CH',
  gdprAlso: `Dans la mesure où le traitement des données personnelles concernant {name} est lié à l'offre de biens ou de services à des personnes se trouvant dans l'Union européenne ou au suivi de leur comportement au sein de l'Union, le règlement général sur la protection des données (règlement (UE) 2016/679) s'applique également (art. 3, par. 2, RGPD). La présente demande se fonde alors aussi sur les art. 17, 19 et 21 RGPD.`,
  request: {
    subject: "Demande d'effacement selon la loi sur la protection des données (LPD) · {ref}",
    body: `Madame, Monsieur,

Nous vous écrivons au nom de {name}, qui nous a mandatés pour exercer ses droits en matière de protection des données. Le mandat signé est joint à ce courriel.

{renewed}

Au nom de {name}, nous vous demandons :

1. de cesser tout traitement des données personnelles concernant {name}. {name} s'oppose expressément par la présente à tout traitement de ces données personnelles, en particulier à des fins publicitaires (art. 30, al. 2, let. b, LPD). Un traitement contraire à cette opposition est illicite, sauf s'il est justifié au sens de l'art. 31 LPD ;
2. d'effacer toutes les données personnelles concernant {name} (cf. art. 32, al. 2, let. c, LPD) ;
3. d'informer de l'effacement tous les destinataires auxquels vous avez communiqué ces données (cf. art. 32, al. 4, LPD) ;
4. de nous confirmer par écrit l'exécution de cette demande.

{gdprAlso}

Pour vous permettre de retrouver ses données, voici les informations que nous pouvons vous communiquer :

{identifiers}

Ces informations ne doivent servir qu'au traitement de la présente demande, que nous vous prions de traiter dans un délai de 30 jours.

Merci de répondre à ce courriel en conservant la référence {ref} dans l'objet. Les réponses nous parviennent directement.`,
  },
  followup: {
    subject: "Relance : demande d'effacement du {date} · {ref}",
    body: `Madame, Monsieur,

Le {date}, nous vous avons demandé, au nom de {name}, d'effacer ses données personnelles et de cesser de les traiter à des fins publicitaires (art. 30, al. 2, let. b, et art. 32, al. 2, let. c, LPD). Le mandat signé est de nouveau joint.

Nous n'avons pas encore reçu de réponse définitive. Merci de traiter la demande et de nous le confirmer sous 14 jours. À défaut, {name} pourra s'adresser au Préposé fédéral à la protection des données et à la transparence.

Merci de conserver la référence {ref} dans votre réponse.`,
  },
  identity: {
    subject: "RE : Demande d'effacement · {ref}",
    body: `Madame, Monsieur,

Nous vous remercions de votre réponse à notre demande présentée au nom de {name}.

Le mandat joint, signé par {name}, atteste que nous agissons en son nom. Selon l'art. 16, al. 5, OPDo, vous prenez des mesures appropriées pour identifier la personne concernée. Si vous avez un doute concret, merci de nous indiquer de quelles informations vous avez besoin, afin que nous puissions transmettre votre question à {name}. Si vous souhaitez que {name} vous confirme directement notre mandat ou l'adresse e-mail figurant dans notre demande, merci de répondre à ce courriel et nous organiserons cette confirmation.

Merci de conserver la référence {ref} dans votre réponse.`,
  },
};

const chIt: GdprTexts = {
  ...gdprTexts.it,
  renewed: `Si tratta di una richiesta rinnovata. I data broker raccolgono regolarmente nuovi dati e, dalla nostra richiesta del {previousDate}, potreste aver ottenuto di nuovo dati personali che riguardano {name}. La presente richiesta riguarda tutti i dati personali che trattate oggi. La nostra opposizione del {previousDate} ai sensi dell'art. 30 cpv. 2 lett. b LPD resta valida.`,
  dateLocale: 'it-CH',
  gdprAlso: `Nella misura in cui il trattamento dei dati personali che riguardano {name} è connesso all'offerta di beni o alla prestazione di servizi a persone che si trovano nell'Unione europea o al monitoraggio del loro comportamento all'interno dell'Unione, si applica anche il regolamento generale sulla protezione dei dati (regolamento (UE) 2016/679, art. 3 par. 2 GDPR). La presente richiesta si fonda quindi anche sugli artt. 17, 19 e 21 GDPR.`,
  request: {
    subject: 'Richiesta di cancellazione secondo la legge sulla protezione dei dati (LPD) · {ref}',
    body: `Gentili Signore e Signori,

vi scriviamo per conto di {name}, che ci ha autorizzati a esercitare i propri diritti in materia di protezione dei dati. In allegato trovate la delega firmata.

{renewed}

Per conto di {name} vi chiediamo di:

1. cessare qualsiasi trattamento dei dati personali che riguardano {name}. {name} si oppone espressamente con la presente a qualsiasi trattamento di tali dati personali, in particolare a scopi pubblicitari (art. 30 cpv. 2 lett. b LPD). Un trattamento contrario a tale opposizione è illecito, salvo che sia giustificato ai sensi dell'art. 31 LPD;
2. cancellare tutti i dati personali che riguardano {name} (cfr. art. 32 cpv. 2 lett. c LPD);
3. comunicare la cancellazione a tutti i destinatari ai quali avete comunicato i dati (cfr. art. 32 cpv. 4 LPD);
4. confermarci per iscritto di aver dato seguito alla richiesta.

{gdprAlso}

Per consentirvi di individuare i dati, vi comunichiamo le seguenti informazioni:

{identifiers}

Utilizzate queste informazioni esclusivamente per gestire la presente richiesta, che vi preghiamo di evadere entro 30 giorni.

Vi preghiamo di rispondere a questa e-mail mantenendo il riferimento {ref} nell'oggetto. Le risposte ci arrivano direttamente.`,
  },
  followup: {
    subject: 'Sollecito: richiesta di cancellazione del {date} · {ref}',
    body: `Gentili Signore e Signori,

il {date} vi abbiamo chiesto, per conto di {name}, di cancellare i dati personali che riguardano {name} e di cessarne il trattamento a scopi pubblicitari (art. 30 cpv. 2 lett. b e art. 32 cpv. 2 lett. c LPD). Alleghiamo nuovamente la delega firmata.

Non abbiamo ancora ricevuto una risposta definitiva. Vi preghiamo di dare seguito alla richiesta e di confermarcelo entro 14 giorni. In caso contrario, {name} potrà rivolgersi all'Incaricato federale della protezione dei dati e della trasparenza.

Vi preghiamo di mantenere il riferimento {ref} nella risposta.`,
  },
  identity: {
    subject: 'R: Richiesta di cancellazione · {ref}',
    body: `Gentili Signore e Signori,

vi ringraziamo per la risposta alla nostra richiesta per conto di {name}.

La delega allegata, firmata da {name}, dimostra che agiamo per suo conto. Secondo l'art. 16 cpv. 5 OPDa, adottate misure adeguate per identificare la persona interessata. Se avete un dubbio concreto, vi preghiamo di indicarci quali informazioni vi servono, affinché possiamo inoltrare la vostra domanda a {name}. Se desiderate che {name} vi confermi direttamente la delega o l'indirizzo e-mail indicato nella nostra richiesta, vi preghiamo di rispondere a questa e-mail e ce ne occuperemo noi.

Vi preghiamo di mantenere il riferimento {ref} nella risposta.`,
  },
};

const chEn: GdprTexts = {
  ...en,
  renewed: `This is a renewed request. Data brokers regularly collect new data, and since our request of {previousDate} you may have obtained personal data about {name} again. This request concerns all personal data you hold today. Our objection of {previousDate} under Art. 30(2)(b) FADP remains in force.`,
  gdprAlso: `Insofar as your processing of the personal data of {name} relates to offering goods or services to people in the European Union or to monitoring their behaviour there, the General Data Protection Regulation (Regulation (EU) 2016/679) applies as well (Article 3(2) GDPR). This request is then also made under Articles 17, 19 and 21 GDPR.`,
  request: {
    subject: 'Erasure request under the Swiss Federal Act on Data Protection (FADP) · {ref}',
    body: `Dear {broker} privacy team,

We are writing on behalf of {name}, who has authorised us to exercise their data protection rights. The signed authorisation is attached to this e-mail.

{renewed}

On behalf of {name} we request that you:

1. stop all processing of personal data about {name}. {name} hereby expressly objects to any processing of these personal data, in particular for advertising (Art. 30(2)(b) FADP). Processing against this objection is unlawful unless justified under Art. 31 FADP;
2. erase all personal data you hold about them (see Art. 32(2)(c) FADP);
3. inform every recipient to whom you have disclosed their personal data of the erasure (see Art. 32(4) FADP);
4. confirm to us in writing once you have done so.

{gdprAlso}

To help you find their records, these are the details we can share:

{identifiers}

Please use these details only to handle this request and complete it within 30 days.

Please reply to this e-mail and keep the reference {ref} in the subject line. Replies reach us directly.`,
  },
  followup: {
    subject: en.followup.subject,
    body: `Dear {broker} privacy team,

On {date} we sent you a request on behalf of {name} to erase their personal data and to stop processing it for advertising (Art. 30(2)(b) and Art. 32(2)(c) FADP). The signed authorisation is attached again.

We have not received a final answer yet. Please complete the request and confirm it to us within 14 days. Otherwise {name} may contact the Federal Data Protection and Information Commissioner.

Please keep the reference {ref} in your reply.`,
  },
  identity: {
    subject: en.identity.subject,
    body: `Dear {broker} privacy team,

Thank you for your reply to our request on behalf of {name}.

The attached authorisation, signed by {name}, shows that we act on their behalf. Under Art. 16(5) DPO you take appropriate measures to identify the data subject. If you have a specific doubt, please tell us which information you need, so that we can pass your question on to {name}. If you want {name} to confirm our authorisation or the e-mail address in our request directly to you, please reply to this e-mail and we will arrange this.

Please keep the reference {ref} in your reply.`,
  },
};

export const chFadpTexts: Record<'de' | 'fr' | 'it' | 'en', GdprTexts> = { de: chDe, fr: chFr, it: chIt, en: chEn };
