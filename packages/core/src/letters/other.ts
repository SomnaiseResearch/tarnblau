import type { GdprTexts } from './gdpr.ts';
import { gdprTexts } from './gdpr.ts';

/**
 * Letters outside the GDPR, in the person's own voice like the GDPR letters: the UK GDPR (same article numbers plus
 * Article 12A, complaints to the controller first and then to the Information Commission), the revised Swiss Federal
 * Act on Data Protection (FADP/DSG/LPD), the California Consumer Privacy Act and a generic request for residents
 * without a statutory erasure right.
 */

const en = gdprTexts.en;

export const ukGdprTexts: GdprTexts = {
  ...en,
  gdprAlso: `Insofar as your processing of my personal data relates to offering goods or services to people in the European Union or to monitoring their behaviour there, the General Data Protection Regulation (Regulation (EU) 2016/679) applies as well (Article 3(2) GDPR). This request is then also made under Articles 17, 19 and 21 GDPR.`,
  renewed: `This is a renewed request. Data brokers regularly collect new data, and since my request of {previousDate} you may have obtained personal data about me again. This request concerns all personal data you hold about me today. My objection of {previousDate} under Article 21 UK GDPR remains in force.`,
  request: {
    subject: 'Erasure request under Article 17 UK GDPR · {ref}',
    body: `Dear {broker} privacy team,

I am exercising my rights under the UK General Data Protection Regulation (UK GDPR). I set up this request myself with {brand}, which transmits it to you unchanged in my name and receives your reply for me. My signed confirmation is attached to this e-mail.

{renewed}

I request that you:

1. erase all personal data you hold about me without undue delay (Article 17 UK GDPR);
2. stop using my personal data for direct marketing, including profiling. Please treat this as my objection under Article 21(2) and (3) UK GDPR and keep only what you need to honour it;
3. inform every recipient to whom you have disclosed my personal data of the erasure, and tell me who these recipients are (Article 19 UK GDPR);
4. confirm to me in writing once you have done so.

Where you have made my personal data public, please also take reasonable steps to inform other controllers that process it, including search engine providers, of this erasure request (Article 17(2) UK GDPR).

{gdprAlso}

To help you find my records, these are my details:

{identifiers}

Please use these details only to handle this request. Under Articles 12(3) and 12A UK GDPR you must respond without undue delay and in any event within one month of receiving this request.

Please reply to this e-mail and keep the reference {ref} in the subject line. Your reply reaches me through {brand}.`,
  },
  followup: {
    subject: en.followup.subject,
    body: `Dear {broker} privacy team,

On {date} I asked you, through {brand}, to erase my personal data and to stop using it for direct marketing (Articles 17 and 21 UK GDPR). My signed confirmation is attached again.

The applicable time period under Articles 12(3) and 12A UK GDPR has ended, and you have not given me notice of an extension under Article 12A(3). Please treat this message as my complaint to you under section 164A of the Data Protection Act 2018, acknowledge it within 30 days and complete my request. If the matter is not resolved, I may complain to the Information Commission under section 165 of the Data Protection Act 2018.

Please keep the reference {ref} in your reply.`,
  },
  identity: {
    subject: en.identity.subject,
    body: `Dear {broker} privacy team,

Thank you for your reply to my request.

The attached confirmation, signed by me, shows that this request comes from me and that {brand} transmits it in my name. Under Article 12(6) UK GDPR, a controller that has reasonable doubts concerning the identity of the natural person making the request may request the additional information necessary to confirm the identity of the data subject and may delay dealing with the request until the identity is confirmed. If you have such a doubt, please tell me what it is and which information you need; I will then answer you myself. If my details match more than one record, please tell me which additional detail you need to find the right one.

Please keep the reference {ref} in your reply.`,
  },
  formPushback: {
    subject: en.formPushback.subject,
    body: `Dear {broker} privacy team,

Thank you for your reply to my request of {date}, transmitted in my name through {brand}. My signed confirmation is attached again.

Under Article 12(2) UK GDPR, the controller must facilitate the exercise of data subject rights under Articles 15 to 22 UK GDPR. Data protection law sets no specific form requirement for an erasure request and does not require using a separate online form or creating an account. My request of {date} submitted by e-mail is valid, and the one-month period under Articles 12(3) and 12A UK GDPR runs from its receipt.

Please process my request of {date} and confirm completion in writing, keeping the reference {ref} in your reply.`,
  },
  clarificationReply: {
    subject: 'Re: Erasure request · {ref}',
    body: `Dear {broker} privacy team,

Thank you for your reply to my request transmitted through {brand}. My signed confirmation is attached again.

I am not a customer of your organisation and do not hold a customer, contract, order or account number. In line with data minimisation (Articles 5(1)(c) and 11(2) UK GDPR), I cannot provide additional optional details beyond those already submitted for this request:

{identifiers}

Please check all of your databases (including marketing, address-trading, public-directory and third-party sources) using these details, erase any personal data held about me, or confirm in writing that you hold no matching personal data. Please keep the reference {ref} in your reply.`,
  },
};

export const ccpaTexts: GdprTexts = {
  ...en,
  renewed: `This is a renewed request. Since my request of {previousDate} you may have collected personal information about me again. This request concerns all personal information you hold about me today. My request of {previousDate} to opt out of the sale and sharing of my personal information remains in effect.`,
  dateLocale: 'en-US',
  request: {
    subject: 'Request to delete and to opt out of sale or sharing (CCPA) · {ref}',
    body: `Hello {broker} privacy team,

I am a California resident and submit this request under the California Consumer Privacy Act (CCPA). I set up this request myself with {brand}, which transmits it to you unchanged in my name and receives your reply for me. My signed permission for this is attached to this e-mail (Cal. Code Regs. tit. 11, §§ 7026(j) and 7063(a)).

{renewed}

I request that you:

1. delete the personal information you have collected about me, direct your service providers and contractors to delete it and notify all third parties to whom you have sold or shared it to delete it (Cal. Civ. Code § 1798.105(c)(1); Cal. Code Regs. tit. 11, § 7022(b));
2. stop selling and sharing my personal information as soon as feasibly possible and no later than 15 business days after receiving this request, and notify the third parties that received it after this request (Cal. Civ. Code §§ 1798.120 and 1798.135(e); Cal. Code Regs. tit. 11, § 7026(f)). This opt-out request does not require verification (§§ 7026(d) and 7060(b));
3. confirm to me in writing once you have done so.

To help you find my records, these are my details:

{identifiers}

Please use these details only to process this request. Please confirm receipt of the deletion request within 10 business days and respond within 45 calendar days of receipt (Cal. Civ. Code § 1798.130(a)(2)(A); Cal. Code Regs. tit. 11, § 7021).

Please reply to this e-mail and keep the reference {ref} in the subject line. Your reply reaches me through {brand}.`,
  },
  followup: {
    subject: 'Reminder: deletion request of {date} · {ref}',
    body: `Hello {broker} privacy team,

On {date} I asked you, through {brand}, to delete my personal information and to stop selling or sharing it. My signed permission is attached again.

The 45-day period under Cal. Civ. Code § 1798.130(a)(2)(A) has passed and you have not notified me of an extension. The 15 business days for the opt-out under Cal. Code Regs. tit. 11, § 7026(f)(1) have passed as well. Please complete my request and confirm it to me within 14 days.

Please keep the reference {ref} in your reply.`,
  },
  identity: {
    subject: 'Re: Deletion request · {ref}',
    body: `Hello {broker} privacy team,

Thank you for your reply to my request.

The attached permission is signed by me (Cal. Code Regs. tit. 11, § 7063). My request to opt out of sale and sharing does not require verification (§§ 7026(d) and 7060(b)); please process it now. For my deletion request, if you need me to verify my identity or to confirm my permission directly with you (§ 7063(a)), please tell me how; I will then answer you myself.

Please keep the reference {ref} in your reply.`,
  },
  formPushback: {
    subject: 'Re: Deletion request · {ref}',
    body: `Hello {broker} privacy team,

Thank you for your reply to my request of {date}, transmitted in my name through {brand}. My signed permission is attached again.

Please process my request of {date} submitted by e-mail without requiring a separate account. In particular, my request to opt out of sale and sharing does not require verification and must be easy to execute (Cal. Code Regs. tit. 11, §§ 7026(a) and 7060(b)).

Please confirm completion in writing, keeping the reference {ref} in your reply.`,
  },
  infoReply: {
    subject: 'Re: Additional details for deletion request · {ref}',
    body: `Hello {broker} privacy team,

Thank you for your reply to my request transmitted through {brand}. My signed permission is attached again.

To help you locate and delete my personal information, here are the additional details requested:

{identifiers}

Please use these details only to process this request and confirm completion in writing, keeping the reference {ref} in your reply.`,
  },
  clarificationReply: {
    subject: 'Re: Deletion request · {ref}',
    body: `Hello {broker} privacy team,

Thank you for your reply to my request transmitted through {brand}. My signed permission is attached again.

I do not have a customer account, contract or order number with your organisation, and I cannot provide additional optional details beyond those already submitted for this request:

{identifiers}

Please search all of your records (including marketing, broker and third-party datasets) using these details, delete my personal information and honour my opt-out of sale and sharing, or confirm in writing that you hold no matching personal information. Please keep the reference {ref} in your reply.`,
  },
  signature: `Kind regards

{name}
sent through {brand} ({agent})`,
};

export const genericTexts: GdprTexts = {
  ...en,
  renewed: `This is a renewed request. Since my request of {previousDate} you may have collected personal data about me again. This request concerns all personal data you hold about me today.`,
  request: {
    subject: 'Request to delete personal data · {ref}',
    body: `Dear {broker} privacy team,

I am writing to ask you to delete my personal data. I set up this request myself with {brand}, which transmits it to you unchanged in my name and receives your reply for me. My signed confirmation is attached to this e-mail.

{renewed}

I ask you to:

1. delete the personal data you hold about me and remove any public listing;
2. stop selling, sharing or using my personal data for marketing;
3. confirm to me in writing once you have done so.

Where a privacy law applies to my data, please treat this as a request under that law.

To help you find my records, these are my details:

{identifiers}

Please use these details only to handle this request. Please reply to this e-mail and keep the reference {ref} in the subject line. Your reply reaches me through {brand}.`,
  },
  followup: {
    subject: 'Reminder: deletion request of {date} · {ref}',
    body: `Dear {broker} privacy team,

On {date} I asked you, through {brand}, to delete my personal data and to stop selling or sharing it. My signed confirmation is attached again. I have not received a final answer yet.

Please complete my request and confirm it to me within 14 days, keeping the reference {ref} in your reply.`,
  },
  identity: {
    subject: 'Re: Deletion request · {ref}',
    body: `Dear {broker} privacy team,

Thank you for your reply to my request.

The attached confirmation, signed by me, shows that this request comes from me and that {brand} transmits it in my name. Please go ahead with the deletion if you can match the details in my request to your records. If you need anything specific to verify the request, please tell me exactly what and why; I will then answer you myself.

Please keep the reference {ref} in your reply.`,
  },
  formPushback: {
    subject: 'Re: Deletion request · {ref}',
    body: `Dear {broker} privacy team,

Thank you for your reply to my request of {date}, transmitted in my name through {brand}. My signed confirmation is attached again.

Please process my deletion request of {date} directly from this e-mail without requiring a separate online form or creating an account.

Please confirm completion in writing, keeping the reference {ref} in your reply.`,
  },
  infoReply: {
    subject: 'Re: Additional details for deletion request · {ref}',
    body: `Dear {broker} privacy team,

Thank you for your reply to my request transmitted through {brand}. My signed confirmation is attached again.

To help you locate and delete my personal data, here are the additional details requested:

{identifiers}

Please use these details only to handle this request and confirm completion in writing, keeping the reference {ref} in your reply.`,
  },
  clarificationReply: {
    subject: 'Re: Deletion request · {ref}',
    body: `Dear {broker} privacy team,

Thank you for your reply to my request transmitted through {brand}. My signed confirmation is attached again.

I am not a customer of your organisation and do not hold a customer, contract or account number, and I cannot provide additional optional details beyond those already submitted for this request:

{identifiers}

Please search all of your records using these details, delete any personal data held about me, or confirm in writing that you hold no matching personal data. Please keep the reference {ref} in your reply.`,
  },
};

const chDe: GdprTexts = {
  ...gdprTexts.de,
  dateLocale: 'de-CH',
  gdprAlso: `Soweit die Bearbeitung meiner Personendaten im Zusammenhang damit steht, Personen in der Europäischen Union Waren oder Dienstleistungen anzubieten oder ihr Verhalten in der Union zu beobachten, gilt zusätzlich die Datenschutz-Grundverordnung (Verordnung (EU) 2016/679, Art. 3 Abs. 2 DSGVO). Mein Begehren stützt sich dann auch auf Art. 17, 19 und 21 DSGVO.`,
  renewed: `Dies ist ein erneutes Begehren. Datenhändler erheben regelmässig neue Daten, und seit meinem Begehren vom {previousDate} können Sie erneut Personendaten über mich erhalten haben. Dieses Begehren betrifft alle Personendaten, die Sie heute über mich bearbeiten. Mein Widerspruch vom {previousDate} nach Art. 30 Abs. 2 Bst. b DSG gilt fort.`,
  request: {
    subject: 'Löschbegehren nach dem Datenschutzgesetz (DSG) · {ref}',
    body: `Sehr geehrte Damen und Herren

hiermit mache ich meine Rechte nach dem Datenschutzgesetz (DSG) geltend. Dieses Begehren habe ich selbst bei {brand} eingerichtet; {brand} übermittelt es Ihnen unverändert in meinem Namen und nimmt Ihre Antwort für mich entgegen. Meine unterzeichnete Bestätigung liegt dieser E-Mail bei.

{renewed}

Ich verlange, dass Sie

1. jede Bearbeitung meiner Personendaten einstellen. Ich widerspreche hiermit ausdrücklich jeder Bearbeitung meiner Personendaten, insbesondere zu Werbezwecken (Art. 30 Abs. 2 Bst. b DSG). Eine Bearbeitung entgegen diesem Widerspruch ist widerrechtlich, soweit sie nicht nach Art. 31 DSG gerechtfertigt ist,
2. sämtliche Personendaten über mich löschen (vgl. Art. 32 Abs. 2 Bst. c DSG),
3. die Löschung allen Empfängern mitteilen, denen Sie meine Daten bekanntgegeben haben (vgl. Art. 32 Abs. 4 DSG), und
4. mir die Erledigung schriftlich bestätigen.

{gdprAlso}

Damit Sie meine Daten zuordnen können, teile ich Ihnen folgende Angaben mit:

{identifiers}

Bitte verwenden Sie diese Angaben ausschliesslich zur Bearbeitung dieses Begehrens und erledigen Sie es innert 30 Tagen.

Bitte antworten Sie auf diese E-Mail und behalten Sie die Referenz {ref} im Betreff bei. Ihre Antwort erreicht mich über {brand}.`,
  },
  followup: {
    subject: 'Erinnerung: Löschbegehren vom {date} · {ref}',
    body: `Sehr geehrte Damen und Herren

Am {date} habe ich Sie über {brand} aufgefordert, meine Personendaten zu löschen und nicht mehr für Werbezwecke zu bearbeiten (Art. 30 Abs. 2 Bst. b und Art. 32 Abs. 2 Bst. c DSG). Meine unterzeichnete Bestätigung liegt erneut bei.

Eine abschliessende Antwort liegt mir bisher nicht vor. Bitte erledigen Sie mein Begehren und bestätigen Sie mir dies innert 14 Tagen. Andernfalls kann ich mich an den Eidgenössischen Datenschutz- und Öffentlichkeitsbeauftragten wenden.

Bitte behalten Sie die Referenz {ref} in Ihrer Antwort bei.`,
  },
  identity: {
    subject: 'AW: Löschbegehren · {ref}',
    body: `Sehr geehrte Damen und Herren

Vielen Dank für Ihre Antwort auf mein Begehren.

Die beigefügte, von mir unterzeichnete Bestätigung belegt, dass dieses Begehren von mir stammt und {brand} es in meinem Namen übermittelt. Haben Sie Zweifel an meiner Identität, teilen Sie mir bitte mit, worin sie bestehen und welche Angaben Sie benötigen; ich antworte Ihnen dann selbst. Passen meine Angaben auf mehrere Datensätze, nennen Sie mir bitte die zusätzliche Angabe, die Sie zur richtigen Zuordnung benötigen.

Bitte behalten Sie die Referenz {ref} in Ihrer Antwort bei.`,
  },
  formPushback: {
    subject: 'AW: Löschbegehren · {ref}',
    body: `Sehr geehrte Damen und Herren

Vielen Dank für Ihre Antwort auf mein Begehren vom {date}, das {brand} in meinem Namen übermittelt hat. Meine unterzeichnete Bestätigung liegt erneut bei.

Das Datenschutzgesetz (DSG) schreibt für einen Widerspruch oder ein Löschbegehren (Art. 30 Abs. 2 Bst. b und Art. 32 Abs. 2 Bst. c DSG) keine bestimmte Form und insbesondere kein eigenes Online-Formular oder Benutzerkonto vor. Mein Begehren vom {date} per E-Mail ist wirksam gestellt.

Bitte erledigen Sie mein Begehren vom {date} und bestätigen Sie mir dies schriftlich unter Beibehaltung der Referenz {ref}.`,
  },
  infoReply: {
    subject: 'AW: Weitere Angaben zum Löschbegehren · {ref}',
    body: `Sehr geehrte Damen und Herren

Vielen Dank für Ihre Rückmeldung auf mein über {brand} übermitteltes Begehren. Meine unterzeichnete Bestätigung liegt erneut bei.

Damit Sie meine Daten eindeutig zuordnen und löschen können, teile ich Ihnen folgende weitere Angaben mit:

{identifiers}

Bitte verwenden Sie diese Angaben ausschliesslich zur Bearbeitung dieses Begehrens und bestätigen Sie mir die Erledigung unter Beibehaltung der Referenz {ref}.`,
  },
  clarificationReply: {
    subject: 'AW: Löschbegehren · {ref}',
    body: `Sehr geehrte Damen und Herren

Vielen Dank für Ihre Rückmeldung auf mein über {brand} übermitteltes Begehren. Meine unterzeichnete Bestätigung liegt erneut bei.

Ich stehe in keiner Kundenbeziehung zu Ihrem Unternehmen und verfüge daher über keine Kunden-, Vertrags- oder Kontonummer. Im Sinne der Verhältnismässigkeit (Art. 6 DSG) kann ich darüber hinaus keine zusätzlichen freiwilligen Angaben übermitteln. Bitte prüfen Sie Ihren gesamten Datenbestand anhand der bereits mitgeteilten Angaben:

{identifiers}

Bitte löschen Sie sämtliche zu meiner Person gespeicherten Personendaten oder bestätigen Sie mir schriftlich, dass keine Daten über mich vorliegen. Bitte behalten Sie die Referenz {ref} in Ihrer Antwort bei.`,
  },
  signature: `Freundliche Grüsse

{name}
übermittelt durch {brand} ({agent})`,
};

const chFr: GdprTexts = {
  ...gdprTexts.fr,
  dateLocale: 'fr-CH',
  gdprAlso: `Dans la mesure où le traitement de mes données personnelles est lié à l'offre de biens ou de services à des personnes se trouvant dans l'Union européenne ou au suivi de leur comportement au sein de l'Union, le règlement général sur la protection des données (règlement (UE) 2016/679) s'applique également (art. 3, par. 2, RGPD). Ma demande se fonde alors aussi sur les art. 17, 19 et 21 RGPD.`,
  renewed: `Il s'agit d'une demande renouvelée. Les courtiers en données collectent régulièrement de nouvelles données, et depuis ma demande du {previousDate}, vous avez pu obtenir de nouveau des données personnelles me concernant. La présente demande porte sur toutes les données personnelles me concernant que vous traitez aujourd'hui. Mon opposition du {previousDate} selon l'art. 30, al. 2, let. b, LPD reste valable.`,
  request: {
    subject: "Demande d'effacement selon la loi sur la protection des données (LPD) · {ref}",
    body: `Madame, Monsieur,

Par la présente, j'exerce mes droits au titre de la loi fédérale sur la protection des données (LPD). J'ai configuré cette demande auprès de {brand}, qui vous la transmet sans modification en mon nom et reçoit votre réponse pour moi. Ma confirmation signée est jointe à ce courriel.

{renewed}

Je vous demande :

1. de cesser tout traitement de mes données personnelles. Je m'oppose expressément par la présente à tout traitement de mes données personnelles, en particulier à des fins publicitaires (art. 30, al. 2, let. b, LPD). Un traitement contraire à cette opposition est illicite, sauf s'il est justifié au sens de l'art. 31 LPD ;
2. d'effacer toutes les données personnelles me concernant (cf. art. 32, al. 2, let. c, LPD) ;
3. d'informer de l'effacement tous les destinataires auxquels vous avez communiqué mes données (cf. art. 32, al. 4, LPD) ;
4. de me confirmer par écrit l'exécution de cette demande.

{gdprAlso}

Pour vous permettre de retrouver mes données, voici mes informations :

{identifiers}

Ces informations ne doivent servir qu'au traitement de la présente demande, que je vous prie de traiter dans un délai de 30 jours.

Merci de répondre à ce courriel en conservant la référence {ref} dans l'objet. Votre réponse me parvient par l'intermédiaire de {brand}.`,
  },
  followup: {
    subject: "Relance : demande d'effacement du {date} · {ref}",
    body: `Madame, Monsieur,

Le {date}, je vous ai demandé, par l'intermédiaire de {brand}, d'effacer mes données personnelles et de ne plus les traiter à des fins publicitaires (art. 30, al. 2, let. b, et art. 32, al. 2, let. c, LPD). Ma confirmation signée est de nouveau jointe.

Je n'ai pas encore reçu de réponse définitive. Je vous prie de traiter ma demande et de me le confirmer dans un délai de 14 jours. À défaut, je peux m'adresser au Préposé fédéral à la protection des données et à la transparence.

Merci de conserver la référence {ref} dans votre réponse.`,
  },
  identity: {
    subject: "RE : Demande d'effacement · {ref}",
    body: `Madame, Monsieur,

Je vous remercie de votre réponse à ma demande.

La confirmation jointe, que j'ai signée, atteste que cette demande émane de moi et que {brand} la transmet en mon nom. Si vous avez des doutes quant à mon identité, merci de m'indiquer en quoi ils consistent et de quelles informations vous avez besoin ; je vous répondrai alors moi-même. Si mes informations correspondent à plusieurs fiches, merci de m'indiquer quelle information supplémentaire vous permettrait d'identifier la bonne.

Merci de conserver la référence {ref} dans votre réponse.`,
  },
  formPushback: {
    subject: "RE : Demande d'effacement · {ref}",
    body: `Madame, Monsieur,

Je vous remercie de votre réponse à ma demande du {date}, transmise en mon nom par {brand}. Ma confirmation signée est de nouveau jointe.

La loi fédérale sur la protection des données (LPD) n'impose aucune forme particulière pour une opposition ou une demande d'effacement (art. 30, al. 2, let. b, et art. 32, al. 2, let. c, LPD) et n'exige ni formulaire en ligne distinct ni création de compte. Ma demande du {date} envoyée par courriel est valable.

Je vous prie de traiter ma demande du {date} et de me confirmer son exécution par écrit en conservant la référence {ref} dans votre réponse.`,
  },
  clarificationReply: {
    subject: "RE : Demande d'effacement · {ref}",
    body: `Madame, Monsieur,

Je vous remercie de votre réponse à ma demande transmise par l'intermédiaire de {brand}. Ma confirmation signée est de nouveau jointe.

Je n'entretiens aucune relation commerciale avec votre organisation et ne dispose d'aucun numéro de client, de contrat ou de compte. Conformément au principe de proportionnalité (art. 6 LPD), je ne peux pas fournir d'informations facultatives supplémentaires au-delà de celles déjà transmises :

{identifiers}

Merci de vérifier l'ensemble de vos bases de données à l'aide de ces éléments, d'effacer toute donnée personnelle me concernant ou de me confirmer par écrit que vous ne détenez aucune donnée à mon sujet, en conservant la référence {ref} dans votre réponse.`,
  },
  signature: `Veuillez agréer, Madame, Monsieur, l'expression de mes salutations distinguées.

{name}
transmis par {brand} ({agent})`,
};

const chIt: GdprTexts = {
  ...gdprTexts.it,
  dateLocale: 'it-CH',
  gdprAlso: `Nella misura in cui il trattamento dei miei dati personali è connesso all'offerta di beni o alla prestazione di servizi a persone che si trovano nell'Unione europea o al monitoraggio del loro comportamento all'interno dell'Unione, si applica anche il regolamento generale sulla protezione dei dati (regolamento (UE) 2016/679, art. 3 par. 2 GDPR). La mia richiesta si fonda quindi anche sugli artt. 17, 19 e 21 GDPR.`,
  renewed: `Si tratta di una richiesta rinnovata. I data broker raccolgono regolarmente nuovi dati e, dalla mia richiesta del {previousDate}, potreste aver ottenuto di nuovo dati personali che mi riguardano. La presente richiesta riguarda tutti i miei dati personali che trattate oggi. La mia opposizione del {previousDate} ai sensi dell'art. 30 cpv. 2 lett. b LPD resta valida.`,
  request: {
    subject: 'Richiesta di cancellazione secondo la legge sulla protezione dei dati (LPD) · {ref}',
    body: `Gentili Signore e Signori,

con la presente esercito i miei diritti ai sensi della legge federale sulla protezione dei dati (LPD). Ho configurato questa richiesta presso {brand}, che ve la trasmette senza modifiche a mio nome e riceve per me la vostra risposta. In allegato trovate la mia conferma firmata.

{renewed}

Vi chiedo di:

1. cessare qualsiasi trattamento dei miei dati personali. Mi oppongo espressamente con la presente a qualsiasi trattamento dei miei dati personali, in particolare a scopi pubblicitari (art. 30 cpv. 2 lett. b LPD). Un trattamento contrario a tale opposizione è illecito, salvo che sia giustificato ai sensi dell'art. 31 LPD;
2. cancellare tutti i dati personali che mi riguardano (cfr. art. 32 cpv. 2 lett. c LPD);
3. comunicare la cancellazione a tutti i destinatari ai quali avete comunicato i miei dati (cfr. art. 32 cpv. 4 LPD);
4. confermarmi per iscritto di aver dato seguito alla richiesta.

{gdprAlso}

Per consentirvi di individuare i miei dati, vi comunico le seguenti informazioni:

{identifiers}

Utilizzate queste informazioni esclusivamente per gestire la presente richiesta, che vi prego di evadere entro 30 giorni.

Vi prego di rispondere a questa e-mail mantenendo il riferimento {ref} nell'oggetto. La vostra risposta mi giunge tramite {brand}.`,
  },
  followup: {
    subject: 'Sollecito: richiesta di cancellazione del {date} · {ref}',
    body: `Gentili Signore e Signori,

il {date} vi ho chiesto, tramite {brand}, di cancellare i miei dati personali e di non trattarli più a scopi pubblicitari (art. 30 cpv. 2 lett. b e art. 32 cpv. 2 lett. c LPD). In allegato trovate di nuovo la mia conferma firmata.

Non ho ancora ricevuto una risposta definitiva. Vi prego di evadere la mia richiesta e di confermarmelo entro 14 giorni. In caso contrario posso rivolgermi all'Incaricato federale della protezione dei dati e della trasparenza.

Vi prego di mantenere il riferimento {ref} nella risposta.`,
  },
  identity: {
    subject: 'R: Richiesta di cancellazione · {ref}',
    body: `Gentili Signore e Signori,

grazie per la risposta alla mia richiesta.

La conferma allegata, da me firmata, attesta che la richiesta proviene da me e che {brand} la trasmette a mio nome. Se avete dubbi sulla mia identità, vi prego di indicarmi in che cosa consistono e quali informazioni vi servono; vi risponderò direttamente. Se i miei dati corrispondono a più registrazioni, vi prego di indicarmi quale dato aggiuntivo vi serve per individuare quella corretta.

Vi prego di mantenere il riferimento {ref} nella risposta.`,
  },
  formPushback: {
    subject: 'R: Richiesta di cancellazione · {ref}',
    body: `Gentili Signore e Signori,

grazie per la risposta alla mia richiesta del {date}, trasmessa a mio nome tramite {brand}. In allegato trovate di nuovo la mia conferma firmata.

La legge federale sulla protezione dei dati (LPD) non prescrive alcuna forma particolare per un'opposizione o una richiesta di cancellazione (art. 30 cpv. 2 lett. b e art. 32 cpv. 2 lett. c LPD) e non richiede un modulo online separato né la creazione di un account. La mia richiesta del {date} inviata tramite e-mail è valida.

Vi prego di evadere la mia richiesta del {date} e di confermarmi per iscritto l'esecuzione mantenendo il riferimento {ref} nella risposta.`,
  },
  clarificationReply: {
    subject: 'R: Richiesta di cancellazione · {ref}',
    body: `Gentili Signore e Signori,

grazie per la risposta alla mia richiesta trasmessa tramite {brand}. In allegato trovate di nuovo la mia conferma firmata.

Non ho alcun rapporto contrattuale con la vostra organizzazione e non dispongo di alcun codice cliente, numero di contratto o account. In conformità al principio di proporzionalità (art. 6 LPD), non posso fornire ulteriori dati facoltativi oltre a quelli già comunicati:

{identifiers}

Vi prego di verificare tutti i vostri archivi sulla base di questi dati, cancellare eventuali dati personali che mi riguardano o confermarmi per iscritto che non detenete alcun dato a mio nome, mantenendo il riferimento {ref} nella risposta.`,
  },
  signature: `Cordiali saluti,

{name}
trasmesso tramite {brand} ({agent})`,
};

const chEn: GdprTexts = {
  ...en,
  gdprAlso: `Insofar as your processing of my personal data relates to offering goods or services to people in the European Union or to monitoring their behaviour there, the General Data Protection Regulation (Regulation (EU) 2016/679) applies as well (Article 3(2) GDPR). This request is then also made under Articles 17, 19 and 21 GDPR.`,
  renewed: `This is a renewed request. Data brokers regularly collect new data, and since my request of {previousDate} you may have obtained personal data about me again. This request concerns all personal data you hold about me today. My objection of {previousDate} under Art. 30(2)(b) FADP remains in force.`,
  request: {
    subject: 'Erasure request under the Swiss Federal Act on Data Protection (FADP) · {ref}',
    body: `Dear {broker} privacy team,

I am exercising my rights under the Swiss Federal Act on Data Protection (FADP). I set up this request myself with {brand}, which transmits it to you unchanged in my name and receives your reply for me. My signed confirmation is attached to this e-mail.

{renewed}

I request that you:

1. stop all processing of my personal data. I hereby expressly object to any processing of my personal data, in particular for advertising (Art. 30(2)(b) FADP). Processing against this objection is unlawful unless justified under Art. 31 FADP;
2. erase all personal data you hold about me (see Art. 32(2)(c) FADP);
3. inform every recipient to whom you have disclosed my personal data of the erasure (see Art. 32(4) FADP);
4. confirm to me in writing once you have done so.

{gdprAlso}

To help you find my records, these are my details:

{identifiers}

Please use these details only to handle this request and complete it within 30 days.

Please reply to this e-mail and keep the reference {ref} in the subject line. Your reply reaches me through {brand}.`,
  },
  followup: {
    subject: en.followup.subject,
    body: `Dear {broker} privacy team,

On {date} I asked you, through {brand}, to erase my personal data and to stop processing it for advertising (Art. 30(2)(b) and Art. 32(2)(c) FADP). My signed confirmation is attached again.

I have not received a final answer yet. Please complete my request and confirm it to me within 14 days. Otherwise I may turn to the Federal Data Protection and Information Commissioner.

Please keep the reference {ref} in your reply.`,
  },
  identity: {
    subject: en.identity.subject,
    body: `Dear {broker} privacy team,

Thank you for your reply to my request.

The attached confirmation, signed by me, shows that this request comes from me and that {brand} transmits it in my name. If you have doubts about my identity, please tell me what they are and which information you need; I will then answer you myself. If my details match more than one record, please tell me which additional detail you need to find the right one.

Please keep the reference {ref} in your reply.`,
  },
  formPushback: {
    subject: en.formPushback.subject,
    body: `Dear {broker} privacy team,

Thank you for your reply to my request of {date}, transmitted in my name through {brand}. My signed confirmation is attached again.

The Swiss Federal Act on Data Protection (FADP) sets no specific form requirement for an objection or erasure request (Art. 30(2)(b) and Art. 32(2)(c) FADP) and does not require using a separate online form or creating an account. My request of {date} submitted by e-mail is valid.

Please process my request of {date} and confirm completion in writing, keeping the reference {ref} in your reply.`,
  },
  clarificationReply: {
    subject: 'Re: Erasure request · {ref}',
    body: `Dear {broker} privacy team,

Thank you for your reply to my request transmitted through {brand}. My signed confirmation is attached again.

I am not a customer of your organisation and do not hold a customer, contract or account number. In line with proportionality (Art. 6 FADP), I cannot provide additional optional details beyond those already submitted for this request:

{identifiers}

Please check all of your databases using these details, erase any personal data held about me, or confirm in writing that you hold no matching personal data. Please keep the reference {ref} in your reply.`,
  },
};

export const chFadpTexts: Record<'de' | 'fr' | 'it' | 'en', GdprTexts> = { de: chDe, fr: chFr, it: chIt, en: chEn };
