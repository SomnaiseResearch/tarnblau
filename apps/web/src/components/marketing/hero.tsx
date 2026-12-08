import { CheckIcon } from 'lucide-react';
import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { PixelIcon } from '@/components/pixel/pixel-icon';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { site, stats } from '@/lib/site';

/** Dark hero with the pixel night scene: the courier pigeon brings the request to the broker's mailbox. */
export async function Hero() {
  const t = await getTranslations('home');
  const p = await getTranslations('preview');
  const { total } = stats();
  return (
    <section className="relative overflow-hidden bg-ink-950 text-white">
      <div className="pixel-grid absolute inset-0" aria-hidden="true" />
      <div
        className="absolute -top-40 right-[-10%] h-[520px] w-[720px] rounded-full bg-petal-600/25 blur-[120px]"
        aria-hidden="true"
      />
      <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 pb-20 pt-14 md:pb-28 md:pt-20 lg:grid-cols-[1.05fr_1fr]">
        <div>
          <p className="eyebrow mb-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-petal-300">
            <span className="size-1.5 bg-sun-400" aria-hidden="true" />
            {t('eyebrow')}
          </p>
          <h1 className="text-[2.6rem] font-semibold leading-[1.05] sm:text-6xl">
            {t('title')} <span className="text-petal-300">{t('highlight')}</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/75">
            {t('lead', { brand: site.brand, count: total })}
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Button asChild variant="light" size="xl">
              <Link href="/signup">{t('cta')}</Link>
            </Button>
            <Button asChild variant="outline-dark" size="xl">
              <Link href="/how-it-works">{t('secondary')}</Link>
            </Button>
          </div>
          <ul className="mt-10 grid gap-3 text-sm text-white/70 sm:grid-cols-3">
            {[t('trust1'), t('trust2'), t('trust3')].map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckIcon className="mt-0.5 size-4 shrink-0 text-leaf-400" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative mx-auto w-full max-w-[520px]" aria-hidden="true">
          <div className="relative overflow-hidden rounded-2xl border border-white/10 shadow-2xl shadow-black/40">
            <Image
              src="/assets/pixel-postlicht.svg"
              alt=""
              width={640}
              height={560}
              priority
              className="pixelated block h-auto w-full"
            />
            <Image
              src="/assets/pixel-kurier.svg"
              alt=""
              width={168}
              height={108}
              className="pixelated absolute left-[44%] top-[13%] w-[30%] animate-float"
            />
            <Image
              src="/assets/pixel-postkasten.svg"
              alt=""
              width={140}
              height={120}
              className="pixelated absolute left-[52%] top-[36%] w-[24%]"
            />
          </div>
          <div className="absolute -bottom-8 -left-4 w-[78%] rounded-xl border border-border bg-card/95 p-4 text-card-foreground shadow-xl shadow-black/30 backdrop-blur-sm sm:-left-10">
            <div className="flex items-center justify-between">
              <p className="eyebrow text-muted-foreground">{t('previewLabel')}</p>
              <span className="eyebrow rounded bg-success-soft px-1.5 py-0.5 text-success">{p('deleted')}</span>
            </div>
            <ul className="mt-3 space-y-2.5">
              {[
                ['People search · DE', 'deleted'],
                ['Address trader · AT', 'deleted'],
                ['B2B contacts · EU', 'waiting'],
              ].map(([name, state]) => (
                <li key={name} className="flex items-center gap-3 text-sm">
                  <span
                    className={`grid size-7 place-items-center rounded-md ${state === 'deleted' ? 'bg-success-soft text-success' : 'bg-info-soft text-primary'}`}
                  >
                    <PixelIcon name={state === 'deleted' ? 'shield' : 'clock'} size={14} />
                  </span>
                  <span className="flex-1 font-medium">{name}</span>
                  <span className="text-xs text-muted-foreground">
                    {state === 'deleted' ? p('deleted') : p('waiting')}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
