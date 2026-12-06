import type { GdprTexts } from './gdpr.ts';
import { gdprTexts } from './gdpr.ts';

/**
 * Letters outside the GDPR: UK GDPR (same article numbers, ICO as regulator), the revised Swiss Federal Act on Data
 * Protection (FADP/DSG/LPD), the California Consumer Privacy Act and a generic request for residents without a
 * statutory erasure right.
 */

const en = gdprTexts.en;

export const ukGdprTexts: GdprTexts = {
  ...en,
  request: {
    subject: 'Erasure request under Article 17 UK GDPR · {ref}',
    body: en.request.body.replaceAll(' GDPR', ' UK GDPR'),
  },
  followup: {
    subject: en.followup.subject,
    body: en.followup.body
      .replaceAll(' GDPR', ' UK GDPR')
      .replace(
        'the competent supervisory authority (Article 77 UK GDPR)',
        "the Information Commissioner's Office (Article 77 UK GDPR)",
      ),
  },
  identity: { subject: en.identity.subject, body: en.identity.body.replaceAll(' GDPR', ' UK GDPR') },
};

export const ccpaTexts: GdprTexts = {
  ...en,
  dateLocale: 'en-US',
  request: {
    subject: 'Request to delete and to opt out of sale or sharing (CCPA) · {ref}',
    body: `Hello {broker} privacy team,

We are an authorized agent acting on behalf of {name}, a California resident. Their signed permission for us to act on their behalf is attached to this e-mail.

On behalf of {name} we request that you:

1. delete the personal information you have collected about them, and notify your service providers and contractors to do the same (Cal. Civ. Code § 1798.105);
2. stop selling or sharing their personal information (Cal. Civ. Code § 1798.120);
3. confirm to us in writing once you have done so.

To help you find their records, these are the details we can share:

{identifiers}

Please use these details only to process this request. Please confirm receipt within 10 business days and respond within 45 calendar days (Cal. Civ. Code § 1798.130 and Cal. Code Regs. tit. 11, § 7021).

Please reply to this e-mail and keep the reference {ref} in the subject line. Replies reach us directly.`,
  },
  followup: {
    subject: 'Reminder: deletion request of {date} · {ref}',
    body: `Hello {broker} privacy team,

On {date} we sent you a request on behalf of {name}, a California resident, to delete their personal information and to stop selling or sharing it. The signed permission is attached again.

The 45-day response period under Cal. Civ. Code § 1798.130 has passed and we have not received a final answer. Please complete the request and confirm it to us within 14 days.

Please keep the reference {ref} in your reply.`,
  },
  identity: {
    subject: 'Re: Deletion request · {ref}',
    body: `Hello {broker} privacy team,

Thank you for your reply to our request on behalf of {name}.

The attached signed permission shows that we are authorized to act on their behalf (Cal. Code Regs. tit. 11, § 7063). Please verify the request using the details we provided, which match the information you hold. If you need the consumer to verify their identity directly with you, please tell us exactly what you need and how, and we will pass it on.

Please keep the reference {ref} in your reply.`,
  },
  signature: `Kind regards

{agent}
Authorized agent for {name}`,
};

export const genericTexts: GdprTexts = {
  ...en,
  request: {
    subject: 'Request to delete personal data · {ref}',
    body: `Dear {broker} privacy team,

We are writing on behalf of {name}, who has authorised us to act for them in privacy matters. The signed authorisation is attached to this e-mail.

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

The attached signed authorisation shows that we act on their behalf, and the details in our request match the information you hold. Please go ahead with the deletion. If you need anything specific to verify the request, please tell us exactly what and why.

Please keep the reference {ref} in your reply.`,
  },
};

const chDe: GdprTexts = {
  ...gdprTexts.de,
  dateLocale: 'de-CH',
  request: {
    subject: 'Löschbegehren nach dem Datenschutzgesetz (DSG) · {ref}',
    body: `Sehr geehrte Damen und Herren

Wir schreiben Ihnen im Auftrag von {name}. {name} hat uns bevollmächtigt, die Datenschutzrechte gegenüber Ihrem Unternehmen wahrzunehmen. Die unterzeichnete Vollmacht liegt dieser E-Mail bei.

Im Namen von {name} verlangen wir, dass Sie

1. sämtliche Personendaten über {name} löschen (Art. 32 Abs. 2 Bst. c DSG),
2. die Bearbeitung dieser Daten für Werbezwecke einstellen. {name} widerspricht dieser Bearbeitung ausdrücklich (Art. 30 Abs. 2 Bst. b DSG),
3. die Löschung allen Empfängern mitteilen, denen Sie die Daten bekanntgegeben haben, und
4. uns die Erledigung schriftlich bestätigen.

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

Die beigefügte, von {name} unterzeichnete Vollmacht belegt, dass wir im Auftrag von {name} handeln, und die Angaben in unserem Begehren genügen, um die Daten zuzuordnen. Eine Ausweiskopie ist für die Löschung nicht erforderlich und widerspräche dem Grundsatz der Verhältnismässigkeit (Art. 6 Abs. 2 DSG). Bitte führen Sie die Löschung durch oder teilen Sie uns einen konkreten Zweifel mit.

Bitte behalten Sie die Referenz {ref} in Ihrer Antwort bei.`,
  },
  signature: `Freundliche Grüsse

{agent}
im Auftrag von {name}`,
};

const chFr: GdprTexts = {
  ...gdprTexts.fr,
  dateLocale: 'fr-CH',
  request: {
    subject: "Demande d'effacement selon la loi sur la protection des données (LPD) · {ref}",
    body: `Madame, Monsieur,

Nous vous écrivons au nom de {name}, qui nous a mandatés pour exercer ses droits en matière de protection des données. Le mandat signé est joint à ce courriel.

Au nom de {name}, nous vous demandons :

1. d'effacer toutes les données personnelles concernant {name} (art. 32, al. 2, let. c, LPD) ;
2. de cesser de traiter ces données à des fins publicitaires, {name} s'y opposant expressément (art. 30, al. 2, let. b, LPD) ;
3. d'informer de l'effacement tous les destinataires auxquels vous avez communiqué ces données ;
4. de nous confirmer par écrit l'exécution de cette demande.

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

Le mandat joint, signé par {name}, atteste que nous agissons en son nom, et les informations de notre demande suffisent à retrouver ses données. Une copie de pièce d'identité n'est pas nécessaire pour l'effacement et serait contraire au principe de proportionnalité (art. 6, al. 2, LPD). Nous vous prions de procéder à l'effacement ou de nous indiquer un doute précis.

Merci de conserver la référence {ref} dans votre réponse.`,
  },
};

const chIt: GdprTexts = {
  ...gdprTexts.it,
  dateLocale: 'it-CH',
  request: {
    subject: 'Richiesta di cancellazione secondo la legge sulla protezione dei dati (LPD) · {ref}',
    body: `Gentili Signore e Signori,

vi scriviamo per conto di {name}, che ci ha autorizzati a esercitare i propri diritti in materia di protezione dei dati. In allegato trovate la delega firmata.

Per conto di {name} vi chiediamo di:

1. cancellare tutti i dati personali che riguardano {name} (art. 32 cpv. 2 lett. c LPD);
2. cessare il trattamento di questi dati a scopi pubblicitari, al quale {name} si oppone espressamente (art. 30 cpv. 2 lett. b LPD);
3. comunicare la cancellazione a tutti i destinatari ai quali avete comunicato i dati;
4. confermarci per iscritto di aver dato seguito alla richiesta.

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

La delega allegata, firmata da {name}, dimostra che agiamo per suo conto, e le informazioni della richiesta sono sufficienti per individuare i dati. Una copia di un documento d'identità non è necessaria per la cancellazione e contrasterebbe con il principio di proporzionalità (art. 6 cpv. 2 LPD). Vi preghiamo di procedere alla cancellazione o di indicarci un dubbio concreto.

Vi preghiamo di mantenere il riferimento {ref} nella risposta.`,
  },
};

const chEn: GdprTexts = {
  ...en,
  request: {
    subject: 'Erasure request under the Swiss Federal Act on Data Protection (FADP) · {ref}',
    body: `Dear {broker} privacy team,

We are writing on behalf of {name}, who has authorised us to exercise their data protection rights. The signed authorisation is attached to this e-mail.

On behalf of {name} we request that you:

1. erase all personal data you hold about them (Art. 32(2)(c) FADP);
2. stop processing their personal data for advertising. {name} expressly objects to this processing (Art. 30(2)(b) FADP);
3. inform every recipient to whom you have disclosed their personal data of the erasure;
4. confirm to us in writing once you have done so.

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

The attached authorisation, signed by {name}, shows that we act on their behalf, and the details in our request are enough to find their records. A copy of an identity document is not needed for the erasure and would not be proportionate (Art. 6(2) FADP). Please go ahead with the erasure or tell us about a specific doubt.

Please keep the reference {ref} in your reply.`,
  },
};

export const chFadpTexts: Record<'de' | 'fr' | 'it' | 'en', GdprTexts> = { de: chDe, fr: chFr, it: chIt, en: chEn };
