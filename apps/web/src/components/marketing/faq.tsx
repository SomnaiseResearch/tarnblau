import { getTranslations } from 'next-intl/server';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { jsonLd } from '@/lib/seo';
import { site } from '@/lib/site';

/** FAQ accordion with FAQPage structured data. */
export async function Faq({ limit, withSchema = true }: { limit?: number; withSchema?: boolean }) {
  const t = await getTranslations('faq');
  const items = (t.raw('items') as Array<{ q: string; a: string }>)
    .slice(0, limit)
    .map((item) => ({ q: item.q.replaceAll('{brand}', site.brand), a: item.a.replaceAll('{brand}', site.brand) }));
  return (
    <>
      <Accordion type="single" collapsible className="divide-y rounded-xl border bg-card">
        {items.map((item, index) => (
          <AccordionItem key={item.q} value={`item-${index}`} className="px-5">
            <AccordionTrigger className="py-5 text-left text-base font-semibold hover:no-underline">
              {item.q}
            </AccordionTrigger>
            <AccordionContent className="pb-5 text-[15px] leading-relaxed text-muted-foreground">
              {item.a}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
      {withSchema ? (
        <script
          {...jsonLd({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: items.map((item) => ({
              '@type': 'Question',
              name: item.q,
              acceptedAnswer: { '@type': 'Answer', text: item.a },
            })),
          })}
        />
      ) : null}
    </>
  );
}
