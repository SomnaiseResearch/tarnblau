import type { LetterContext, LetterLanguage } from './types.ts';

/**
 * GDPR request letters in the person's own voice: the request is their declaration, which the service transmits
 * unchanged in their name and whose replies it receives for them. Each language follows the official terminology of
 * the regulation in that language (DSGVO, RGPD, AVG, RODO). Placeholders: {name}, {broker}, {ref}, {date},
 * {identifiers}, {brand}, {agent}. The texts use no form that depends on the person's gender (no gendered
 * participles in French, Italian or Spanish, no first-person past tense in Polish), so that no gender is stored.
 */
export interface GdprTexts {
  labels: Record<string, string>;
  request: { subject: string; body: string };
  followup: { subject: string; body: string };
  identity: { subject: string; body: string };
  formPushback: { subject: string; body: string };
  infoReply: { subject: string; body: string };
  clarificationReply: { subject: string; body: string };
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
    renewed: `This is a renewed request. Data brokers regularly collect new data, and since my request of {previousDate} you may have obtained personal data about me again. This request concerns all personal data you hold about me today. My objection of {previousDate} under Article 21 GDPR remains in force.`,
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

I am exercising my rights under the General Data Protection Regulation (GDPR). I set up this request myself with {brand}, which transmits it to you unchanged in my name and receives your reply for me. My signed confirmation is attached to this e-mail.

{renewed}

I request that you:

1. erase all personal data you hold about me without undue delay (Article 17 GDPR);
2. stop using my personal data for direct marketing, including profiling. Please treat this as my objection under Article 21(2) and (3) GDPR and keep only what you need to honour it;
3. inform every recipient to whom you have disclosed my personal data of the erasure, and tell me who these recipients are (Article 19 GDPR);
4. confirm to me in writing once you have done so.

Where you have made my personal data public, please also take reasonable steps to inform other controllers that process it, including search engine providers, of this erasure request (Article 17(2) GDPR).

To help you find my records, these are my details:

{identifiers}

Please use these details only to handle this request. Under Article 12(3) GDPR you must respond without undue delay and in any event within one month of receiving it.

Please reply to this e-mail and keep the reference {ref} in the subject line. Your reply reaches me through {brand}.`,
    },
    followup: {
      subject: 'Reminder: erasure request of {date} · {ref}',
      body: `Dear {broker} privacy team,

On {date} I asked you, through {brand}, to erase my personal data and to stop using it for direct marketing (Articles 17 and 21 GDPR). My signed confirmation is attached again.

The one-month period under Article 12(3) GDPR has ended. You have not informed me of an extension with reasons (Article 12(3), second and third sentences, GDPR) or of the reasons for not taking action (Article 12(4) GDPR), and I have not received a final answer. Please complete my request and confirm it to me within 14 days.

Otherwise I may lodge a complaint with the competent supervisory authority (Article 77 GDPR).

Please keep the reference {ref} in your reply.`,
    },
    identity: {
      subject: 'Re: Erasure request · {ref}',
      body: `Dear {broker} privacy team,

Thank you for your reply to my request.

The attached confirmation, signed by me, shows that this request comes from me and that {brand} transmits it in my name. Under Article 12(6) GDPR, a controller that has reasonable doubts concerning the identity of the natural person making the request may request the additional information necessary to confirm the identity of the data subject. If you have such a doubt, please tell me what it is and which information you need; I will then answer you myself. If my details match more than one record, please tell me which additional detail you need to find the right one.

Please keep the reference {ref} in your reply.`,
    },
    formPushback: {
      subject: 'Re: Erasure request · {ref}',
      body: `Dear {broker} privacy team,

Thank you for your reply to my request of {date}, transmitted in my name through {brand}. My signed confirmation is attached again.

Under Article 12(2) GDPR, the controller must facilitate the exercise of data subject rights under Articles 15 to 22 GDPR. Data protection law sets no specific form requirement for an erasure request and does not require using a separate online form or creating an account. My request of {date} submitted by e-mail is valid, and the one-month period under Article 12(3) GDPR runs from its receipt.

Please process my request of {date} and confirm completion in writing, keeping the reference {ref} in your reply.`,
    },
    infoReply: {
      subject: 'Re: Additional details for erasure request · {ref}',
      body: `Dear {broker} privacy team,

Thank you for your reply to my request transmitted through {brand}. My signed confirmation is attached again.

To help you locate and erase my records, here are the additional details requested:

{identifiers}

Please use these details only to handle this request and confirm completion in writing, keeping the reference {ref} in your reply.`,
    },
    clarificationReply: {
      subject: 'Re: Erasure request · {ref}',
      body: `Dear {broker} privacy team,

Thank you for your reply to my request transmitted through {brand}. My signed confirmation is attached again.

I am not a customer of your organisation and do not hold a customer, contract, order or account number. In line with data minimisation (Articles 5(1)(c) and 11(2) GDPR), I cannot provide additional optional details beyond those already submitted for this request:

{identifiers}

Please check all of your databases (including marketing, address-trading, public-directory and third-party sources) using these details, erase any personal data held about me, or confirm in writing that you hold no matching personal data. Please keep the reference {ref} in your reply.`,
    },
    signature: `Kind regards

{name}
sent through {brand} ({agent})`,
  },
  de: {
    renewed: `Dies ist ein erneuter Antrag. Datenhändler erheben regelmäßig neue Daten, und seit meinem Antrag vom {previousDate} können Sie erneut Daten über mich erhalten haben. Dieser Antrag betrifft alle Daten, die Sie heute über mich verarbeiten. Mein Widerspruch nach Art. 21 DSGVO vom {previousDate} gilt fort.`,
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

hiermit mache ich meine Rechte nach der Datenschutz-Grundverordnung (DSGVO) geltend. Diesen Antrag habe ich selbst bei {brand} eingerichtet; {brand} übermittelt ihn Ihnen unverändert in meinem Namen und nimmt Ihre Antwort für mich entgegen. Meine unterschriebene Bestätigung finden Sie im Anhang.

{renewed}

Ich fordere Sie auf,

1. alle personenbezogenen Daten zu meiner Person unverzüglich zu löschen (Art. 17 DSGVO),
2. die Verarbeitung meiner Daten für Zwecke der Direktwerbung einschließlich Profiling einzustellen. Bitte behandeln Sie dieses Schreiben als meinen Widerspruch nach Art. 21 Abs. 2 und 3 DSGVO und speichern Sie nur, was zur Beachtung des Widerspruchs erforderlich ist,
3. alle Empfänger, denen Sie meine Daten offengelegt haben, über die Löschung zu unterrichten und mir diese Empfänger zu nennen (Art. 19 DSGVO),
4. mir die Erledigung schriftlich zu bestätigen.

Soweit Sie meine Daten öffentlich gemacht haben, informieren Sie bitte auch andere Verantwortliche, die sie verarbeiten, einschließlich Suchmaschinenbetreibern, mit angemessenen Maßnahmen über dieses Löschverlangen (Art. 17 Abs. 2 DSGVO).

Damit Sie meine Daten zuordnen können, teile ich Ihnen folgende Angaben mit:

{identifiers}

Bitte verwenden Sie diese Angaben ausschließlich zur Bearbeitung dieses Antrags. Nach Art. 12 Abs. 3 DSGVO haben Sie unverzüglich, spätestens aber innerhalb eines Monats nach Eingang zu antworten.

Bitte antworten Sie auf diese E-Mail und behalten Sie die Referenz {ref} im Betreff bei. Ihre Antwort erreicht mich über {brand}.`,
    },
    followup: {
      subject: 'Erinnerung: Löschantrag vom {date} · {ref}',
      body: `Sehr geehrte Damen und Herren,

am {date} habe ich Sie über {brand} aufgefordert, meine personenbezogenen Daten zu löschen und nicht mehr für Direktwerbung zu verwenden (Art. 17 und 21 DSGVO). Meine unterschriebene Bestätigung liegt erneut bei.

Die Monatsfrist nach Art. 12 Abs. 3 DSGVO ist abgelaufen. Sie haben mir weder eine Fristverlängerung mit Gründen mitgeteilt (Art. 12 Abs. 3 Satz 2 und 3 DSGVO) noch die Gründe genannt, aus denen Sie nicht tätig werden (Art. 12 Abs. 4 DSGVO), und eine abschließende Antwort liegt mir nicht vor. Bitte erledigen Sie meinen Antrag und bestätigen Sie mir dies innerhalb von 14 Tagen.

Andernfalls kann ich mich bei der zuständigen Aufsichtsbehörde beschweren (Art. 77 DSGVO).

Bitte behalten Sie die Referenz {ref} in Ihrer Antwort bei.`,
    },
    identity: {
      subject: 'AW: Löschantrag · {ref}',
      body: `Sehr geehrte Damen und Herren,

vielen Dank für Ihre Antwort auf meinen Antrag.

Die beigefügte, von mir unterschriebene Bestätigung belegt, dass dieser Antrag von mir stammt und {brand} ihn in meinem Namen übermittelt. Nach Art. 12 Abs. 6 DSGVO kann der Verantwortliche bei begründeten Zweifeln an der Identität der natürlichen Person, die den Antrag stellt, zusätzliche Informationen anfordern, die zur Bestätigung der Identität der betroffenen Person erforderlich sind. Haben Sie einen solchen Zweifel, teilen Sie mir bitte mit, worin er besteht und welche Angaben Sie benötigen; ich antworte Ihnen dann selbst. Passen meine Angaben auf mehrere Datensätze, nennen Sie mir bitte die zusätzliche Angabe, die Sie zur richtigen Zuordnung benötigen.

Bitte behalten Sie die Referenz {ref} in Ihrer Antwort bei.`,
    },
    formPushback: {
      subject: 'AW: Löschantrag · {ref}',
      body: `Sehr geehrte Damen und Herren,

vielen Dank für Ihre Antwort auf meinen Antrag vom {date}, den {brand} in meinem Namen übermittelt hat. Meine unterschriebene Bestätigung liegt erneut bei.

Nach Art. 12 Abs. 2 DSGVO erleichtert der Verantwortliche der betroffenen Person die Ausübung ihrer Rechte gemäß den Artikeln 15 bis 22 DSGVO. Das Datenschutzrecht schreibt für einen Löschantrag keine bestimmte Form und insbesondere kein eigenes Online-Formular oder Benutzerkonto vor. Mein Antrag vom {date} per E-Mail ist wirksam gestellt, und die Monatsfrist nach Art. 12 Abs. 3 DSGVO läuft seit seinem Eingang.

Bitte bearbeiten Sie meinen Antrag vom {date} und bestätigen Sie mir die Erledigung unter Beibehaltung der Referenz {ref}.`,
    },
    infoReply: {
      subject: 'AW: Weitere Angaben zum Löschantrag · {ref}',
      body: `Sehr geehrte Damen und Herren,

vielen Dank für Ihre Rückmeldung auf meinen über {brand} übermittelten Antrag. Meine unterschriebene Bestätigung liegt erneut bei.

Damit Sie meine Daten eindeutig zuordnen und löschen können, teile ich Ihnen folgende weitere Angaben mit:

{identifiers}

Bitte verwenden Sie diese Angaben ausschließlich zur Bearbeitung dieses Antrags und bestätigen Sie mir die Erledigung unter Beibehaltung der Referenz {ref}.`,
    },
    clarificationReply: {
      subject: 'AW: Löschantrag · {ref}',
      body: `Sehr geehrte Damen und Herren,

vielen Dank für Ihre Rückmeldung auf meinen über {brand} übermittelten Antrag. Meine unterschriebene Bestätigung liegt erneut bei.

Ich stehe in keiner Kundenbeziehung zu Ihrem Unternehmen und verfüge daher über keine Kunden-, Vertrags-, Auftrags- oder Kontonummer. Im Sinne der Datenminimierung (Art. 5 Abs. 1 lit. c und Art. 11 Abs. 2 DSGVO) liegen mir darüber hinaus keine weiteren Angaben vor beziehungsweise möchte ich keine zusätzlichen freiwilligen Daten übermitteln. Bitte prüfen Sie Ihren gesamten Datenbestand (einschließlich Adresshandel, Marketing-Datenbanken, öffentlicher Verzeichnisse und Drittquellen) anhand der bereits mitgeteilten Angaben:

{identifiers}

Bitte löschen Sie sämtliche zu meiner Person gespeicherten Daten oder bestätigen Sie mir schriftlich, dass keine personenbezogenen Daten zu meiner Person vorliegen. Bitte behalten Sie die Referenz {ref} in Ihrer Antwort bei.`,
    },
    signature: `Mit freundlichen Grüßen

{name}
übermittelt durch {brand} ({agent})`,
  },
  fr: {
    renewed: `Il s'agit d'une demande renouvelée. Les courtiers en données collectent régulièrement de nouvelles données, et depuis ma demande du {previousDate}, vous avez pu obtenir de nouveau des données personnelles me concernant. La présente demande porte sur toutes les données personnelles me concernant que vous détenez aujourd'hui. Mon opposition du {previousDate} fondée sur l'article 21 du RGPD reste en vigueur.`,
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

Par la présente, j'exerce mes droits au titre du règlement général sur la protection des données (RGPD). J'ai configuré cette demande auprès de {brand}, qui vous la transmet sans modification en mon nom et reçoit votre réponse pour moi. Ma confirmation signée est jointe à ce courriel.

{renewed}

Je vous demande :

1. d'effacer dans les meilleurs délais toutes les données personnelles que vous détenez à mon sujet (article 17 du RGPD) ;
2. de cesser de traiter mes données à des fins de prospection, y compris le profilage. Veuillez considérer la présente comme mon opposition au titre de l'article 21, paragraphes 2 et 3, du RGPD et ne conserver que les informations nécessaires au respect de cette opposition ;
3. d'informer de l'effacement chaque destinataire auquel vous avez communiqué mes données et de m'indiquer qui sont ces destinataires (article 19 du RGPD) ;
4. de me confirmer par écrit l'exécution de cette demande.

Si vous avez rendu publiques mes données personnelles, merci de prendre également des mesures raisonnables pour informer de la présente demande d'effacement les autres responsables du traitement qui les traitent, y compris les fournisseurs de moteurs de recherche (article 17, paragraphe 2, du RGPD).

Pour vous permettre de retrouver mes données, voici mes informations :

{identifiers}

Ces informations ne doivent servir qu'au traitement de la présente demande. Conformément à l'article 12, paragraphe 3, du RGPD, vous devez y répondre dans les meilleurs délais et en tout état de cause dans un délai d'un mois à compter de sa réception.

Merci de répondre à ce courriel en conservant la référence {ref} dans l'objet. Votre réponse me parvient par l'intermédiaire de {brand}.`,
    },
    followup: {
      subject: "Relance : demande d'effacement du {date} · {ref}",
      body: `Madame, Monsieur,

Le {date}, je vous ai demandé, par l'intermédiaire de {brand}, d'effacer mes données personnelles et de cesser de les utiliser à des fins de prospection (articles 17 et 21 du RGPD). Ma confirmation signée est de nouveau jointe.

Le délai d'un mois prévu à l'article 12, paragraphe 3, du RGPD a expiré. Vous ne m'avez fait part ni d'une prolongation motivée (article 12, paragraphe 3, deuxième et troisième phrases, du RGPD) ni des motifs pour lesquels vous ne donnez pas suite à ma demande (article 12, paragraphe 4, du RGPD), et je n'ai pas reçu de réponse définitive. Je vous prie de traiter ma demande et de me le confirmer dans un délai de 14 jours.

À défaut, je peux introduire une réclamation auprès de l'autorité de contrôle compétente (article 77 du RGPD).

Merci de conserver la référence {ref} dans votre réponse.`,
    },
    identity: {
      subject: "RE : Demande d'effacement · {ref}",
      body: `Madame, Monsieur,

Je vous remercie de votre réponse à ma demande.

La confirmation jointe, que j'ai signée, atteste que cette demande émane de moi et que {brand} la transmet en mon nom. Conformément à l'article 12, paragraphe 6, du RGPD, lorsque le responsable du traitement a des doutes raisonnables quant à l'identité de la personne physique présentant la demande, il peut demander que lui soient fournies des informations supplémentaires nécessaires pour confirmer l'identité de la personne concernée. Si vous avez un tel doute, merci de m'indiquer en quoi il consiste et de quelles informations vous avez besoin ; je vous répondrai alors moi-même. Si mes informations correspondent à plusieurs fiches, merci de m'indiquer quelle information supplémentaire vous permettrait d'identifier la bonne.

Merci de conserver la référence {ref} dans votre réponse.`,
    },
    formPushback: {
      subject: "RE : Demande d'effacement · {ref}",
      body: `Madame, Monsieur,

Je vous remercie de votre réponse à ma demande du {date}, transmise en mon nom par {brand}. Ma confirmation signée est de nouveau jointe.

Conformément à l'article 12, paragraphe 2, du RGPD, le responsable du traitement facilite l'exercice des droits conférés à la personne concernée au titre des articles 15 à 22 du RGPD. Le droit de la protection des données n'impose aucune forme particulière et n'exige ni l'utilisation d'un formulaire en ligne distinct ni la création d'un compte. Ma demande du {date} adressée par courriel est valable et le délai d'un mois prévu à l'article 12, paragraphe 3, du RGPD court depuis sa réception.

Je vous prie de traiter ma demande du {date} et de me confirmer son exécution en conservant la référence {ref} dans votre réponse.`,
    },
    infoReply: {
      subject: "RE : Informations complémentaires pour la demande d'effacement · {ref}",
      body: `Madame, Monsieur,

Je vous remercie de votre réponse à ma demande transmise par l'intermédiaire de {brand}. Ma confirmation signée est de nouveau jointe.

Pour vous permettre de retrouver et d'effacer mes données, voici les informations complémentaires demandées :

{identifiers}

Ces informations ne doivent servir qu'au traitement de la présente demande. Merci de me confirmer son exécution en conservant la référence {ref} dans votre réponse.`,
    },
    clarificationReply: {
      subject: "RE : Demande d'effacement · {ref}",
      body: `Madame, Monsieur,

Je vous remercie de votre réponse à ma demande transmise par l'intermédiaire de {brand}. Ma confirmation signée est de nouveau jointe.

Je n'entretiens aucune relation commerciale avec votre organisation et ne dispose d'aucun numéro de client, de contrat, de commande ou de compte. Conformément au principe de minimisation des données (article 5, paragraphe 1, point c, et article 11, paragraphe 2, du RGPD), je ne peux pas fournir d'autres informations facultatives que celles déjà transmises :

{identifiers}

Merci de vérifier l'ensemble de vos bases de données (y compris prospection, courtage d'adresses et sources tierces) à l'aide de ces éléments, d'effacer toute donnée personnelle me concernant ou de me confirmer par écrit que vous ne détenez aucune donnée à mon sujet, en conservant la référence {ref} dans votre réponse.`,
    },
    signature: `Veuillez agréer, Madame, Monsieur, l'expression de mes salutations distinguées.

{name}
transmis par {brand} ({agent})`,
  },
  es: {
    renewed: `Se trata de una solicitud renovada. Los intermediarios de datos recopilan datos nuevos con regularidad y, desde mi solicitud del {previousDate}, es posible que hayan vuelto a obtener datos personales sobre mí. Esta solicitud se refiere a todos los datos personales sobre mí que tratan hoy. Mi oposición del {previousDate} conforme al artículo 21 del RGPD sigue vigente.`,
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

Por la presente ejerzo mis derechos conforme al Reglamento General de Protección de Datos (RGPD). He configurado esta solicitud en {brand}, que se la transmite sin modificaciones en mi nombre y recibe su respuesta por mí. Adjunto mi confirmación firmada.

{renewed}

Les solicito que:

1. supriman sin dilación indebida todos los datos personales que conserven sobre mí (artículo 17 del RGPD);
2. dejen de tratar mis datos con fines de mercadotecnia directa, incluida la elaboración de perfiles. Consideren esta comunicación como mi oposición conforme al artículo 21, apartados 2 y 3, del RGPD y conserven únicamente lo necesario para respetarla;
3. comuniquen la supresión a cada destinatario al que hayan comunicado mis datos y me indiquen quiénes son esos destinatarios (artículo 19 del RGPD);
4. me confirmen por escrito que han atendido esta solicitud.

Si han hecho públicos mis datos personales, adopten también medidas razonables para informar de esta solicitud de supresión a los demás responsables que los traten, incluidos los proveedores de motores de búsqueda (artículo 17, apartado 2, del RGPD).

Para que puedan localizar mis datos, les facilito la siguiente información:

{identifiers}

Utilicen estos datos únicamente para tramitar esta solicitud. Conforme al artículo 12, apartado 3, del RGPD, deben responder sin dilación indebida y, en cualquier caso, en el plazo de un mes a partir de su recepción.

Respondan a este correo manteniendo la referencia {ref} en el asunto. Su respuesta me llegará a través de {brand}.`,
    },
    followup: {
      subject: 'Recordatorio: solicitud de supresión del {date} · {ref}',
      body: `Estimados señores:

El {date} les solicité, a través de {brand}, que suprimieran mis datos personales y dejaran de utilizarlos con fines de mercadotecnia directa (artículos 17 y 21 del RGPD). Adjunto de nuevo mi confirmación firmada.

El plazo de un mes del artículo 12, apartado 3, del RGPD ha vencido. No me han informado de ninguna prórroga indicando los motivos de la dilación (artículo 12, apartado 3, del RGPD) ni de las razones de su no actuación (artículo 12, apartado 4, del RGPD), y no he recibido una respuesta definitiva. Les ruego que atiendan mi solicitud y me lo confirmen en un plazo de 14 días.

En caso contrario, podré presentar una reclamación ante la autoridad de control competente (artículo 77 del RGPD).

Mantengan la referencia {ref} en su respuesta.`,
    },
    identity: {
      subject: 'RE: Solicitud de supresión · {ref}',
      body: `Estimados señores:

Les agradezco su respuesta a mi solicitud.

La confirmación adjunta, firmada por mí, acredita que esta solicitud procede de mí y que {brand} la transmite en mi nombre. Según el artículo 12, apartado 6, del RGPD, cuando el responsable del tratamiento tenga dudas razonables en relación con la identidad de la persona física que cursa la solicitud, podrá solicitar que se facilite la información adicional necesaria para confirmar la identidad del interesado. Si tienen una duda de este tipo, indíquenme en qué consiste y qué información necesitan; les responderé directamente. Si mis datos coinciden con más de un registro, indíquenme qué dato adicional necesitan para identificar el correcto.

Mantengan la referencia {ref} en su respuesta.`,
    },
    formPushback: {
      subject: 'RE: Solicitud de supresión · {ref}',
      body: `Estimados señores:

Les agradezco su respuesta a mi solicitud del {date}, transmitida en mi nombre a través de {brand}. Adjunto de nuevo mi confirmación firmada.

Conforme al artículo 12, apartado 2, del RGPD, el responsable del tratamiento facilitará al interesado el ejercicio de sus derechos en virtud de los artículos 15 a 22 del RGPD. La normativa de protección de datos no exige una forma específica ni obliga a utilizar un formulario en línea independiente o a crear una cuenta. Mi solicitud del {date} enviada por correo electrónico es válida y el plazo de un mes del artículo 12, apartado 3, del RGPD corre desde su recepción.

Les ruego que tramiten mi solicitud del {date} y me confirmen su cumplimiento manteniendo la referencia {ref} en su respuesta.`,
    },
    infoReply: {
      subject: 'RE: Datos adicionales para la solicitud de supresión · {ref}',
      body: `Estimados señores:

Les agradezco su respuesta a mi solicitud transmitida a través de {brand}. Adjunto de nuevo mi confirmación firmada.

Para que puedan localizar y suprimir mis datos, les facilito la siguiente información adicional:

{identifiers}

Utilicen estos datos únicamente para tramitar esta solicitud y confírmenme su cumplimiento manteniendo la referencia {ref} en su respuesta.`,
    },
    clarificationReply: {
      subject: 'RE: Solicitud de supresión · {ref}',
      body: `Estimados señores:

Les agradezco su respuesta a mi solicitud transmitida a través de {brand}. Adjunto de nuevo mi confirmación firmada.

No mantengo ninguna relación comercial con su entidad y no dispongo de ningún número de cliente, contrato, pedido o cuenta. Conforme al principio de minimización de datos (artículo 5, apartado 1, letra c, y artículo 11, apartado 2, del RGPD), no puedo aportar datos opcionales adicionales más allá de los ya facilitados:

{identifiers}

Les ruego que revisen todas sus bases de datos (incluidas listas comerciales, directorios públicos y fuentes de terceros) con estos datos, supriman cualquier dato personal sobre mí o me confirmen por escrito que no conservan ningún dato personal sobre mí, manteniendo la referencia {ref} en su respuesta.`,
    },
    signature: `Atentamente,

{name}
enviado a través de {brand} ({agent})`,
  },
  it: {
    renewed: `Si tratta di una richiesta rinnovata. I data broker raccolgono regolarmente nuovi dati e, dalla mia richiesta del {previousDate}, potreste aver ottenuto di nuovo dati personali che mi riguardano. La presente richiesta riguarda tutti i miei dati personali che trattate oggi. La mia opposizione del {previousDate} ai sensi dell'articolo 21 del GDPR resta valida.`,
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

con la presente esercito i miei diritti ai sensi del regolamento generale sulla protezione dei dati (GDPR). Ho configurato questa richiesta presso {brand}, che ve la trasmette senza modifiche a mio nome e riceve per me la vostra risposta. In allegato trovate la mia conferma firmata.

{renewed}

Vi chiedo di:

1. cancellare senza ingiustificato ritardo tutti i dati personali che mi riguardano (articolo 17 del GDPR);
2. cessare il trattamento dei miei dati per finalità di marketing diretto, compresa la profilazione. Vi prego di considerare la presente come la mia opposizione ai sensi dell'articolo 21, paragrafi 2 e 3, del GDPR e di conservare soltanto quanto necessario per rispettarla;
3. comunicare la cancellazione a ciascun destinatario cui avete comunicato i miei dati e indicarmi tali destinatari (articolo 19 del GDPR);
4. confermarmi per iscritto di aver dato seguito alla richiesta.

Se avete reso pubblici i miei dati personali, vi prego di adottare anche misure ragionevoli per informare della presente richiesta di cancellazione gli altri titolari del trattamento che li trattano, compresi i fornitori di motori di ricerca (articolo 17, paragrafo 2, del GDPR).

Per consentirvi di individuare i miei dati, vi comunico le seguenti informazioni:

{identifiers}

Utilizzate queste informazioni esclusivamente per gestire la presente richiesta. Ai sensi dell'articolo 12, paragrafo 3, del GDPR, siete tenuti a rispondere senza ingiustificato ritardo e comunque al più tardi entro un mese dal ricevimento.

Vi prego di rispondere a questa e-mail mantenendo il riferimento {ref} nell'oggetto. La vostra risposta mi giunge tramite {brand}.`,
    },
    followup: {
      subject: 'Sollecito: richiesta di cancellazione del {date} · {ref}',
      body: `Gentili Signore e Signori,

il {date} vi ho chiesto, tramite {brand}, di cancellare i miei dati personali e di non utilizzarli più per finalità di marketing diretto (articoli 17 e 21 del GDPR). In allegato trovate di nuovo la mia conferma firmata.

Il termine di un mese previsto dall'articolo 12, paragrafo 3, del GDPR è scaduto. Non mi avete comunicato né una proroga motivata (articolo 12, paragrafo 3, secondo e terzo periodo, del GDPR) né i motivi dell'inottemperanza (articolo 12, paragrafo 4, del GDPR), e non ho ricevuto una risposta definitiva. Vi prego di dare seguito alla mia richiesta e di confermarmelo entro 14 giorni.

In caso contrario, posso proporre reclamo all'autorità di controllo competente (articolo 77 del GDPR).

Vi prego di mantenere il riferimento {ref} nella risposta.`,
    },
    identity: {
      subject: 'R: Richiesta di cancellazione · {ref}',
      body: `Gentili Signore e Signori,

grazie per la risposta alla mia richiesta.

La conferma allegata, da me firmata, attesta che la richiesta proviene da me e che {brand} la trasmette a mio nome. Ai sensi dell'articolo 12, paragrafo 6, del GDPR, qualora il titolare del trattamento nutra ragionevoli dubbi circa l'identità della persona fisica che presenta la richiesta, può richiedere ulteriori informazioni necessarie per confermare l'identità dell'interessato. Se avete un dubbio di questo tipo, vi prego di indicarmi in che cosa consiste e quali informazioni vi servono; vi risponderò direttamente. Se i miei dati corrispondono a più registrazioni, vi prego di indicarmi quale dato aggiuntivo vi serve per individuare quella corretta.

Vi prego di mantenere il riferimento {ref} nella risposta.`,
    },
    formPushback: {
      subject: 'R: Richiesta di cancellazione · {ref}',
      body: `Gentili Signore e Signori,

grazie per la risposta alla mia richiesta del {date}, trasmessa a mio nome tramite {brand}. In allegato trovate di nuovo la mia conferma firmata.

Ai sensi dell'articolo 12, paragrafo 2, del GDPR, il titolare del trattamento agevola l'esercizio dei diritti dell'interessato ai sensi degli articoli da 15 a 22 del GDPR. La normativa sulla protezione dei dati non prescrive una forma specifica né impone di utilizzare un modulo online separato o di creare un account. La mia richiesta del {date} inviata tramite e-mail è valida e il termine di un mese previsto dall'articolo 12, paragrafo 3, del GDPR decorre dal ricevimento.

Vi prego di evadere la mia richiesta del {date} e di confermarmi per iscritto l'esecuzione mantenendo il riferimento {ref} nella risposta.`,
    },
    infoReply: {
      subject: 'R: Ulteriori dati per la richiesta di cancellazione · {ref}',
      body: `Gentili Signore e Signori,

grazie per la risposta alla mia richiesta trasmessa tramite {brand}. In allegato trovate di nuovo la mia conferma firmata.

Per consentirvi di individuare e cancellare i miei dati, vi comunico le seguenti informazioni aggiuntive:

{identifiers}

Utilizzate queste informazioni esclusivamente per gestire la presente richiesta e confermatemi per iscritto l'esecuzione mantenendo il riferimento {ref} nella risposta.`,
    },
    clarificationReply: {
      subject: 'R: Richiesta di cancellazione · {ref}',
      body: `Gentili Signore e Signori,

grazie per la risposta alla mia richiesta trasmessa tramite {brand}. In allegato trovate di nuovo la mia conferma firmata.

Non ho alcun rapporto contrattuale con la vostra organizzazione e non dispongo di alcun codice cliente, numero di contratto, ordine o account. In conformità al principio di minimizzazione dei dati (articolo 5, paragrafo 1, lettera c, e articolo 11, paragrafo 2, del GDPR), non posso fornire ulteriori dati facoltativi oltre a quelli già comunicati:

{identifiers}

Vi prego di verificare tutti i vostri archivi (inclusi elenchi commerciali, fonti pubbliche e fonti terze) sulla base di questi dati, cancellare eventuali dati personali che mi riguardano o confermarmi per iscritto che non detenete alcun dato a mio nome, mantenendo il riferimento {ref} nella risposta.`,
    },
    signature: `Cordiali saluti,

{name}
trasmesso tramite {brand} ({agent})`,
  },
  nl: {
    renewed: `Dit is een hernieuwd verzoek. Databrokers verzamelen regelmatig nieuwe gegevens, en sinds mijn verzoek van {previousDate} kunt u opnieuw persoonsgegevens over mij hebben verkregen. Dit verzoek betreft alle persoonsgegevens over mij die u vandaag verwerkt. Mijn bezwaar van {previousDate} op grond van artikel 21 AVG blijft van kracht.`,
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

Hierbij oefen ik mijn rechten uit op grond van de Algemene verordening gegevensbescherming (AVG). Ik heb dit verzoek zelf bij {brand} ingesteld; {brand} stuurt het ongewijzigd in mijn naam aan u door en ontvangt uw antwoord voor mij. Mijn ondertekende bevestiging is bijgevoegd.

{renewed}

Ik verzoek u:

1. alle persoonsgegevens over mij zonder onredelijke vertraging te wissen (artikel 17 AVG);
2. de verwerking van mijn gegevens voor direct marketing, met inbegrip van profilering, te staken. Beschouw dit als mijn bezwaar op grond van artikel 21, leden 2 en 3, AVG en bewaar alleen wat nodig is om dit bezwaar te respecteren;
3. elke ontvanger aan wie u mijn gegevens hebt verstrekt van de wissing op de hoogte te stellen en mij te laten weten wie deze ontvangers zijn (artikel 19 AVG);
4. mij schriftelijk te bevestigen dat u aan dit verzoek hebt voldaan.

Hebt u mijn persoonsgegevens openbaar gemaakt, neem dan ook redelijke maatregelen om andere verwerkingsverantwoordelijken die ze verwerken, waaronder aanbieders van zoekmachines, van dit verzoek om wissing op de hoogte te stellen (artikel 17, lid 2, AVG).

Om mijn gegevens te kunnen terugvinden, deel ik de volgende informatie:

{identifiers}

Gebruik deze gegevens uitsluitend voor de behandeling van dit verzoek. Op grond van artikel 12, lid 3, AVG moet u onverwijld en in ieder geval binnen een maand na ontvangst reageren.

Wilt u op deze e-mail antwoorden en de referentie {ref} in de onderwerpregel laten staan? Uw antwoord bereikt mij via {brand}.`,
    },
    followup: {
      subject: 'Herinnering: verzoek om wissing van {date} · {ref}',
      body: `Geachte heer, mevrouw,

Op {date} heb ik u via {brand} verzocht mijn persoonsgegevens te wissen en niet langer voor direct marketing te gebruiken (artikelen 17 en 21 AVG). Mijn ondertekende bevestiging is opnieuw bijgevoegd.

De termijn van een maand uit artikel 12, lid 3, AVG is verstreken. U hebt mij niet in kennis gesteld van een verlenging met de redenen daarvoor (artikel 12, lid 3, tweede en derde zin, AVG) of van de redenen waarom u geen gevolg geeft aan mijn verzoek (artikel 12, lid 4, AVG), en ik heb geen definitief antwoord ontvangen. Ik verzoek u mijn verzoek af te handelen en dit binnen 14 dagen aan mij te bevestigen.

Anders kan ik een klacht indienen bij de bevoegde toezichthoudende autoriteit (artikel 77 AVG).

Wilt u de referentie {ref} in uw antwoord laten staan?`,
    },
    identity: {
      subject: 'Re: Verzoek om wissing · {ref}',
      body: `Geachte heer, mevrouw,

Hartelijk dank voor uw reactie op mijn verzoek.

De bijgevoegde, door mij ondertekende bevestiging toont aan dat dit verzoek van mij afkomstig is en dat {brand} het in mijn naam doorstuurt. Op grond van artikel 12, lid 6, AVG kan de verwerkingsverantwoordelijke, wanneer hij redenen heeft om te twijfelen aan de identiteit van de natuurlijke persoon die het verzoek indient, om aanvullende informatie vragen die nodig is ter bevestiging van de identiteit van de betrokkene. Hebt u zo'n twijfel, laat mij dan weten waaruit die bestaat en welke informatie u nodig hebt; ik antwoord u dan zelf. Komen mijn gegevens overeen met meer dan één registratie, laat mij dan weten welk aanvullend gegeven u nodig hebt om de juiste te vinden.

Wilt u de referentie {ref} in uw antwoord laten staan?`,
    },
    formPushback: {
      subject: 'Re: Verzoek om wissing · {ref}',
      body: `Geachte heer, mevrouw,

Hartelijk dank voor uw reactie op mijn verzoek van {date}, dat {brand} in mijn naam heeft doorgestuurd. Mijn ondertekende bevestiging is opnieuw bijgevoegd.

Op grond van artikel 12, lid 2, AVG faciliteert de verwerkingsverantwoordelijke de uitoefening van de rechten van de betrokkene uit hoofde van de artikelen 15 tot en met 22 AVG. De privacywetgeving schrijft geen bepaalde vorm voor en vereist niet dat een afzonderlijk online formulier wordt gebruikt of een account wordt aangemaakt. Mijn verzoek van {date} per e-mail is rechtsgeldig en de termijn van een maand uit artikel 12, lid 3, AVG loopt vanaf de ontvangst.

Ik verzoek u mijn verzoek van {date} in behandeling te nemen en de uitvoering schriftelijk te bevestigen met behoud van de referentie {ref} in uw antwoord.`,
    },
    infoReply: {
      subject: 'Re: Aanvullende gegevens voor verzoek om wissing · {ref}',
      body: `Geachte heer, mevrouw,

Hartelijk dank voor uw reactie op mijn verzoek dat via {brand} is verzonden. Mijn ondertekende bevestiging is opnieuw bijgevoegd.

Om mijn gegevens te kunnen terugvinden en wissen, deel ik de volgende aanvullende informatie:

{identifiers}

Gebruik deze gegevens uitsluitend voor de behandeling van dit verzoek en bevestig de uitvoering schriftelijk met behoud van de referentie {ref} in uw antwoord.`,
    },
    clarificationReply: {
      subject: 'Re: Verzoek om wissing · {ref}',
      body: `Geachte heer, mevrouw,

Hartelijk dank voor uw reactie op mijn verzoek dat via {brand} is verzonden. Mijn ondertekende bevestiging is opnieuw bijgevoegd.

Ik ben geen klant van uw organisatie en beschik niet over een klant-, contract-, order- of accountnummer. In overeenstemming met het beginsel van minimale gegevensverwerking (artikel 5, lid 1, onder c, en artikel 11, lid 2, AVG) kan ik geen aanvullende optionele gegevens verstrekken naast de reeds opgegeven gegevens:

{identifiers}

Ik verzoek u al uw databanken (waaronder marketinglijsten, openbare registers en bronnen van derden) op basis van deze gegevens te controleren, eventuele persoonsgegevens over mij te wissen of schriftelijk te bevestigen dat u geen gegevens over mij bewaart, met behoud van de referentie {ref} in uw antwoord.`,
    },
    signature: `Met vriendelijke groet,

{name}
verzonden via {brand} ({agent})`,
  },
  pl: {
    renewed: `Jest to ponowne żądanie. Brokerzy danych regularnie gromadzą nowe dane, a od mojego żądania z dnia {previousDate} mogli Państwo ponownie uzyskać moje dane osobowe. Niniejsze żądanie dotyczy wszystkich moich danych osobowych, które Państwo dziś przetwarzają. Mój sprzeciw z dnia {previousDate} na podstawie art. 21 RODO pozostaje w mocy.`,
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

niniejszym wykonuję moje prawa wynikające z ogólnego rozporządzenia o ochronie danych (RODO). Żądanie to zostało przeze mnie ustawione w serwisie {brand}, który przekazuje je Państwu w niezmienionej formie w moim imieniu i odbiera dla mnie Państwa odpowiedź. Do tej wiadomości załączam podpisane przeze mnie potwierdzenie.

{renewed}

Wnoszę o:

1. niezwłoczne usunięcie wszystkich moich danych osobowych (art. 17 RODO);
2. zaprzestanie przetwarzania moich danych na potrzeby marketingu bezpośredniego, w tym profilowania. Proszę traktować niniejsze pismo jako mój sprzeciw na podstawie art. 21 ust. 2 i 3 RODO i przechowywać wyłącznie informacje niezbędne do jego uwzględnienia;
3. poinformowanie o usunięciu każdego odbiorcy, któremu ujawniono moje dane, oraz wskazanie mi tych odbiorców (art. 19 RODO);
4. pisemne potwierdzenie wykonania żądania.

Jeżeli upublicznili Państwo moje dane osobowe, proszę również o podjęcie rozsądnych działań w celu poinformowania innych administratorów, którzy je przetwarzają, w tym dostawców wyszukiwarek, o niniejszym żądaniu usunięcia danych (art. 17 ust. 2 RODO).

Aby umożliwić Państwu odnalezienie moich danych, przekazuję następujące informacje:

{identifiers}

Proszę wykorzystać te informacje wyłącznie do rozpatrzenia niniejszego żądania. Zgodnie z art. 12 ust. 3 RODO odpowiedź powinna nastąpić bez zbędnej zwłoki, a w każdym razie w terminie miesiąca od otrzymania żądania.

Proszę o odpowiedź na tę wiadomość z zachowaniem numeru referencyjnego {ref} w temacie. Państwa odpowiedź trafi do mnie za pośrednictwem {brand}.`,
    },
    followup: {
      subject: 'Przypomnienie: żądanie usunięcia danych z dnia {date} · {ref}',
      body: `Szanowni Państwo,

w dniu {date} za pośrednictwem {brand} przesłano Państwu moje żądanie usunięcia moich danych osobowych i zaprzestania ich wykorzystywania na potrzeby marketingu bezpośredniego (art. 17 i 21 RODO). Ponownie załączam podpisane przeze mnie potwierdzenie.

Termin miesiąca określony w art. 12 ust. 3 RODO upłynął. Nie poinformowali mnie Państwo ani o przedłużeniu terminu wraz z jego przyczynami (art. 12 ust. 3 zdanie drugie i trzecie RODO), ani o powodach niepodjęcia działań (art. 12 ust. 4 RODO), a ostateczna odpowiedź do mnie nie dotarła. Proszę o wykonanie żądania i potwierdzenie tego w ciągu 14 dni.

W przeciwnym razie mogę wnieść skargę do właściwego organu nadzorczego (art. 77 RODO).

Proszę o zachowanie numeru referencyjnego {ref} w odpowiedzi.`,
    },
    identity: {
      subject: 'Odp.: Żądanie usunięcia danych · {ref}',
      body: `Szanowni Państwo,

dziękuję za odpowiedź na moje żądanie.

Załączony, podpisany przeze mnie dokument potwierdza, że żądanie pochodzi ode mnie i że {brand} przekazuje je w moim imieniu. Zgodnie z art. 12 ust. 6 RODO, jeżeli administrator ma uzasadnione wątpliwości co do tożsamości osoby fizycznej składającej żądanie, może zażądać dodatkowych informacji niezbędnych do potwierdzenia tożsamości osoby, której dane dotyczą. Jeśli mają Państwo takie wątpliwości, proszę o wskazanie, na czym one polegają i jakich informacji Państwo potrzebują; odpowiem wtedy bezpośrednio. Jeśli moje dane pasują do więcej niż jednego rekordu, proszę o wskazanie, jakiej dodatkowej informacji Państwo potrzebują, aby zidentyfikować właściwy.

Proszę o zachowanie numeru referencyjnego {ref} w odpowiedzi.`,
    },
    formPushback: {
      subject: 'Odp.: Żądanie usunięcia danych · {ref}',
      body: `Szanowni Państwo,

dziękuję za odpowiedź na moje żądanie z dnia {date}, przesłane za pośrednictwem {brand}. Ponownie załączam podpisane przeze mnie potwierdzenie.

Zgodnie z art. 12 ust. 2 RODO administrator ułatwia osobie, której dane dotyczą, wykonanie praw przysługujących jej na mocy art. 15-22 RODO. Przepisy o ochronie danych nie wymagają zachowania szczególnej formy ani korzystania z odrębnego formularza internetowego lub zakładania konta. Moje żądanie z dnia {date} złożone pocztą elektroniczną jest skuteczne, a termin miesiąca z art. 12 ust. 3 RODO biegnie od dnia jego otrzymania.

Proszę o rozpatrzenie żądania z dnia {date} i pisemne potwierdzenie z zachowaniem numeru referencyjnego {ref}.`,
    },
    infoReply: {
      subject: 'Odp.: Dodatkowe informacje do żądania usunięcia danych · {ref}',
      body: `Szanowni Państwo,

dziękuję za odpowiedź na moje żądanie przesłane za pośrednictwem {brand}. Ponownie załączam podpisane przeze mnie potwierdzenie.

Aby umożliwić Państwu odnalezienie i usunięcie moich danych, przekazuję następujące dodatkowe informacje:

{identifiers}

Proszę wykorzystać te informacje wyłącznie do rozpatrzenia niniejszego żądania i potwierdzić jego wykonanie z zachowaniem numeru referencyjnego {ref}.`,
    },
    clarificationReply: {
      subject: 'Odp.: Żądanie usunięcia danych · {ref}',
      body: `Szanowni Państwo,

dziękuję za odpowiedź na moje żądanie przesłane za pośrednictwem {brand}. Ponownie załączam podpisane przeze mnie potwierdzenie.

Nie korzystam z Państwa usług i nie posiadam numeru klienta, umowy, zamówienia ani konta. Zgodnie z zasadą minimalizacji danych (art. 5 ust. 1 lit. c oraz art. 11 ust. 2 RODO) nie przekazuję dodatkowych danych wykraczających poza informacje już podane w tym żądaniu:

{identifiers}

Proszę o sprawdzenie wszystkich Państwa baz danych (w tym baz marketingowych, rejestrów publicznych i źródeł zewnętrznych) na podstawie powyższych danych, usunięcie wszelkich moich danych osobowych lub pisemne potwierdzenie, że nie przetwarzają Państwo żadnych moich danych, z zachowaniem numeru referencyjnego {ref}.`,
    },
    signature: `Z poważaniem

{name}
przesłane za pośrednictwem {brand} ({agent})`,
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
