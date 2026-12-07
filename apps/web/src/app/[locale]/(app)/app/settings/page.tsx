import { Settings } from '@/components/app/settings';
import { site } from '@/lib/site';

export default function SettingsPage() {
  return <Settings brand={site.brand} />;
}
