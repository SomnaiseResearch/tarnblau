import { getTranslations } from 'next-intl/server';
import { PixelIcon, type PixelIconName } from '@/components/pixel/pixel-icon';
import { site } from '@/lib/site';
import { Section } from './section';

const icons: PixelIconName[] = ['send', 'inbox', 'shield', 'bell', 'calendar'];

/** The automatic lifecycle of every request, as a vertical timeline. */
export async function Automation() {
  const t = await getTranslations('home');
  const items = [1, 2, 3, 4, 5].map((n) => ({ title: t(`auto${n}Title`), text: t(`auto${n}Text`) }));
  return (
    <Section tone="tint" eyebrow={t('autoEyebrow')} title={t('autoTitle')} lead={t('autoLead', { brand: site.brand })}>
      <ol className="relative grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {items.map((item, index) => (
          <li key={item.title} className="flex gap-4 rounded-xl border bg-card p-6">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-ink-900 text-petal-300">
              <PixelIcon name={icons[index]!} size={20} />
            </span>
            <div>
              <h3 className="font-semibold">{item.title}</h3>
              <p className="mt-1.5 text-[15px] leading-relaxed text-muted-foreground">{item.text}</p>
            </div>
          </li>
        ))}
        <li
          className="hidden items-end justify-center overflow-hidden rounded-xl border border-dashed border-petal-300 bg-gradient-to-b from-petal-50 to-petal-100 lg:flex"
          aria-hidden="true"
        >
          {/* biome-ignore lint/performance/noImgElement: decorative pixel art, no optimisation needed */}
          <img
            src="/assets/pixel-bluetenschluessel.svg"
            alt=""
            width={192}
            height={114}
            className="pixelated mb-8 w-40"
          />
        </li>
      </ol>
    </Section>
  );
}
