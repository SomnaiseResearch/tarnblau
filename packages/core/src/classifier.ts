import { normalizeEmail, senderMatchesDomains } from './normalize.ts';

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
  'confirmation-link',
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

type RuleCategory = Exclude<ReplyLabel, 'auto-reply' | 'bounce' | 'unknown'> | 'out-of-office' | 'unmonitored';

type Rules = Record<RuleCategory, RegExp[]>;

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
    /\b(proof|copy|scan|photo)\s+of\s+(your\s+)?(identity|id|passport|identity\s+card|driver'?s\s+licen[cs]e|official\s+document)\b/,
    /\b(government[\s-]issued|photo|official)\s+(id|document)\b/,
    /\bidentity\s+(document|verification)\b/,
    /\b(proof\s+of\s+(your\s+)?(authori[sz]ation|mandate|representation)|confirm\s+that\s+you\s+authori[sz]ed|provide\s+(a\s+)?(signed\s+)?(power\s+of\s+attorney|authori[sz]ation|mandate))\b/,
    /\bidentit(ä|ae)t\s*(zu\s+)?(nachweisen|nachzuweisen|best(ä|ae)tigen|pr(ü|ue)fen|verifizieren|(ü|ue)berpr(ü|ue)fen)\b/,
    /\b(ausweis(kopie|dokument)?|personalausweis|reisepass|f(ü|ue)hrerschein|identit(ä|ae)tsnachweis|lichtbildausweis|amtliche[ns]?\s+(ausweis)?dokument)\b/,
    /\b(geschw(ä|ae)rzte[sn]?\s+(kopie|foto|scan)|foto\s+(ihres|eines)\s+(ausweis|amtlichen\s+dokuments|passes))\b/,
    /\b(vollmacht\s+(vorlegen|nachweisen|zusenden|einreichen|(ü|ue)bermitteln|senden|beif(ü|ue)gen)|nachweis\s+((ü|ue)ber\s+die\s+|ihrer\s+|der\s+)?(bevollm(ä|ae)chtigung|vollmacht|berechtigung)|bevollm(ä|ae)chtigung\s+(nachweisen|belegen|best(ä|ae)tigen)|best(ä|ae)tigen\s+sie[^.!?\n]{0,40}(beauftragt|bevollm(ä|ae)chtigt))\b/,
    /\b(pièce|justificatif|copie)\s+d'identité\b/,
    /\b(justificatif\s+de\s+mandat|fournir\s+une\s+procuration)\b/,
    /\bvérifier\s+votre\s+identité\b/,
    /\b(documento\s+de\s+identidad|copia\s+del?\s+dni|verificar\s+(su|tu)\s+identidad|acreditar\s+(su|tu)\s+identidad|acreditar\s+la\s+representación)\b/,
    /\b(documento\s+d'identità|carta\s+d'identità|verificare\s+(la\s+(sua|vostra)\s+)?identità|prova\s+della\s+delega)\b/,
    /\b(identiteitsbewijs|kopie\s+van\s+(uw|je)\s+(paspoort|id[\s-]?kaart|identiteitskaart)|identiteit\s+(te\s+)?(verifiëren|vast\s+te\s+stellen|controleren)|bewijs\s+van\s+machtiging)\b/,
    /\b(dokument(u)?\s+tożsamości|potwierdzeni[ae]\s+tożsamości|weryfikacj[aię]\s+tożsamości|potwierdzeni[ae]\s+upoważnienia)\b/,
  ],
  // Confirmation links sent by privacy portals (OneTrust, TrustArc, etc.) that require clicking a verification link
  // before the broker processes the request. Never auto-clicked for security; surfaced directly to the user.
  'confirmation-link': [
    /\b(confirmation|verification)\s+link\b/,
    /\b(click|follow|open|visit)\s+[^.!?\n]{0,35}\b(link|button)\b[^.!?\n]{0,45}\b(confirm|verify|complete|validate|approve|deletion|erasure|request)\b/,
    /\b(confirm|verify|complete)\s+(your\s+)?(request|e-?mail(\s+address)?|deletion|erasure|opt[\s-]?out)[^.!?\n]{0,45}\b(link|below|button|clicking)\b/,
    /\b(bestätigungslink|verifizierungslink|bestätigungs-?url)\b/,
    /\b(klicken|öffnen|folgen)[^.!?\n]{0,40}\b(link|schaltfläche|button)\b[^.!?\n]{0,45}\b(bestätig|verifizier|abschließ|lösch|antrag)/,
    /\b(antrag|anfrage|löschung|e-?mail(-?adresse)?)[^.!?\n]{0,40}\b(link|schaltfläche|button)\b[^.!?\n]{0,35}\b(bestätig|verifizier)/,
    /\b(lien\s+de\s+(confirmation|vérification)|cliquer\s+sur\s+(le|ce)\s+lien\s+pour\s+(confirmer|vérifier|valider))\b/,
    /\b(enlace\s+de\s+(confirmación|verificación)|haga\s+clic\s+en\s+(el|este)\s+enlace\s+para\s+(confirmar|verificar))\b/,
    /\b(link\s+di\s+(conferma|verifica)|clicca(re)?\s+sul\s+link\s+per\s+(confermare|verificare))\b/,
    /\b(bevestigingslink|verificatielink|klik\s+op\s+(de|deze)\s+link\s+om\s+te\s+(bevestigen|verifiëren))\b/,
    /\b(link\s+(potwierdzający|weryfikacyjny)|kliknij\s+(w\s+)?link[^.!?\n]{0,25}potwierdzić)\b/,
  ],
  // Directive patterns only: footers like "for further questions use our contact form" or receipts like "received via
  // our portal" must not trigger use-form.
  'use-form': [
    /\b(please\s+)?(use|submit\s+(your\s+request\s+|it\s+)?(via|through)|complete|fill\s+(in|out))\s+(our|the)\s+(online\s+|web\s*|privacy\s+|opt[\s-]?out\s+|data\s+subject\s+)?(form|portal|privacy\s+(center|centre|portal))\b/,
    /\b(only\s+(accept|process|handle)|must\s+be\s+submitted|cannot\s+(accept|process)[^.!?\n]{0,40}e-?mail)[^.!?\n]{0,60}(via|through|using)\s+(our|the)\s+(online\s+|web\s*|privacy\s+|opt[\s-]?out\s+)?(form|portal|privacy\s+(center|centre))\b/,
    /\b(nutzen|verwenden|benutzen)\s+sie\s+(?:(?:bitte|zwingend|ausschließlich|nur|stattdessen)\s+)*(unser|das)\s+(online[\s-]?|datenschutz[\s-]?|lösch[\s-]?)?(formular|portal|datenschutzportal)\b/,
    /\b(anträge|anfragen|ihren\s+antrag|ihre\s+anfrage)[^.!?\n]{0,45}(nur|ausschließlich|bitte)[^.!?\n]{0,35}über\s+(unser|das)\s+(online[\s-]?|kontakt[\s-]?|datenschutz[\s-]?)?(formular|portal)\b/,
    /\b(stellen|richten|senden|übermitteln)\s+sie\s+(ihren\s+antrag|ihre\s+anfrage|diesen\s+antrag)\s+(bitte\s+)?über\s+(unser|das)\s+(online[\s-]?|kontakt[\s-]?|datenschutz[\s-]?)?(formular|portal)\b/,
    // "Please visit our privacy center to submit your request" and "requests made through other channels cannot be
    // processed": the broker accepts its portal only.
    /\bplease\s+visit\s+[^.!?\n]{0,40}\b(privacy\s+(center|centre|portal)|(web|online|request)\s*form)\b[^.!?\n]{0,40}\bto\s+submit\b/,
    /\brequests?\s+(made|submitted|sent|received)\s+(through|via|by)\s+(any\s+)?other\s+(channels?|means)\s+(cannot|can\s*not|will\s+not|won'?t)\s+be\s+(processed|handled|accepted)\b/,
    /\bdemandes?\s+(effectuées|faites|envoyées|reçues)\s+par\s+d'autres\s+(moyens|canaux)\s+ne\s+(peuvent|pourront)\s+pas\s+être\s+(traitées|prises\s+en\s+compte)\b/,
    /\b(utiliser|remplir|compléter)\s+(notre|le)\s+formulaire\b/,
    /\b(utilice|rellene|cumplimente|use)\s+(nuestro|el)\s+formulario\b/,
    /\b(utilizzare|compilare|utilizzi|compili)\s+(il\s+nostro|il)\s+modulo\b/,
    /\b(gebruik|vul)\s+(ons|het)\s+(web|online\s*)?formulier\b/,
    /\b(prosimy\s+o\s+)?(skorzystanie\s+z|wypełnienie)\s+formularza\b/,
  ],
  'no-data': [
    /\b(do\s+not|don'?t|could\s+not|couldn'?t|were\s+unable\s+to|unable\s+to|did\s+not|didn'?t|cannot)\s+(hold|have|find|locate|identify|store|process|keep)\s+(any\s+)?(matching\s+)?(personal\s+)?(data|information|records?|details|profile|account|entry|entries)\b/,
    /\bwe\s+(found|have|hold|keep|store|maintain|process)\s+no\s+(personal\s+)?(data|information|records?|profile|details|entry|entries)\b/,
    /\bno\s+(personal\s+)?(data|records?|information|profile|details)\s+(was\s+|were\s+|is\s+|are\s+)?(found|held|stored|located|associated|on\s+file|in\s+our\s+(database|system|systems|records))\b/,
    /\b(you\s+are|your\s+(personal\s+)?(data|details|information|e-?mail|address|profile)\s+(is|are))\s+not\s+(in\s+our\s+(database|system|systems|records|files)|on\s+file|stored|listed)\b/,
    /\bno\s+(matching\s+)?(records?|results?|matches)\b/,
    /\b(keine|nicht)\s+(personenbezogenen\s+)?daten\s+(zu\s+ihrer\s+person\s+|zu\s+ihnen\s+|von\s+ihnen\s+|bei\s+uns\s+)?(gespeichert|vorhanden|gefunden|verarbeitet|hinterlegt|geführt|vorliegen)\b/,
    /\bliegen\s+(uns\s+)?keine\s+(personenbezogenen\s+)?daten\b/,
    /\b(konnten|haben)\s+(wir\s+)?(zu\s+[^.!?\n]{0,35})?(keine|keinen)\s+(personenbezogenen\s+)?(daten|datensatz|datensätze|eintrag|einträge|treffer|angaben|informationen|profil)[^.!?\n]{0,35}(finden|gefunden|ermitteln|feststellen|zuordnen)\b/,
    /\bwir\s+(haben|speichern|verarbeiten|führen)\s+keine\s+(personenbezogenen\s+)?daten\b/,
    /\b(kein(en)?\s+(datensatz|eintrag|treffer)|nicht\s+in\s+(unserer\s+datenbank|unserem\s+(system|datenbestand|bestand)))\b/,
    /\b(aucune\s+donnée|aucune\s+information\s+(vous\s+)?concernant|nous\s+ne\s+(détenons|disposons|traitons|conservons)\s+(pas|aucune))\b/,
    /\b(no\s+(tenemos|disponemos\s+de|constan|consta|hemos\s+encontrado|tratamos)\s+(ningún|ninguna|datos|información)|no\s+figura\s+en\s+nuestra)\b/,
    /\b(non\s+(abbiamo|risultano|disponiamo\s+di|trattiamo|conserviamo)\s+(alcun|dati|informazioni)|nessun\s+dato)\b/,
    /\b(geen|niet)\s+(persoons)?gegevens\s+(van\s+u\s+)?(gevonden|bekend|opgeslagen|verwerkt|aangetroffen)\b/,
    /\b(nie\s+(posiadamy|przetwarzamy|odnaleźliśmy|znaleźliśmy)\s+(żadnych\s+)?danych|brak\s+danych)\b/,
  ],
  deleted: [
    /\b(have|has)\s+been\s+(permanently\s+|successfully\s+|fully\s+|now\s+|already\s+)?(deleted|erased|removed|purged)\b/,
    /\b(were|was|are\s+now|is\s+now)\s+(permanently\s+|successfully\s+|fully\s+)?(deleted|erased|removed|purged)\b/,
    /\b(we\s+have|we'?ve|we\s+successfully|we\s+permanently|we\s+now)\s+(now\s+|already\s+)?(deleted|erased|removed|purged)\b/,
    /\bwe\s+(deleted|erased|removed|purged)\s+(your|all|the)\s+(personal\s+)?(data|information|records?|details|profile|account)\b/,
    /\bwe\s+(hereby\s+)?confirm\s+(the\s+|that\s+your\s+)?(deletion|erasure|removal)\b/,
    /\b(deletion|erasure|removal)\s+(request\s+)?(is\s+|has\s+been\s+)?(complete|completed|confirmed|processed|fulfilled)\b/,
    /\bsuccessfully\s+(removed|deleted|erased|purged|opted\s+out)\b/,
    /\b(wurden|wurde|sind|ist)\s+(?:[^.!?\n]{0,45}\s+)?(gelöscht|entfernt)\b/,
    /\bhaben\s+(wir\s+)?(?:ihre|die|alle|sämtliche|ihren|den|sie)\s+(?:[^.!?\n]{0,50}\s+)?(gelöscht|entfernt)\b/,
    /\bbestätigen\s+(wir\s+)?(hiermit\s+)?(ihnen\s+)?(die\s+)?(vollständige\s+|erfolgreiche\s+|unverzügliche\s+)?löschung\b/,
    /\blöschung\s+(ihrer\s+|der\s+)?(personenbezogenen\s+)?(daten\s+)?(ist\s+|wurde\s+)?(hiermit\s+)?(erfolgt|durchgeführt|abgeschlossen|vorgenommen|bestätigt)\b/,
    /\bihrem\s+(lösch)?antrag\s+(wurde\s+|haben\s+wir\s+)?(entsprochen|nachgekommen|stattgegeben)\b/,
    /\b(ont\s+été|a\s+été)\s+(définitivement\s+)?(supprimée?s?|effacée?s?)\b/,
    /\bnous\s+(avons\s+(bien\s+)?(supprimé|effacé|procédé\s+à\s+la\s+suppression)|vous\s+confirmons\s+la\s+suppression)\b/,
    /\b(han\s+sido|ha\s+sido|fueron)\s+(suprimid|eliminad|borrad)[oa]s?\b/,
    /\b(hemos\s+(suprimido|eliminado|borrado)|confirmamos\s+la\s+(supresión|eliminación))\b/,
    /\b(sono\s+stati|sono\s+state|è\s+stato|è\s+stata)\s+(definitivamente\s+)?(cancellat|eliminat|rimoss)[ioae]\b/,
    /\b(abbiamo\s+(provveduto\s+a\s+)?(cancellato|eliminato|rimosso|cancellare|eliminare)|confermiamo\s+la\s+cancellazione)\b/,
    /\b(zijn|is|werden)\s+(definitief\s+)?(verwijderd|gewist)\b/,
    /\b(hebben\s+(wij\s+)?(uw\s+|de\s+|alle\s+)?(persoons)?(gegevens\s+)?(verwijderd|gewist)|bevestigen\s+(wij\s+)?(hierbij\s+)?de\s+verwijdering)\b/,
    /\b(zostały|zostało|został|została)\s+(trwale\s+)?(usunięte|usunięty|usunięta)\b/,
    /\busunęliśmy\b/,
  ],
  // Action-bound suppression rules: merely mentioning a suppression list in passing or asking for more info before
  // adding the person must not close the case as suppressed.
  suppressed: [
    /\b(added|placed|entered|included|put|registered|recorded)[^.!?\n]{0,45}\b(suppression|do[\s-]not[\s-](contact|mail|e-?mail|call)|opt[\s-]?out|block|black|deny|exclusion)\s*list\b/,
    /\b(have|has|are|is|were|was)\s+(now\s+|been\s+)?(suppressed|opted\s+out|unsubscribed|blocked\s+from\s+(further\s+)?(contact|marketing|advertising))\b/,
    /\b(sperrliste|sperrdatei|robinsonliste)[^.!?\n]{0,40}(aufgenommen|eingetragen|hinterlegt|gesetzt|vermerkt)\b/,
    /\b(aufgenommen|eingetragen|hinterlegt|gesetzt|vermerkt)[^.!?\n]{0,40}(sperrliste|sperrdatei|robinsonliste)\b/,
    /\b(sperrvermerk|werbesperre|werbewiderspruch)\s+(wurde\s+|ist\s+)?(gesetzt|eingetragen|angebracht|hinterlegt|eingerichtet|aktiviert|vermerkt|gespeichert|berücksichtigt|umgesetzt)\b/,
    /\bfür\s+(weitere\s+)?werbung\s+(wurden\s+sie\s+|sind\s+sie\s+)?gesperrt\b/,
    /\b(inscrit|ajouté|enregistré)[^.!?\n]{0,40}(liste\s+d'opposition|liste\s+repoussoir)\b/,
    /\b(incluido|añadido|registrado)[^.!?\n]{0,40}(lista\s+robinson|lista\s+de\s+exclusión)\b/,
    /\b(inserit[oa]|iscritt[oa])[^.!?\n]{0,40}(registro\s+delle\s+opposizioni|lista\s+di\s+esclusione)\b/,
    /\b(opgenomen|geplaatst|toegevoegd)[^.!?\n]{0,40}(blokkeerlijst|bel-me-niet|uitsluitingslijst)\b/,
    /\b(dodano|wpisano|umieszczono)[^.!?\n]{0,40}(lista\s+wykluczeń|lista\s+zastrzeżeń|listy\s+wykluczeń|listy\s+zastrzeżeń)\b/,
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
  // Substantive receipt or processing statements only; bare greetings ("thank you for your inquiry") are excluded
  // because substantive questions and partial refusals almost always begin with them.
  acknowledged: [
    /\b(we\s+have|we'?ve|we)\s+received\s+your\s+(request|e-?mail|message|inquiry)\b/,
    /\b(ticket|case|reference|request)\s+(number|no\.?|#|id)\b/,
    /\b(we\s+will|we'?ll)\s+(process|respond|get\s+back|review|look\s+into)\b/,
    /\b(being\s+processed|in\s+progress|under\s+review)\b/,
    /\b((wir\s+haben\s+)?(ihre|ihren|ihr)\s+(anfrage|nachricht|e-mail|mail|antrag|löschantrag|schreiben|ersuchen)\s+(erhalten|ist\s+(bei\s+uns\s+)?eingegangen))\b/,
    /\b(wird\s+(derzeit\s+|aktuell\s+)?bearbeitet|in\s+bearbeitung|ticketnummer|vorgangsnummer|eingangsbestätigung|wir\s+melden\s+uns|wir\s+kommen\s+auf\s+sie\s+zu)\b/,
    /\b(nous\s+avons\s+bien\s+reçu|accusé\s+de\s+réception|en\s+cours\s+de\s+traitement)\b/,
    /\b(hemos\s+recibido\s+(su|tu)\s+(solicitud|correo|mensaje)|acuse\s+de\s+recibo|en\s+trámite)\b/,
    /\b(abbiamo\s+ricevuto\s+la\s+(sua|vostra)\s+(richiesta|e-mail)|presa\s+in\s+carico|in\s+lavorazione)\b/,
    /\b(wij\s+hebben\s+uw\s+(verzoek|e-mail|bericht)\s+ontvangen|ontvangstbevestiging|in\s+behandeling)\b/,
    /\b(otrzymaliśmy\s+(państwa|pana|pani)\s+(wiadomość|żądanie|wniosek)|potwierdzamy\s+otrzymanie|w\s+trakcie\s+(realizacji|rozpatrywania))\b/,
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
  unmonitored: [
    /\bthis\s+(e-?mail\s+)?(address|mailbox|inbox)\s+is\s+(no\s+longer|not)\s+(monitored|in\s+use|active|checked)\b/,
    /\b(diese\s+e-?mail[\s-]?adresse|dieses\s+postfach)\s+(wird|ist)\s+nicht\s+(mehr\s+)?(überwacht|gelesen|bearbeitet|genutzt|aktiv)\b/,
    /\b(cette\s+adresse|cette\s+boîte)\s+n'est\s+(plus|pas)\s+(surveillée|consultée|utilisée)\b/,
    /\b(esta\s+dirección|este\s+buzón)\s+(ya\s+)?no\s+(se\s+supervisa|está\s+activ[oa])\b/,
    /\b(no\s+longer\s+(with|employed\s+(by|at)|works?\s+(at|for))|has\s+left\s+(the\s+)?company|left\s+the\s+company)\b/,
    /\b(nicht\s+mehr\s+(für|bei|im)\s+[^.!?\n]{0,35}(tätig|beschäftigt|angestellt)|hat\s+(das|unser)\s+unternehmen\s+verlassen|ist\s+aus\s+(dem|unserem)\s+unternehmen\s+ausgeschieden)\b/,
    /\b(ne\s+(travaille|fait)\s+plus\s+(chez|partie\s+de)|a\s+quitté\s+l'entreprise)\b/,
    /\b(ya\s+no\s+trabaja\s+(en|para)|ha\s+dejado\s+la\s+empresa)\b/,
    /\b(non\s+lavora\s+più\s+(presso|per)|ha\s+lasciato\s+l'azienda)\b/,
    /\b(niet\s+meer\s+werkzaam\s+(bij|voor)|heeft\s+het\s+bedrijf\s+verlaten)\b/,
    /\b(nie\s+pracuje\s+już\s+w|opuścił\s+firmę)\b/,
  ],
};

const BOUNCE_SENDER = /^(mailer-daemon|postmaster|mail-daemon)@/i;
const BOUNCE_SUBJECT =
  /\b(undeliverable|undelivered|delivery\s+(status\s+notification|has\s+failed|failure)|mail\s+delivery\s+failed|returned\s+mail|unzustellbar|nicht\s+zugestellt|non\s+remis|no\s+se\s+puede\s+entregar|mancato\s+recapito|onbestelbaar)\b/i;
/** Temporary MTA warnings ("Delivery Status Notification (Delay)") are not permanent delivery failures. */
const BOUNCE_DELAY =
  /\b(delay(ed)?|temporary\s+failure|still\s+trying|will\s+keep\s+trying|verzögert|vorübergehend(e[rs]?)?|retard)\b/i;

const QUOTE_MARKERS = [
  /^on .{3,200}(?:\n.{0,120})?\bwrote:\s*$/im,
  /^am .{3,200}(?:\n.{0,120})?\bschrieb .{0,200}:\s*$/im,
  /^le .{3,200}(?:\n.{0,120})?\ba écrit\s*:\s*$/im,
  /^el .{3,200}(?:\n.{0,120})?\bescribió:\s*$/im,
  /^il giorno .{3,200}(?:\n.{0,120})?\bha scritto:\s*$/im,
  /^op .{3,200}(?:\n.{0,120})?\b(schreef|heeft .{0,80} geschreven).{0,40}:\s*$/im,
  /^w dniu .{3,200}(?:\n.{0,120})?\bnapisał.{0,40}:\s*$/im,
  /^-{2,}\s*(original message|ursprüngliche nachricht|message d'origine|mensaje original|messaggio originale|oorspronkelijk bericht|wiadomość oryginalna)\s*-{2,}/im,
  /^(begin forwarded message|anfang der weitergeleiteten nachricht|début du message réexpédié)\s*:/im,
  /^_{10,}\s*\n+(from|von|de|da|van|od):\s/im,
  /^(from|von|de|da|van|od):\s.+\n+(sent|gesendet|envoyé|enviado|inviato|verzonden|wysłano|date|datum|to|an|à|para|aan|do|subject|betreff|objet|asunto|oggetto|onderwerp|temat):\s/im,
];

/** JavaScript's \\b only knows ASCII letters; this boundary also works next to ä, é, ż and friends. */
const BOUNDARY = '(?:(?<=[\\p{L}\\p{N}])(?![\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}])(?=[\\p{L}\\p{N}]))';
const compile = (pattern: RegExp) => new RegExp(pattern.source.replaceAll('\\b', BOUNDARY), 'u');

const compiled = Object.fromEntries(Object.entries(rules).map(([label, list]) => [label, list.map(compile)])) as Rules;

/** Negation or future/conditional markers before a match in the same clause. */
const CLAUSE_NEGATION = compile(
  /\b(no|not|don'?t|do\s+not|without|never|kein|keine|keinen|keiner|nicht|ohne|noch\s+nicht|ne\s+\w+\s+pas|aucun|aucune|sin|senza|geen|nie|bez)\b/,
);
const DELETED_DISQUALIFIER = compile(
  /\b(not|cannot|can'?t|unable\s+to|will|would|shall|once|before|nicht|noch\s+nicht|keine|werden|sobald|falls|erst|ne\s+pouvons\s+pas|no\s+podemos|non\s+possiamo|kunnen\s+niet|nie\s+możemy)\b/,
);
/** Past-tense confirmation that identity or authorisation was already received/verified, not a new demand. */
const IDENTITY_ALREADY_VERIFIED = compile(
  /\b((have|has|were|was)\s+(successfully\s+)?(verified|confirmed|validated|authenticated|received)|konnten\s+(wir\s+)?ihre\s+identität\s+(erfolgreich\s+)?(bestätigen|prüfen|verifizieren)|identität\s+(wurde|ist)\s+(erfolgreich\s+)?(bestätigt|geprüft|verifiziert)|nach\s+(erfolgreicher\s+)?(prüfung|bestätigung)\s+ihrer\s+identität|(vollmacht|bevollmächtigung)\s+(haben\s+wir\s+|wurde\s+|ist\s+)?(erhalten|eingegangen|akzeptiert|geprüft|vorliegt))\b/,
);
/** Direct demand for an ID document (as opposed to generic mention of identity verification). */
const IDENTITY_EXPLICIT_DEMAND = compile(
  /\b((send|provide|submit|upload|attach)\s+(us\s+)?(a\s+)?(redacted\s+)?(copy|scan|photo|proof)\s+of|redacted\s+(copy|photo|scan)|official\s+document|government[\s-]issued\s+(id|document)|ausweiskopie|personalausweis|reisepass|f(ü|ue)hrerschein|identit(ä|ae)tsnachweis|lichtbildausweis|amtliche[ns]?\s+(ausweis)?dokument|geschw(ä|ae)rzte[sn]?\s+(kopie|foto|scan)|pièce\s+d'identité|document\s+officiel|copia\s+del?\s+dni|documento\s+oficial|carta\s+d'identità|documento\s+ufficiale|identiteitsbewijs|officieel\s+document|dokument(u)?\s+tożsamości)\b/,
);
/** Conditional boilerplate in auto-responders ("we may ask to verify your identity if there are doubts"). */
const CONDITIONAL_BOILERPLATE = compile(
  /\b(may\s+(ask|request|require|need)|if\s+(we\s+have\s+doubts|necessary|needed|required)|should\s+we\s+need|ggf\.?|gegebenenfalls|falls\s+(zweifel|erforderlich|nötig)|sofern\s+(zweifel|erforderlich)|bei\s+begründeten\s+zweifeln)\b/,
);
/** Standard legal caveat attached to a confirmation ("deleted unless statutory retention applies"). */
const RETENTION_RESERVATION = compile(
  /\b(soweit|sofern|insoweit)\s+(dem\s+)?keine\s+gesetzlichen?\s+aufbewahrungspflicht|\bvorbehaltlich\s+gesetzlicher\s+aufbewahrungspflicht|\b(except\s+(where|as)|unless)\s+[^.!?\n]{0,30}legal\s+(obligation|requirement)s?\s+to\s+(retain|keep|store)|\bsubject\s+to\s+(statutory|legal)\s+(retention|obligation)|\bsous\s+réserve\s+d'?obligations?\s+légales?\s+de\s+conserv|\bsalvo\s+obligación\s+legal\s+de\s+conservar|\bsalvo\s+obbligh[io]\s+di\s+legge\s+di\s+conservare|\bbehoudens\s+wettelijke\s+bewaarplicht|\bz\s+zastrzeżeniem\s+obowiązk/,
);
/** Generic footer/OOO pointer ("for further questions use our contact form") that must not trigger use-form. */
const FURTHER_QUESTIONS_CONTEXT = compile(
  /\b(for\s+(further|other|additional|general)\s+(questions|inquiries|enquiries)|in\s+urgent\s+cases|bei\s+(weiteren|sonstigen|allgemeinen)\s+fragen|in\s+dringenden\s+fällen|pour\s+toute\s+autre\s+question|para\s+más\s+preguntas|per\s+ulteriori\s+domande|voor\s+(verdere|overige)\s+vragen)\b/,
);
/** Questions asking the requester for more details (must go to review instead of sitting as acknowledged). */
const INFO_REQUEST_QUESTION = compile(
  /\b(please\s+(provide|send|share|tell\s+us|let\s+us\s+know|specify|clarify)|could\s+you\s+(please\s+)?(provide|send|share|tell\s+us|confirm|clarify)|we\s+need\s+(more|additional|further)\s+(information|details)|bitte\s+(teilen\s+sie\s+uns|nennen\s+sie\s+uns|senden\s+sie\s+uns|geben\s+sie\s+(uns\s+)?[^.!?\n]{0,35}an)|könn(en|ten)\s+sie\s+uns\s+[^.!?\n]{0,35}(nennen|mitteilen|zusenden)|wir\s+benötigen\s+(noch\s+)?(weitere|zusätzliche)\s+(angaben|informationen|daten)|merci\s+de\s+(nous\s+)?(préciser|communiquer|fournir)|por\s+favor\s+(indíquenos|facilítenos|envíenos)|la\s+preghiamo\s+di\s+(fornirci|indicarci)|kunt\s+u\s+ons\s+[^.!?\n]{0,30}(doorgeven|sturen))\b/,
);

/**
 * Detail kinds a broker may ask for to locate a record so the engine can answer automatically when the person already
 * has that verified detail on file.
 */
export const requestedDetailKinds = [
  'address',
  'phone',
  'birthDate',
  'email',
  'workEmail',
  'advertisingId',
  'profileUrl',
  'customerNumber',
] as const;
export type RequestedDetailKind = (typeof requestedDetailKinds)[number];

/** Subset of `RequestedDetailKind` that maps directly to real user profile fields (never `customerNumber`). */
export type ProfileDetailKind = Exclude<RequestedDetailKind, 'customerNumber'>;
export const profileDetailKinds = [
  'address',
  'phone',
  'birthDate',
  'email',
  'workEmail',
  'advertisingId',
  'profileUrl',
] as const satisfies readonly ProfileDetailKind[];

const DETAIL_REQUEST_VERB = compile(
  /\b(please\s+(provide|send|share|tell\s+us|let\s+us\s+know|specify|confirm|supply|give\s+us|state|include)|could\s+you\s+(please\s+)?(provide|send|share|tell\s+us|confirm|specify|give\s+us)|(we|i)\s+(also\s+|still\s+)?(need|require|would\s+need)|missing\s+(your|the)|without\s+(your|a)|bitte\s+(teilen\s+sie\s+uns|nennen\s+sie\s+uns|senden\s+sie\s+uns|schicken\s+sie\s+uns|(ü|ue)bermitteln\s+sie\s+uns|geben\s+sie\s+(uns\s+)?)|wir\s+(ben(ö|oe)tigen|brauchen)|ben(ö|oe)tigen\s+wir|brauchen\s+wir|k(ö|oe)nn(en|ten)\s+sie\s+uns|fehlt\s+uns|fehlen\s+uns|merci\s+de\s+(nous\s+)?(fournir|communiquer|préciser|indiquer|transmettre)|veuillez\s+(nous\s+)?(fournir|communiquer|indiquer)|nous\s+avons\s+besoin|por\s+favor\s+(indíquenos|facilítenos|envíenos|proporciónenos)|necesitamos|(la|vi)\s+preghiamo\s+di\s+(fornirci|indicarci|inviarci|comunicarci)|abbiamo\s+bisogno|kunt\s+u\s+ons|gelieve\s+ons|prosimy\s+o\s+(podanie|przesłanie|wskazanie)|potrzebujemy)\b/,
);

const DETAIL_PATTERNS: Record<RequestedDetailKind, RegExp> = {
  address: compile(
    /\b(postal\s+address|mailing\s+address|home\s+address|street\s+address|residential\s+address|full\s+address|current\s+address|postanschrift|wohnanschrift|wohnadresse|anschrift|(ihre[n]?|aktuelle[n]?|vollständige[n]?|private[n]?|postalische[n]?)\s+adresse|adresse\s+postale|dirección\s+postal|domicilio|indirizzo\s+postale|postadres|adres\s+pocztowy|adres\s+zamieszkania)\b/,
  ),
  phone: compile(
    /\b(phone\s+number|telephone\s+number|mobile\s+number|cell\s+number|telefonnummer|rufnummer|mobilnummer|handynummer|numéro\s+de\s+téléphone|número\s+de\s+teléfono|numero\s+di\s+telefono|telefoonnummer|numer\s+telefonu)\b/,
  ),
  birthDate: compile(
    /\b(date\s+of\s+birth|birth\s+date|birthdate|birthday|geburtsdatum|geburtstag|date\s+de\s+naissance|fecha\s+de\s+nacimiento|data\s+di\s+nascita|geboortedatum|data\s+urodzenia)\b/,
  ),
  workEmail: compile(
    /\b(work\s+e-?mail(\s+address)?|business\s+e-?mail(\s+address)?|corporate\s+e-?mail(\s+address)?|geschäftliche[n]?\s+e-?mail(-?adresse)?|dienstliche[n]?\s+e-?mail(-?adresse)?|adresse\s+e-?mail\s+professionnelle|correo\s+electrónico\s+profesional|e-?mail\s+di\s+lavoro|zakelijk\s+e-?mailadres|służbowy\s+adres\s+e-?mail)\b/,
  ),
  email: compile(
    /\b(e-?mail\s+address|e-?mail-?adresse|adresse\s+e-?mail|correo\s+electrónico|indirizzo\s+e-?mail|e-?mailadres|adres\s+e-?mail)\b/,
  ),
  advertisingId: compile(
    /\b(advertising\s+id|ad\s+id|idfa|gaid|aaid|werbe-?id|identifiant\s+publicitaire|identificador\s+publicitario|id\s+pubblicitario|advertentie-?id|identyfikator\s+reklamowy)\b/,
  ),
  profileUrl: compile(
    /\b(profile\s+(url|link)|listing\s+(url|link)|link\s+to\s+(your|the)\s+(profile|listing)|profil-?(url|link)|link\s+zum\s+(profil|eintrag))\b/,
  ),
  customerNumber: compile(
    /\b(customer\s+(number|no\.?|id)|account\s+(number|no\.?|id)|contract\s+(number|no\.?|id)|order\s+(number|no\.?|id)|client\s+(number|no\.?|id)|membership\s+(number|no\.?|id)|policy\s+(number|no\.?|id)|username|user\s+id|kundennummer|kunden-?nr\.?|vertragsnummer|vertrags-?nr\.?|auftragsnummer|bestellnummer|kontonummer|mitgliedsnummer|versicherungsnummer|benutzername|benutzer-?id|kundenkonto|numéro\s+de\s+(client|compte|contrat|commande)|identifiant\s+client|número\s+de\s+(cliente|cuenta|contrato|pedido)|código\s+de\s+cliente|codice\s+cliente|numero\s+di\s+(cliente|conto|contratto|ordine)|klantnummer|contractnummer|ordernummer|rekeningnummer|gebruikersnaam|numeru?\s+(klienta|umowy|konta|zamówienia)|nazwa\s+użytkownika)\b/,
  ),
};

function requestedDetailsFromClauses(parts: readonly string[]): RequestedDetailKind[] {
  const found = new Set<RequestedDetailKind>();
  for (const clause of parts) {
    if (!DETAIL_REQUEST_VERB.test(clause)) continue;
    if (CLAUSE_NEGATION.test(clause) || CONDITIONAL_BOILERPLATE.test(clause)) continue;
    if (IDENTITY_EXPLICIT_DEMAND.test(clause)) continue;
    let remaining = clause;
    if (DETAIL_PATTERNS.workEmail.test(remaining)) {
      found.add('workEmail');
      remaining = remaining.replace(new RegExp(DETAIL_PATTERNS.workEmail.source, 'gu'), ' ');
    }
    for (const kind of requestedDetailKinds) {
      if (kind === 'workEmail') continue;
      const target = kind === 'email' ? remaining : clause;
      if (DETAIL_PATTERNS[kind].test(target)) found.add(kind);
    }
  }
  return [...found];
}

/**
 * Extracts specific profile detail kinds that the broker explicitly asked for in a reply (for example postal address
 * or date of birth), ignoring quoted text, negations, conditional boilerplate and identity-document demands.
 */
export function requestedDetails(reply: InboundReply, sentText?: string): RequestedDetailKind[] {
  const body = stripQuoted(reply.text, sentText);
  const subjectPart = brokerSubject(reply.subject, sentText);
  return requestedDetailsFromClauses(clauses(`${subjectPart}\n${body}`.toLowerCase()));
}

const HTTPS_URL = /https:\/\/[^\s<>"]{4,500}/i;
const REDIRECT_CUE = compile(
  /\b(please\s+(contact|send|forward|direct|redirect|write\s+to|e-?mail|submit)|new\s+(e-?mail\s+)?address|moved\s+to|instead|no\s+longer\s+(monitored|in\s+use|active)|not\s+(monitored|in\s+use|active)|wenden\s+sie\s+sich|schreiben\s+sie|senden\s+sie|richten\s+sie|kontaktieren\s+sie|neue\s+(e-?mail-?)?adresse|stattdessen|nicht\s+(mehr\s+)?(überwacht|gelesen|bearbeitet|genutzt|aktiv)|veuillez\s+(contacter|écrire|adresser)|nouvelle\s+adresse|por\s+favor\s+(contacte|escriba|dirija)|nueva\s+dirección|si\s+prega\s+di\s+(contattare|scrivere)|nuovo\s+indirizzo|neem\s+contact\s+op|nieuw\s+e-?mailadres|prosimy\s+o\s+kontakt|nowy\s+adres)\b/,
);
const EMAIL_IN_TEXT = /\b[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,6}\b/gi;
const AUTOMATED_LOCAL_PART =
  /^(no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer[-_.]?daemon|postmaster|bounce|bounces|auto[-_.]?reply)$/i;

/**
 * Extracts a single unambiguous replacement privacy address on one of the broker's own verified domains when a reply
 * tells us to send the request to a different address (for example an unmonitored-mailbox auto-reply). Never returns
 * external domains, already-tried addresses or no-reply mailboxes.
 */
export function extractRedirectEmail(
  reply: InboundReply,
  sentText: string | undefined,
  alreadySentTo: readonly string[],
  allowedDomains: readonly string[],
): string | null {
  const body = stripQuoted(reply.text, sentText);
  if (!body || !allowedDomains.length) return null;
  const sentences = body
    .split(/(?:\n+|[!?]+|\.(?=\s|$)|;\s+)/)
    .map((part) => part.trim())
    .filter(Boolean);
  const tried = new Set(alreadySentTo.map((addr) => addr.trim().toLowerCase()).filter(Boolean));
  const fromEmail = normalizeEmail(reply.from);
  if (fromEmail) tried.add(fromEmail);
  const candidates = new Set<string>();
  for (const sentence of sentences) {
    const lower = sentence.toLowerCase();
    if (!REDIRECT_CUE.test(lower)) continue;
    if (FURTHER_QUESTIONS_CONTEXT.test(lower)) continue;
    for (const match of sentence.matchAll(EMAIL_IN_TEXT)) {
      const normalized = normalizeEmail(match[0]);
      if (!normalized || tried.has(normalized)) continue;
      const local = normalized.slice(0, normalized.indexOf('@'));
      if (AUTOMATED_LOCAL_PART.test(local)) continue;
      if (!senderMatchesDomains(normalized, allowedDomains)) continue;
      candidates.add(normalized);
    }
  }
  return candidates.size === 1 ? [...candidates][0]! : null;
}

/**
 * Removes quoted history: lines starting with ">", everything after a reply header, and lines that appear verbatim
 * (or re-wrapped across 72-char lines) in the letter we sent.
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
  const sentCompact = sentText ? key(sentText) : '';
  return body
    .split('\n')
    .filter((line) => {
      if (line.trimStart().startsWith('>')) return false;
      const normalized = key(line);
      if (sentLines.has(normalized)) return false;
      // Mail clients frequently re-wrap quoted paragraphs at ~72 characters without ">" prefixes.
      if (sentCompact && normalized.length >= 28 && sentCompact.includes(normalized)) return false;
      return true;
    })
    .join('\n')
    .trim();
}

/** Splits text into lowercase sentence-like clauses for context-sensitive checks (negation, reservations). */
function clauses(text: string): string[] {
  return text
    .split(/(?:[.!?\n]+|;\s+)/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Finds the first rule matching any clause where the optional guard accepts that clause. */
function matchingClause(
  label: RuleCategory,
  parts: readonly string[],
  accept?: (clause: string, ruleIndex: number, match: RegExpExecArray) => boolean,
): string | null {
  for (const [index, rule] of compiled[label].entries()) {
    for (const clause of parts) {
      const match = rule.exec(clause);
      if (match && (!accept || accept(clause, index, match))) return `${label}#${index}`;
    }
  }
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

/** Removes our own echoed subject from the reply subject so our own wording is not classified as the broker's. */
function brokerSubject(subject: string, sentText?: string): string {
  const stripped = subject.replace(/^((re|aw|wg|fw|fwd|tr|rif|odp|antw)\s*:\s*)+/i, '').trim();
  if (!sentText || !stripped) return stripped;
  const compact = (value: string) => value.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  const sentCompact = compact(sentText);
  const cleaned = stripped.replace(/·\s{0,4}TB-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}\b/gi, '').trim();
  if (cleaned.length >= 12 && sentCompact.includes(compact(cleaned))) return '';
  return stripped;
}

/** Classifies a reply. Pass the text of the request we sent so that quoted copies of it are ignored. */
export function classifyReply(reply: InboundReply, sentText?: string): Classification {
  const contentType = reply.headers['content-type']?.toLowerCase() ?? '';
  const looksBounce =
    BOUNCE_SENDER.test(reply.from) ||
    BOUNCE_SUBJECT.test(reply.subject) ||
    contentType.includes('report-type=delivery-status');
  if (looksBounce) {
    // Temporary delivery delay notifications ("Delivery Status Notification (Delay)") are not permanent bounces.
    const delayNotice =
      BOUNCE_DELAY.test(reply.subject) ||
      (!BOUNCE_SUBJECT.test(reply.subject) &&
        !contentType.includes('report-type=delivery-status') &&
        BOUNCE_DELAY.test(reply.text.slice(0, 600)));
    if (delayNotice) return { label: 'auto-reply', confidence: 0.85, rule: 'delivery-delay' };
    return { label: 'bounce', confidence: 0.95, rule: 'bounce' };
  }

  const body = stripQuoted(reply.text, sentText);
  const subjectPart = brokerSubject(reply.subject, sentText);
  const text = `${subjectPart}\n${body}`.toLowerCase();
  const parts = clauses(text);
  const automated = isAutomated(reply.headers, reply.subject);

  const hitAuthOriginal = matchingClause('authorization-original', parts, (clause, _idx, match) => {
    const before = clause.slice(Math.max(0, match.index - 40), match.index);
    return !CLAUSE_NEGATION.test(before);
  });

  const hitDeleted = matchingClause('deleted', parts, (clause, _idx, match) => {
    const comma = clause.lastIndexOf(',', match.index);
    const start = Math.max(comma === -1 ? 0 : comma + 1, match.index - 35);
    const window = clause.slice(start, match.index + match[0].length);
    return !DELETED_DISQUALIFIER.test(window);
  });
  const hitNoData = matchingClause('no-data', parts);
  const hitSuppressed = matchingClause('suppressed', parts, (clause, _idx, match) => {
    const comma = clause.lastIndexOf(',', match.index);
    const start = Math.max(comma === -1 ? 0 : comma + 1, match.index - 35);
    const before = clause.slice(start, match.index);
    return !DELETED_DISQUALIFIER.test(before);
  });
  const hasResolution = Boolean(hitDeleted || hitNoData || hitSuppressed);

  const hitRejected = matchingClause('rejected', parts, (clause) => {
    // A standard legal caveat ("deleted unless statutory retention applies") is not a refusal of deletion.
    return !(hasResolution && RETENTION_RESERVATION.test(clause));
  });

  const hitIdentity = matchingClause('identity-required', parts, (clause, _idx, match) => {
    const before = clause.slice(Math.max(0, match.index - 40), match.index);
    if (CLAUSE_NEGATION.test(before)) return false;
    if (IDENTITY_ALREADY_VERIFIED.test(clause)) return false;
    return true;
  });

  const hitConfirmationLink = HTTPS_URL.test(body)
    ? matchingClause('confirmation-link', parts, (clause) => {
        if (CLAUSE_NEGATION.test(clause) || CONDITIONAL_BOILERPLATE.test(clause)) return false;
        if (FURTHER_QUESTIONS_CONTEXT.test(clause)) return false;
        return true;
      })
    : null;

  const hitUseForm = matchingClause('use-form', parts, (clause) => {
    if (FURTHER_QUESTIONS_CONTEXT.test(clause)) return false;
    // "Thank you for submitting via our online portal" / "received via our form" is a receipt, not a demand.
    if (
      /\b(received|submitted|eingegangen|erhalten)\b/.test(clause) &&
      !/\b(please|bitte|must|müssen|only|nur)\b/.test(clause)
    ) {
      return false;
    }
    return true;
  });

  const hitExtension = matchingClause('extension', parts);
  const hitOutOfOffice = matchingClause('out-of-office', parts);
  const hitUnmonitored = matchingClause('unmonitored', parts);
  const hitAcknowledged = matchingClause('acknowledged', parts);

  // Out-of-office auto-replies beat generic footer links unless the reply also contains a substantive decision.
  if (hitOutOfOffice && !hasResolution && !hitRejected && !hitAuthOriginal && !hitExtension) {
    return { label: 'auto-reply', confidence: 0.85, rule: hitOutOfOffice };
  }
  if (hitAuthOriginal) {
    return { label: 'authorization-original', confidence: 0.75, rule: hitAuthOriginal };
  }
  const hasExplicitIdDemand = parts.some(
    (clause) =>
      IDENTITY_EXPLICIT_DEMAND.test(clause) && !CLAUSE_NEGATION.test(clause) && !IDENTITY_ALREADY_VERIFIED.test(clause),
  );
  // Email confirmation links (e.g. OneTrust/TrustArc verification links) beat generic identity mentions when no ID
  // document copy is demanded, so we surface the link directly instead of sending an Art. 12(6) pushback.
  if (hitConfirmationLink && !hasResolution && !hasExplicitIdDemand) {
    return { label: 'confirmation-link', confidence: 0.8, rule: hitConfirmationLink };
  }
  if (hitIdentity) {
    // Automated ticket receipts sometimes include conditional GDPR Art. 12(6) boilerplate ("we may ask for ID if
    // needed"). Do not send an automated Art. 12(6) reply to a ticket receipt.
    const boilerplateOnly =
      automated &&
      Boolean(hitAcknowledged) &&
      !parts.some((clause) => IDENTITY_EXPLICIT_DEMAND.test(clause) && !CONDITIONAL_BOILERPLATE.test(clause)) &&
      parts.some((clause) => CONDITIONAL_BOILERPLATE.test(clause));
    if (!boilerplateOnly) {
      if (hasResolution) {
        // Both completion and an explicit ID demand appear (e.g. partial deletion): send to review instead of
        // auto-closing or sending an automated pushback.
        if (hasExplicitIdDemand) return { label: 'identity-required', confidence: 0.45, rule: hitIdentity };
      } else {
        return { label: 'identity-required', confidence: 0.8, rule: hitIdentity };
      }
    }
  }
  if (hitUseForm && !hasResolution) {
    return { label: 'use-form', confidence: 0.75, rule: hitUseForm };
  }
  if (hitRejected && hasResolution) {
    return { label: 'rejected', confidence: 0.4, rule: hitRejected };
  }
  if (hitRejected) {
    return { label: 'rejected', confidence: 0.7, rule: hitRejected };
  }
  if (hitDeleted) return { label: 'deleted', confidence: 0.85, rule: hitDeleted };
  if (hitNoData) return { label: 'no-data', confidence: 0.85, rule: hitNoData };
  if (hitSuppressed) return { label: 'suppressed', confidence: 0.75, rule: hitSuppressed };
  if (hitExtension) return { label: 'extension', confidence: 0.8, rule: hitExtension };
  if (hitUnmonitored && !hitAcknowledged) return { label: 'bounce', confidence: 0.85, rule: hitUnmonitored };
  if (hitAcknowledged) {
    // If the broker is asking the requester for more details (e.g. postal address or customer number), do not mask
    // it as a plain acknowledgment that waits silently for a month.
    const asksForDetails =
      parts.some(
        (clause) =>
          INFO_REQUEST_QUESTION.test(clause) && !CLAUSE_NEGATION.test(clause) && !CONDITIONAL_BOILERPLATE.test(clause),
      ) || requestedDetailsFromClauses(parts).length > 0;
    if (asksForDetails) return { label: 'unknown', confidence: 0, rule: null };
    return { label: 'acknowledged', confidence: 0.75, rule: hitAcknowledged };
  }
  if (automated) return { label: 'auto-reply', confidence: 0.6, rule: 'headers' };
  return { label: 'unknown', confidence: 0, rule: null };
}
