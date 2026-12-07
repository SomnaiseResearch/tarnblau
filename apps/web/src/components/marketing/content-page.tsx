import { slugify } from '@forget-me/catalog';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

export interface ContentSection {
  title: string;
  body: string[];
}

/** Long-form page: numbered sections with a sticky table of contents on wide screens. */
export function ContentSections({
  sections,
  numbered = true,
  aside,
}: {
  sections: ContentSection[];
  numbered?: boolean;
  aside?: ReactNode;
}) {
  const t = useTranslations('nav');
  return (
    <div className="mx-auto grid max-w-6xl gap-12 px-5 py-14 lg:grid-cols-[240px_1fr]">
      <nav aria-label={t('contents')} className="hidden lg:block">
        <ol className="sticky top-24 space-y-2 border-l pl-4 text-sm">
          {sections.map((section, index) => (
            <li key={section.title}>
              <a href={`#${slugify(section.title)}`} className="text-muted-foreground hover:text-foreground">
                {numbered ? (
                  <span className="font-pixel mr-2 text-petal-400">{String(index + 1).padStart(2, '0')}</span>
                ) : null}
                {section.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      <div className="max-w-3xl space-y-14">
        {sections.map((section, index) => (
          <section key={section.title} id={slugify(section.title)} className="scroll-mt-24">
            <h2 className="flex items-baseline gap-3 text-2xl font-semibold">
              {numbered ? (
                <span className="font-pixel text-lg text-petal-400">{String(index + 1).padStart(2, '0')}</span>
              ) : null}
              {section.title}
            </h2>
            <div className="prose-content mt-4">
              {section.body.map((paragraph) => (
                <p key={paragraph.slice(0, 40)}>{paragraph}</p>
              ))}
            </div>
          </section>
        ))}
        {aside}
      </div>
    </div>
  );
}
