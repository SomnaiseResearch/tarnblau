import type { Jurisdiction } from '../planning.ts';
import { fill, formatDate, type GdprTexts, gdprTexts, identifierLines } from './gdpr.ts';
import { ccpaTexts, chFadpTexts, genericTexts, ukGdprTexts } from './other.ts';
import type { Letter, LetterBlock, LetterContext, LetterDocument, LetterKind, LetterLanguage } from './types.ts';

export * from './form.ts';
export * from './types.ts';

function textsFor(
  jurisdiction: Jurisdiction,
  language: LetterLanguage,
): { texts: GdprTexts; language: LetterLanguage } {
  switch (jurisdiction) {
    case 'gdpr':
      return { texts: gdprTexts[language], language };
    case 'uk-gdpr':
      return { texts: ukGdprTexts, language: 'en' };
    case 'ch-fadp': {
      const swiss = language === 'de' || language === 'fr' || language === 'it' ? language : 'en';
      return { texts: chFadpTexts[swiss], language: swiss };
    }
    case 'ccpa':
      return { texts: ccpaTexts, language: 'en' };
    case 'generic':
      return { texts: genericTexts, language: 'en' };
  }
}

const LIST_ITEM = /^(\d+\.) (.*)$/;

/** Splits a body template into paragraphs, numbered lists and the identifier block, then fills each part. */
function bodyBlocks(
  template: string,
  values: Record<string, string>,
  context: LetterContext,
  labels: Record<string, string>,
): LetterBlock[] {
  return template.split('\n\n').map((part): LetterBlock => {
    if (part === '{identifiers}') {
      return {
        kind: 'details',
        rows: [{ label: `${labels.name}:`, value: context.subjectName }].concat(
          context.identifiers.map((line) => ({ label: `${labels[line.kind] ?? line.kind}:`, value: line.value })),
        ),
      };
    }
    const lines = part.split('\n');
    if (lines.every((line) => LIST_ITEM.test(line))) {
      return {
        kind: 'list',
        items: lines.map((line) => {
          const [, marker, text] = LIST_ITEM.exec(line)!;
          return { marker: marker!, text: fill(text!, values) };
        }),
      };
    }
    return { kind: 'paragraph', text: fill(part, values) };
  });
}

function blockText(block: LetterBlock): string {
  switch (block.kind) {
    case 'paragraph':
      return block.text;
    case 'list':
      return block.items.map((item) => `${item.marker} ${item.text}`).join('\n');
    case 'details':
      return block.rows.map((row) => `  ${row.label} ${row.value}`).join('\n');
    case 'signature':
      return `${block.closing}\n\n${block.lines.join('\n')}\n${block.contact.join('\n')}`;
  }
}

/** Joins the parts of a letter with the plain-text separators. Equals `Letter.text` for every composed letter. */
export function letterText(document: Pick<LetterDocument, 'blocks'>): string {
  return `${document.blocks.map(blockText).join('\n\n')}\n`;
}

const REPRESENTED_BY: Record<string, string> = {
  de: 'Vertreten durch',
  en: 'Represented by',
  fr: 'Représenté par',
  es: 'Representado por',
  it: 'Rappresentato da',
  nl: 'Vertegenwoordigd door',
  pl: 'Reprezentowany przez',
};

/** The business details under the signature (register entry, representatives), in the language of the letter. */
function legalLine(agent: LetterContext['agent'], language: string): string | undefined {
  if (agent.legalLine) return agent.legalLine;
  const representative = agent.representative?.trim();
  const parts = [
    agent.register?.trim(),
    // French sets a space before the colon.
    representative
      ? `${REPRESENTED_BY[language] ?? REPRESENTED_BY.en}${language === 'fr' ? ' :' : ':'} ${representative}`
      : undefined,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * Builds a letter. The plain text is the message body and keeps the request readable in every ticket system; the
 * structured document carries the same words for the HTML part, which never adds remote content.
 */
export function composeLetter(
  kind: LetterKind,
  jurisdiction: Jurisdiction,
  language: LetterLanguage,
  context: LetterContext,
): Letter {
  const { texts, language: textLanguage } = textsFor(jurisdiction, language);
  const template =
    kind === 'request'
      ? texts.request
      : kind === 'followup'
        ? texts.followup
        : kind === 'identity-reply'
          ? texts.identity
          : kind === 'form-pushback'
            ? texts.formPushback
            : kind === 'info-reply'
              ? texts.infoReply
              : texts.clarificationReply;
  // Optional paragraphs of a request: the GDPR note of UK and Swiss letters for people in the EU or the EEA, and the
  // reference to the earlier request in later rounds. A paragraph without content is left out with its spacing.
  const previousDate = context.previousRequestDate ? formatDate(context.previousRequestDate, texts.dateLocale) : '';
  const optional = {
    gdprAlso: context.gdprAlso && texts.gdprAlso ? fill(texts.gdprAlso, { name: context.subjectName }) : '',
    renewed: previousDate ? fill(texts.renewed, { name: context.subjectName, previousDate }) : '',
  };
  let body = template.body;
  for (const [key, value] of Object.entries(optional)) if (!value) body = body.replace(`\n\n{${key}}`, '');
  const part = { ...template, body };
  // Broker staff who read the letter find our privacy notice, in German for German letters, in English otherwise.
  const privacy = context.agent.origin
    ? language === 'de'
      ? `Datenschutzhinweise: ${context.agent.origin}/de/datenschutz`
      : `Privacy notice: ${context.agent.origin}/en/privacy`
    : null;
  const contact = [
    context.agent.address,
    context.agent.email,
    context.agent.website,
    legalLine(context.agent, textLanguage),
    privacy,
  ]
    .filter(Boolean)
    .join('\n');
  const values = {
    name: context.subjectName,
    broker: context.brokerName,
    ref: context.reference,
    date: context.requestDate ? formatDate(context.requestDate, texts.dateLocale) : '',
    identifiers: identifierLines(context, texts.labels),
    agent: context.agent.name,
    brand: context.agent.brand ?? context.agent.name,
    ...optional,
  };
  const signature = `${fill(texts.signature, values)}\n${contact}`;
  const subject = fill(part.subject, values);
  const text = `${fill(part.body, values)}\n\n${signature}\n`;

  const filledSignature = fill(texts.signature, values);
  const split = filledSignature.indexOf('\n\n');
  const suffix = ` · ${context.reference}`;
  const document: LetterDocument = {
    language: textLanguage,
    subject,
    title: subject.endsWith(suffix) ? subject.slice(0, -suffix.length) : subject,
    reference: context.reference,
    blocks: [
      ...bodyBlocks(part.body, values, context, texts.labels),
      {
        kind: 'signature',
        closing: filledSignature.slice(0, split),
        lines: filledSignature.slice(split + 2).split('\n'),
        contact: contact.split('\n'),
      },
    ],
  };
  return { subject, text, document };
}
