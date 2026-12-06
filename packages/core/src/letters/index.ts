import type { Jurisdiction } from '../planning.ts';
import { fill, formatDate, type GdprTexts, gdprTexts, identifierLines } from './gdpr.ts';
import { ccpaTexts, chFadpTexts, genericTexts, ukGdprTexts } from './other.ts';
import type { Letter, LetterContext, LetterKind, LetterLanguage } from './types.ts';

export * from './types.ts';

function textsFor(jurisdiction: Jurisdiction, language: LetterLanguage): GdprTexts {
  switch (jurisdiction) {
    case 'gdpr':
      return gdprTexts[language];
    case 'uk-gdpr':
      return ukGdprTexts;
    case 'ch-fadp':
      return chFadpTexts[language === 'de' || language === 'fr' || language === 'it' ? language : 'en'];
    case 'ccpa':
      return ccpaTexts;
    case 'generic':
      return genericTexts;
  }
}

/**
 * Builds a plain-text letter. Plain text keeps the request readable in every ticket system and avoids tracking
 * pixels or remote content.
 */
export function composeLetter(
  kind: LetterKind,
  jurisdiction: Jurisdiction,
  language: LetterLanguage,
  context: LetterContext,
): Letter {
  const texts = textsFor(jurisdiction, language);
  const part = kind === 'request' ? texts.request : kind === 'followup' ? texts.followup : texts.identity;
  const contact = [context.agent.address, context.agent.email, context.agent.website].filter(Boolean).join('\n');
  const values = {
    name: context.subjectName,
    broker: context.brokerName,
    ref: context.reference,
    date: context.requestDate ? formatDate(context.requestDate, texts.dateLocale) : '',
    identifiers: identifierLines(context, texts.labels),
    agent: context.agent.name,
  };
  const signature = `${fill(texts.signature, values)}\n${contact}`;
  return {
    subject: fill(part.subject, values),
    text: `${fill(part.body, values)}\n\n${signature}\n`,
  };
}
