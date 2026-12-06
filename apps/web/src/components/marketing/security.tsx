import { ArrowRightIcon } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { PixelIcon, type PixelIconName } from '@/components/pixel/pixel-icon';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';

const icons: PixelIconName[] = ['lock', 'eye', 'shield', 'book'];

export async function SecurityHighlights() {
  const t = await getTranslations('home');
  const items = [1, 2, 3, 4].map((n) => ({ title: t(`security${n}Title`), text: t(`security${n}Text`) }));
  return (
    <section className="relative overflow-hidden bg-ink-900 py-20 text-white md:py-28">
      <div className="pixel-grid absolute inset-0 opacity-70" aria-hidden="true" />
      <div className="relative mx-auto max-w-6xl px-5">
        <div className="max-w-2xl">
          <p className="eyebrow mb-3 text-petal-300">{t('securityEyebrow')}</p>
          <h2 className="text-3xl font-semibold leading-tight sm:text-4xl">{t('securityTitle')}</h2>
        </div>
        <ul className="mt-12 grid gap-5 sm:grid-cols-2">
          {items.map((item, index) => (
            <li key={item.title} className="rounded-xl border border-white/10 bg-white/[0.04] p-6">
              <span className="grid size-10 place-items-center rounded-lg bg-petal-300/15 text-petal-300">
                <PixelIcon name={icons[index]!} size={20} />
              </span>
              <h3 className="mt-5 text-lg font-semibold">{item.title}</h3>
              <p className="mt-2 leading-relaxed text-white/70">{item.text}</p>
            </li>
          ))}
        </ul>
        <div className="mt-10">
          <Button asChild variant="light" size="lg">
            <Link href="/security">
              {t('securityCta')} <ArrowRightIcon />
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
