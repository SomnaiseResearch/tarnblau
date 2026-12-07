import { Onboarding } from '@/components/app/onboarding';
import { site } from '@/lib/site';

export default function OnboardingPage() {
  return <Onboarding brand={site.brand} />;
}
