import { getTranslations } from 'next-intl/server';
import { PixelIcon, type PixelIconName } from '@/components/pixel/pixel-icon';
import { Section } from './section';

const icons: PixelIconName[] = ['user', 'file', 'send'];

export async function Steps() {
  const t = await getTranslations('home');
  const steps = [1, 2, 3].map((n) => ({ title: t(`step${n}Title`), text: t(`step${n}Text`) }));
  return (
    <Section id="how" eyebrow={t('stepsEyebrow')} title={t('stepsTitle')}>
      <ol className="grid gap-6 md:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step.title} className="relative rounded-xl border bg-card p-7 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="grid size-11 place-items-center rounded-lg bg-petal-100 text-primary">
                <PixelIcon name={icons[index]!} size={22} />
              </span>
              <span className="font-pixel text-3xl text-petal-200" aria-hidden="true">
                0{index + 1}
              </span>
            </div>
            <h3 className="mt-6 text-lg font-semibold">{step.title}</h3>
            <p className="mt-2 leading-relaxed text-muted-foreground">{step.text}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}
