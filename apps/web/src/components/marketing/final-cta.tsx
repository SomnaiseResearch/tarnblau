import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { site } from '@/lib/site';

export async function FinalCta() {
  const t = await getTranslations('home');
  return (
    <section className="relative overflow-hidden bg-ink-900 text-white">
      <div className="pixel-grid absolute inset-0" aria-hidden="true" />
      <Image
        src="/assets/pixel-bluetenranke.svg"
        alt=""
        width={68}
        height={226}
        aria-hidden="true"
        className="pixelated absolute bottom-0 left-[6%] hidden w-14 opacity-80 md:block"
      />
      <Image
        src="/assets/pixel-bluetenranke.svg"
        alt=""
        width={68}
        height={226}
        aria-hidden="true"
        className="pixelated absolute bottom-0 right-[8%] hidden w-12 -scale-x-100 opacity-60 md:block"
      />
      <div className="relative mx-auto max-w-3xl px-5 py-24 text-center">
        <h2 className="text-3xl font-semibold leading-tight sm:text-5xl">{t('finalTitle')}</h2>
        <p className="mx-auto mt-5 max-w-xl text-lg text-white/70">{t('finalText', { brand: site.brand })}</p>
        <Button asChild variant="light" size="xl" className="mt-9">
          <Link href="/signup">{t('finalCta')}</Link>
        </Button>
      </div>
    </section>
  );
}
