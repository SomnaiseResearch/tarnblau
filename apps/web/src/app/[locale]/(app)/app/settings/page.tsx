import { Settings } from '@/components/app/settings';
import { operator } from '@/lib/site';

// The operator's contact address comes from the environment at request time.
export const dynamic = 'force-dynamic';

export default function SettingsPage() {
  return <Settings operatorEmail={operator().email} />;
}
