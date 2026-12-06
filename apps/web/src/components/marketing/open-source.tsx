import Image from 'next/image';
import { getTranslations } from 'next-intl/server';
import { GithubIcon } from '@/components/site/github-icon';
import { Button } from '@/components/ui/button';
import { Link } from '@/i18n/navigation';
import { site } from '@/lib/site';

export async function OpenSourceBand() {
  const t = await getTranslations('home');
  return (
    <section className="py-20 md:py-28">
      <div className="mx-auto max-w-6xl px-5">
        <div className="relative grid items-center gap-10 overflow-hidden rounded-2xl border bg-gradient-to-br from-petal-50 via-white to-petal-100 p-8 md:grid-cols-[1.4fr_1fr] md:p-12">
          <div className="pixel-grid-light absolute inset-0" aria-hidden="true" />
          <div className="relative">
            <p className="eyebrow mb-3 text-primary">{t('openEyebrow')}</p>
            <h2 className="text-3xl font-semibold leading-tight sm:text-4xl">{t('openTitle')}</h2>
            <p className="mt-4 text-lg leading-relaxed text-muted-foreground">{t('openText', { brand: site.brand })}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <a href={site.github} rel="noopener">
                  <GithubIcon /> {t('openCta')}
                </a>
              </Button>
              <Button asChild variant="outline" size="lg">
                <Link href="/open-source">{t('openSecondary')}</Link>
              </Button>
            </div>
          </div>
          <div className="relative hidden justify-center md:flex" aria-hidden="true">
            <Image
              src="/assets/vergissmeinnicht.webp"
              alt=""
              width={640}
              height={400}
              className="pixelated w-full max-w-sm rounded-xl shadow-lg"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
