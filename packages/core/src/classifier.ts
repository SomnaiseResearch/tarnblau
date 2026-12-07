/**
 * Rule-based classification of broker replies in the seven letter languages. It is deliberately conservative:
 * anything ambiguous comes out as low confidence or "unknown" and goes to the operator review queue instead of
 * changing a case. Quoted text of our own request is removed first, because it contains every keyword we look for.
 */

export const replyLabels = [
  'deleted',
  'no-data',
  'suppressed',
  'identity-required',
  'authorization-original',
  'use-form',
  'extension',
  'acknowledged',
  'rejected',
  'auto-reply',
  'bounce',
  'unknown',
] as const;
export type ReplyLabel = (typeof replyLabels)[number];

export interface InboundReply {
  from: string;
  subject: string;
  text: string;
  /** Header names in lower case. */
  headers: Readonly<Record<string, string>>;
}

export interface Classification {
  label: ReplyLabel;
  confidence: number;
  rule: string | null;
}

/** Replies at or above this confidence change the case automatically. */
export const AUTOMATIC_CONFIDENCE = 0.7;

type Rules = Record<Exclude<ReplyLabel, 'auto-reply' | 'bounce' | 'unknown'> | 'out-of-office', RegExp[]>;

const rules: Rules = {
  // The broker wants the authorisation on paper, signed by hand or notarised, or rejects the agent for lack of an
  // original (§ 174 BGB). Only the person can answer that, so the case goes to them.
  'authorization-original': [
    /\boriginal\s+(signed\s+)?(letter\s+of\s+)?(authori[sz]ation|power\s+of\s+attorney|mandate)\b/,
    /\b(wet[\s-]ink|handwritten)\s+signature\b/,
    /\bnotari[sz]ed\s+(letter\s+of\s+)?(authori[sz]ation|power\s+of\s+attorney|consent)\b/,
    /\b(originalvollmacht|vollmacht\s+im\s+original|original\s+der\s+vollmacht)\b/,
    /\b(eigenhändig|handschriftlich)\s+unterschriebene[n]?\s+vollmacht\b/,
    /\bnotariell\s+beglaubigte[n]?\s+vollmacht\b/,
    /\b174\s+bgb\b/,
    /\b(procuration\s+originale|original\s+de\s+la\s+procuration|mandat\s+original|signature\s+manuscrite)\b/,
    /\b(poder\s+original|original\s+del\s+poder|poder\s+notarial|firma\s+manuscrita)\b/,
    /\b(delega\s+in\s+originale|delega\s+originale|originale\s+della\s+delega|procura\s+notarile|firma\s+autografa)\b/,
    /\b(originele\s+machtiging|origineel\s+ondertekende\s+machtiging|natte\s+handtekening)\b/,
    /\b(oryginał\s+pełnomocnictwa|pełnomocnictwo\s+w\s+oryginale|notarialnie\s+poświadczone\s+pełnomocnictwo)\b/,
  ],
  'identity-required': [
    /\b(verify|confirm|validate|prove|authenticate)\s+(your|the\s+data\s+subject'?s?|their)\s+identity\b/,
    /\b(proof|copy|scan)\s+of\s+(your\s+)?(identity|id|passport|identity\s+card|driver'?s\s+licen[cs]e)\b/,
    /\b(government[\s-]issued|photo)\s+id\b/,
    /\bidentity\s+(document|verification)\b/,
    /\bidentität\s*(zu\s+)?(nachweisen|nachzuweisen|bestätigen|prüfen|verifizieren|überprüfen)\b/,
    /\b(ausweis(kopie|dokument)?|personalausweis|identitätsnachweis|lichtbildausweis)\b/,
    /\b(pièce|justificatif|copie)\s+d'identité\b/,
    /\bvérifier\s+votre\s+identité\b/,
    /\b(documento\s+de\s+identidad|copia\s+del?\s+dni|verificar\s+(su|tu)\s+identidad|acreditar\s+(su|tu)\s+identidad)\b/,
    /\b(documento\s+d'identità|carta\s+d'identità|verificare\s+(la\s+(sua|vostra)\s+)?identità)\b/,
    /\b(identiteitsbewijs|kopie\s+van\s+(uw|je)\s+(paspoort|id[\s-]?kaart|identiteitskaart)|identiteit\s+(te\s+)?(verifiëren|vast\s+te\s+stellen|controleren))\b/,
    /\b(dokument(u)?\s+tożsamości|potwierdzeni[ae]\s+tożsamości|weryfikacj[aię]\s+tożsamości)\b/,
  ],
  'use-form': [
    /\b(please\s+)?(use|submit\s+(it\s+)?(via|through)|complete|fill\s+(in|out))\s+(our|the)\s+(online\s+|web\s*|privacy\s+)?(form|portal|privacy\s+(center|centre|portal))\b/,
    /\b(via|through)\s+(our|the)\s+(online\s+|web\s*)?(form|portal|privacy\s+(center|centre))\b/,
    /\b(nutzen|verwenden|benutzen)\s+sie\s+(bitte\s+)?(unser|das)\s+(online[\s-]?)?(formular|portal|datenschutzportal)\b/,
    /\büber\s+(unser|das)\s+(online[\s-]?|kontakt|datenschutz)?(formular|portal)\b/,
    /\b(utiliser|remplir|compléter)\s+(notre|le)\s+formulaire\b/,
    /\b(utilice|rellene|cumplimente|use)\s+(nuestro|el)\s+formulario\b/,
    /\b(utilizzare|compilare|utilizzi|compili)\s+(il\s+nostro|il)\s+modulo\b/,
    /\b(gebruik|vul)\s+(ons|het)\s+(web|online\s*)?formulier\b/,
    /\b(prosimy\s+o\s+)?(skorzystanie\s+z|wypełnienie)\s+formularza\b/,
  ],
  'no-data': [
    /\b(do\s+not|don'?t|could\s+not|couldn'?t|were\s+unable\s+to|did\s+not|didn'?t|cannot)\s+(hold|have|find|locate|identify|store|process)\s+(any\s+)?(personal\s+)?(data|information|records?|details|profile)\b/,
    /\bno\s+(personal\s+)?(data|records?|information|profile|details)\s+(was\s+|were\s+)?(found|held|stored|located|associated)\b/,
    /\bno\s+(matching\s+)?(records?|results?|matches)\b/,
    /\b(keine|nicht)\s+(personenbezogenen\s+)?daten\s+(zu\s+ihrer\s+person\s+|von\s+ihnen\s+)?(gespeichert|vorhanden|gefunden|verarbeitet|vorliegen)\b/,
    /\bwir\s+(haben|speichern|verarbeiten|führen)\s+keine\s+(personenbezogenen\s+)?daten\b/,
    /\b(kein(en)?\s+(datensatz|eintrag|treffer)|nicht\s+in\s+unserer\s+datenbank)\b/,
    /\b(aucune\s+donnée|aucune\s+information\s+(vous\s+)?concernant|nous\s+ne\s+(détenons|disposons|traitons|conservons)\s+(pas|aucune))\b/,
    /\b(no\s+(tenemos|disponemos\s+de|constan|consta|hemos\s+encontrado|tratamos)\s+(ningún|ninguna|datos|información)|no\s+figura\s+en\s+nuestra)\b/,
    /\b(non\s+(abbiamo|risultano|disponiamo\s+di|trattiamo|conserviamo)\s+(alcun|dati|informazioni)|nessun\s+dato)\b/,
    /\b(geen|niet)\s+(persoons)?gegevens\s+(van\s+u\s+)?(gevonden|bekend|opgeslagen|verwerkt|aangetroffen)\b/,
    /\b(nie\s+(posiadamy|przetwarzamy|odnaleźliśmy|znaleźliśmy)\s+(żadnych\s+)?danych|brak\s+danych)\b/,
  ],
  deleted: [
    /\b(have|has)\s+been\s+(permanently\s+|successfully\s+|fully\s+)?(deleted|erased|removed)\b/,
    /\b(were|was|are\s+now|is\s+now)\s+(permanently\s+|successfully\s+)?(deleted|erased|removed)\b/,
    /\b(we\s+have|we'?ve|we\s+successfully)\s+(now\s+)?(deleted|erased|removed)\b/,
    /\b(deletion|erasure|removal)\s+(is\s+|has\s+been\s+)?(complete|completed|confirmed|processed)\b/,
    /\bsuccessfully\s+(removed|deleted|erased|opted\s+out)\b/,
    /\b(wurden|wurde|sind|ist)\s+(nun\s+|jetzt\s+|vollständig\s+|erfolgreich\s+|endgültig\s+)?(gelöscht|entfernt)\b/,
    /\bhaben\s+(wir\s+)?(ihre\s+|die\s+|alle\s+|sämtliche\s+)?(personenbezogenen\s+)?(daten\s+)?(gelöscht|entfernt)\b/,
    /\blöschung\s+(ist\s+|wurde\s+)?(erfolgt|durchgeführt|abgeschlossen|vorgenommen)\b/,
    /\b(ont\s+été|a\s+été)\s+(définitivement\s+)?(supprimée?s?|effacée?s?)\b/,
    /\bnous\s+avons\s+(bien\s+)?(supprimé|effacé)\b/,
    /\b(han\s+sido|ha\s+sido|fueron)\s+(suprimid|eliminad|borrad)[oa]s?\b/,
    /\bhemos\s+(suprimido|eliminado|borrado)\b/,
    /\b(sono\s+stati|sono\s+state|è\s+stato|è\s+stata)\s+(definitivamente\s+)?(cancellat|eliminat|rimoss)[ioae]\b/,
    /\babbiamo\s+(provveduto\s+a\s+)?(cancellato|eliminato|rimosso|cancellare|eliminare)\b/,
    /\b(zijn|is|werden)\s+(definitief\s+)?(verwijderd|gewist)\b/,
    /\bhebben\s+(wij\s+)?(uw\s+|de\s+|alle\s+)?(persoons)?(gegevens\s+)?(verwijderd|gewist)\b/,
    /\b(zostały|zostało|został|została)\s+(trwale\s+)?(usunięte|usunięty|usunięta)\b/,
    /\busunęliśmy\b/,
  ],
  suppressed: [
    /\b(suppression|do[\s-]not[\s-](contact|mail|e-?mail|call)|opt[\s-]?out|block)\s*list\b/,
    /\b(sperrliste|sperrvermerk|sperrdatei|werbesperre|robinsonliste|werbewiderspruch\s+vermerkt)\b/,
    /\b(liste\s+d'opposition|liste\s+repoussoir)\b/,
    /\b(lista\s+robinson|lista\s+de\s+exclusión)\b/,
    /\b(registro\s+delle\s+opposizioni|lista\s+di\s+esclusione)\b/,
    /\b(blokkeerlijst|bel-me-niet|uitsluitingslijst)\b/,
    /\b(lista\s+wykluczeń|lista\s+zastrzeżeń)\b/,
  ],
  rejected: [
    /\b(we\s+are|we'?re)\s+(unable|not\s+able)\s+to\s+(comply|delete|process|erase|fulfil+)\b/,
    /\b(cannot|can\s+not|will\s+not)\s+(comply\s+with|delete|erase|fulfil+)\b/,
    /\blegal\s+(obligation|requirement)s?\s+to\s+(retain|keep|store)\b/,
    /\b(decline|reject|refuse)\s+(your|the|this)\s+request\b/,
    /\b(können|werden)\s+(ihrem\s+antrag|ihrem\s+ersuchen|dem\s+antrag|der\s+löschung|dem\s+löschantrag)\s+nicht\s+(nachkommen|entsprechen|stattgeben)\b/,
    /\bgesetzlichen?\s+aufbewahrungspflicht(en)?\b/,
    /\b(ne\s+pouvons\s+pas\s+(donner\s+suite|supprimer|effacer)|obligation\s+légale\s+de\s+conserv)\b/,
    /\b(no\s+podemos\s+(atender|suprimir|eliminar)|obligación\s+legal\s+de\s+conservar)\b/,
    /\b(non\s+possiamo\s+(dare\s+seguito|cancellare)|obbligo\s+di\s+legge\s+di\s+conservare)\b/,
    /\b(kunnen\s+(niet|geen\s+gevolg\s+geven)\s+aan\s+(uw|dit)\s+verzoek|wettelijke\s+bewaarplicht)\b/,
    /\b(nie\s+możemy\s+(usunąć|spełnić|uwzględnić)|obowiązek\s+prawny\s+przechowywania)\b/,
  ],
  // The broker extends the response period (Art. 12(3) GDPR: by two further months; CCPA: by 45 days).
  extension: [
    /\b(extend(ed|ing)?\s+(the|our)\s+(response\s+)?(period|deadline|time\s+limit)|extension\s+of\s+(the\s+)?(response\s+)?(period|deadline|time\s+limit)|(two|2)\s+(further|additional)\s+months|additional\s+45\s+days)\b/,
    /\b(fristverlängerung|verlängern\s+(wir\s+)?die\s+(antwort)?frist|frist\s+(um\s+(zwei|2)\s+(weitere\s+)?monate\s+)?verlänger|(zwei|2)\s+weitere\s+monate)\b/,
    /\b(prolong(er|ons|ation\s+du)\s+(le\s+)?délai|(deux|2)\s+mois\s+supplémentaires)\b/,
    /\b(prorrog(ar|amos|a)\s+el\s+plazo|ampli(ar|amos)\s+el\s+plazo|(dos|2)\s+meses\s+(más|adicionales))\b/,
    /\b(proroga(re|to)?\s+(del\s+|il\s+)?termine|(ulteriori|altri)\s+(due|2)\s+mesi)\b/,
    /\b(verleng(en|d)\s+(wij\s+)?de\s+termijn|termijn\s+(met\s+(twee|2)\s+maanden\s+)?verleng|(twee|2)\s+maanden\s+extra)\b/,
    /\b(przedłuż(yć|amy|enie)\s+termin|o\s+kolejne\s+(dwa|2)\s+miesiące|dodatkowe\s+(dwa|2)\s+miesiące)\b/,
  ],
  acknowledged: [
    /\b(we\s+have|we'?ve)\s+received\s+your\s+(request|e-?mail|message|inquiry)\b/,
    /\bthank\s+you\s+for\s+(contacting|your\s+(request|e-?mail|message|inquiry))\b/,
    /\b(ticket|case|reference|request)\s+(number|no\.?|#|id)\b/,
    /\b(we\s+will|we'?ll)\s+(process|respond|get\s+back|review|look\s+into)\b/,
    /\b(being\s+processed|in\s+progress|under\s+review)\b/,
    /\b(wir\s+haben\s+ihre|ihre)\s+(anfrage|nachricht|e-mail|mail|ihr\s+schreiben)\s+(erhalten|ist\s+(bei\s+uns\s+)?eingegangen)\b/,
    /\b(vielen\s+dank\s+für\s+ihre\s+(anfrage|nachricht|e-mail)|wird\s+(derzeit\s+)?bearbeitet|in\s+bearbeitung|ticketnummer|vorgangsnummer|eingangsbestätigung)\b/,
    /\b(nous\s+avons\s+bien\s+reçu|accusé\s+de\s+réception|en\s+cours\s+de\s+traitement|merci\s+pour\s+votre\s+(demande|message))\b/,
    /\b(hemos\s+recibido\s+(su|tu)\s+(solicitud|correo|mensaje)|acuse\s+de\s+recibo|en\s+trámite|gracias\s+por\s+(su|tu)\s+(solicitud|mensaje))\b/,
    /\b(abbiamo\s+ricevuto\s+la\s+(sua|vostra)\s+(richiesta|e-mail)|presa\s+in\s+carico|in\s+lavorazione|grazie\s+per\s+la\s+(sua|vostra)\s+(richiesta|e-mail))\b/,
    /\b(wij\s+hebben\s+uw\s+(verzoek|e-mail|bericht)\s+ontvangen|ontvangstbevestiging|in\s+behandeling|bedankt\s+voor\s+uw\s+(verzoek|bericht))\b/,
    /\b(otrzymaliśmy\s+(państwa|pana|pani)\s+(wiadomość|żądanie|wniosek)|potwierdzamy\s+otrzymanie|w\s+trakcie\s+(realizacji|rozpatrywania)|dziękujemy\s+za\s+(wiadomość|kontakt))\b/,
  ],
  'out-of-office': [
    /\b(out\s+of\s+(the\s+)?office|on\s+(annual\s+)?leave|on\s+vacation|limited\s+access\s+to\s+(my\s+)?e-?mail)\b/,
    /\b(abwesenheit(snotiz)?|nicht\s+im\s+büro|im\s+urlaub)\b/,
    /\b(absence\s+du\s+bureau|en\s+congé|absent\s+du\s+bureau)\b/,
    /\b(fuera\s+de\s+la\s+oficina|de\s+vacaciones)\b/,
    /\b(fuori\s+ufficio|in\s+ferie)\b/,
    /\b(afwezig|met\s+vakantie|niet\s+op\s+kantoor)\b/,
    /\b(poza\s+biurem|na\s+urlopie)\b/,
  ],
};

const BOUNCE_SENDER = /^(mailer-daemon|postmaster|mail-daemon)@/i;
const BOUNCE_SUBJECT =
  /\b(undeliverable|undelivered|delivery\s+(status\s+notification|has\s+failed|failure)|mail\s+delivery\s+failed|returned\s+mail|unzustellbar|nicht\s+zugestellt|non\s+remis|no\s+se\s+puede\s+entregar|mancato\s+recapito|onbestelbaar)\b/i;

const QUOTE_MARKERS = [
  /^on .{3,200} wrote:\s*$/im,
  /^am .{3,200} schrieb .{0,200}:\s*$/im,
  /^le .{3,200} a écrit\s*:\s*$/im,
  /^el .{3,200} escribió:\s*$/im,
  /^il giorno .{3,200} ha scritto:\s*$/im,
  /^op .{3,200} (schreef|heeft .{0,80} geschreven).{0,40}:\s*$/im,
  /^w dniu .{3,200} napisał.{0,40}:\s*$/im,
  /^-{2,}\s*(original message|ursprüngliche nachricht|message d'origine|mensaje original|messaggio originale|oorspronkelijk bericht|wiadomość oryginalna)\s*-{2,}/im,
  /^(from|von|de|da|van|od):\s.+\n(sent|gesendet|envoyé|enviado|inviato|verzonden|wysłano|date|datum):\s/im,
];

/**
 * Removes quoted history: lines starting with ">", everything after a reply header, and lines that appear verbatim
 * in the letter we sent (top-posted clients often paste the original without markers).
 */
export function stripQuoted(text: string, sentText?: string): string {
  let body = text.replace(/\r\n?/g, '\n');
  let cut = body.length;
  for (const marker of QUOTE_MARKERS) {
    const match = marker.exec(body);
    if (match && match.index < cut) cut = match.index;
  }
  body = body.slice(0, cut);
  // Compare without whitespace: a reply that pastes the HTML part of a letter loses or changes the spacing
  // between list numbers, labels and values ("1.erase", "Name:\tMika"), and non-breaking spaces become spaces.
  const key = (line: string) => line.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  const sentLines = new Set(
    (sentText ?? '')
      .split('\n')
      .filter((line) => line.trim().length > 20)
      .map(key),
  );
  return body
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('>') && !sentLines.has(key(line)))
    .join('\n')
    .trim();
}

/** JavaScript's \\b only knows ASCII letters; this boundary also works next to ä, é, ż and friends. */
const BOUNDARY = '(?:(?<=[\\p{L}\\p{N}])(?![\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}])(?=[\\p{L}\\p{N}]))';
const compiled = Object.fromEntries(
  Object.entries(rules).map(([label, list]) => [
    label,
    list.map((rule) => new RegExp(rule.source.replaceAll('\\b', BOUNDARY), 'u')),
  ]),
) as Rules;

function matching(label: keyof Rules, text: string): string | null {
  for (const [index, rule] of compiled[label].entries()) if (rule.test(text)) return `${label}#${index}`;
  return null;
}

function isAutomated(headers: Readonly<Record<string, string>>, subject: string): boolean {
  const auto = headers['auto-submitted']?.toLowerCase();
  const precedence = headers.precedence?.toLowerCase();
  return (
    (auto !== undefined && auto !== 'no') ||
    'x-autoreply' in headers ||
    'x-autorespond' in headers ||
    precedence === 'auto_reply' ||
    /^(auto(matic)?[\s-]?(reply|response)|automatische antwort|réponse automatique|respuesta automática|risposta automatica|automatisch antwoord|automatyczna odpowiedź)/i.test(
      subject,
    )
  );
}

/** Classifies a reply. Pass the text of the request we sent so that quoted copies of it are ignored. */
export function classifyReply(reply: InboundReply, sentText?: string): Classification {
  const contentType = reply.headers['content-type']?.toLowerCase() ?? '';
  if (
    BOUNCE_SENDER.test(reply.from) ||
    BOUNCE_SUBJECT.test(reply.subject) ||
    contentType.includes('report-type=delivery-status')
  ) {
    return { label: 'bounce', confidence: 0.95, rule: 'bounce' };
  }
  const body = stripQuoted(reply.text, sentText);
  const text = `${reply.subject.replace(/^((re|aw|wg|fw|fwd|tr|rif|odp|antw)\s*:\s*)+/i, '')}\n${body}`.toLowerCase();
  const hit = Object.fromEntries(
    (Object.keys(rules) as Array<keyof Rules>).map((label) => [label, matching(label, text)]),
  ) as Record<keyof Rules, string | null>;

  if (hit['authorization-original']) {
    return { label: 'authorization-original', confidence: 0.75, rule: hit['authorization-original'] };
  }
  if (hit['identity-required']) return { label: 'identity-required', confidence: 0.8, rule: hit['identity-required'] };
  if (hit['use-form'] && !hit.deleted && !hit['no-data'])
    return { label: 'use-form', confidence: 0.75, rule: hit['use-form'] };
  if (hit.rejected && (hit.deleted || hit['no-data'])) {
    return { label: 'rejected', confidence: 0.4, rule: hit.rejected };
  }
  if (hit.rejected) return { label: 'rejected', confidence: 0.7, rule: hit.rejected };
  if (hit.deleted) return { label: 'deleted', confidence: 0.85, rule: hit.deleted };
  if (hit['no-data']) return { label: 'no-data', confidence: 0.85, rule: hit['no-data'] };
  if (hit.suppressed) return { label: 'suppressed', confidence: 0.75, rule: hit.suppressed };
  if (hit['out-of-office']) return { label: 'auto-reply', confidence: 0.85, rule: hit['out-of-office'] };
  if (hit.extension) return { label: 'extension', confidence: 0.8, rule: hit.extension };
  if (hit.acknowledged) return { label: 'acknowledged', confidence: 0.75, rule: hit.acknowledged };
  if (isAutomated(reply.headers, reply.subject)) return { label: 'auto-reply', confidence: 0.6, rule: 'headers' };
  return { label: 'unknown', confidence: 0, rule: null };
}
