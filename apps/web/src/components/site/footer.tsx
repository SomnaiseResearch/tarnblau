import { countryNames, countrySlugs } from '@forget-me/catalog';
import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { Locale } from '@/i18n/routing';
import { site } from '@/lib/site';
import { Logo } from './logo';

const featuredCountries = ['DE', 'AT', 'CH', 'FR', 'NL', 'ES', 'IT', 'GB'] as const;

/** Footer with the internal links that help both people and search engines find every section. */
export async function SiteFooter() {
  const t = await getTranslations('footer');
  const nav = await getTranslations('nav');
  const locale = (await getLocale()) as Locale;
  const heading = 'eyebrow mb-4 text-petal-300';
  const item = 'text-sm text-white/70 transition-colors hover:text-white';
  return (
    <footer className="relative overflow-hidden bg-ink-950 text-white">
      <div className="pixel-grid absolute inset-0 opacity-60" aria-hidden="true" />
      <div className="relative mx-auto grid max-w-6xl gap-10 px-5 py-16 md:grid-cols-[1.4fr_repeat(4,1fr)]">
        <div className="space-y-4">
          <Logo tone="light" />
          <p className="max-w-xs text-sm leading-relaxed text-white/65">{t('tagline')}</p>
        </div>
        <div>
          <p className={heading}>{t('product')}</p>
          <ul className="space-y-2.5">
            <li>
              <Link className={item} href="/how-it-works">
                {nav('howItWorks')}
              </Link>
            </li>
            <li>
              <Link className={item} href="/security">
                {nav('security')}
              </Link>
            </li>
            <li>
              <Link className={item} href="/data-brokers">
                {nav('brokers')}
              </Link>
            </li>
            <li>
              <Link className={item} href="/faq">
                {nav('faq')}
              </Link>
            </li>
          </ul>
        </div>
        <div>
          <p className={heading}>{t('countries')}</p>
          <ul className="space-y-2.5">
            {featuredCountries.map((code) => (
              <li key={code}>
                <Link
                  className={item}
                  href={{
                    pathname: '/data-brokers/countries/[country]',
                    params: { country: countrySlugs[code][locale] },
                  }}
                >
                  {countryNames[code][locale]}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className={heading}>{t('resources')}</p>
          <ul className="space-y-2.5">
            <li>
              <Link className={item} href="/guides">
                {nav('guides')}
              </Link>
            </li>
            <li>
              <Link className={item} href="/open-source">
                {nav('openSource')}
              </Link>
            </li>
            <li>
              <a className={item} href={site.github} rel="noopener">
                {t('github')}
              </a>
            </li>
          </ul>
        </div>
        <div>
          <p className={heading}>{t('company')}</p>
          <ul className="space-y-2.5">
            <li>
              <Link className={item} href="/imprint">
                {t('imprint')}
              </Link>
            </li>
            <li>
              <Link className={item} href="/privacy">
                {t('privacy')}
              </Link>
            </li>
            <li>
              <Link className={item} href="/terms">
                {t('terms')}
              </Link>
            </li>
            <li>
              <Link className={item} href="/accessibility">
                {t('accessibility')}
              </Link>
            </li>
          </ul>
        </div>
      </div>
      <div className="relative border-t border-white/10">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-6 text-xs text-white/55 md:flex-row md:items-center md:justify-between">
          <p>
            © {new Date().getFullYear()} {site.organization}. {t('license')}{' '}
            {t('madeIn', { organization: site.organization })}
          </p>
          <p>{t('noTracking')}</p>
        </div>
      </div>
    </footer>
  );
}
