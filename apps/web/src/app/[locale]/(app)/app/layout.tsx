import type { Metadata } from 'next';
import { AppShell } from '@/components/app/app-shell';

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AppLayout({ children }: LayoutProps<'/[locale]/app'>) {
  return <AppShell>{children}</AppShell>;
}
