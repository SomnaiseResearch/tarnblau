import Image from 'next/image';
import { Link } from '@/i18n/navigation';
import { site } from '@/lib/site';
import { cn } from '@/lib/utils';

/** The forget-me-not mark with the word mark. */
export function Logo({ className, tone = 'dark' }: { className?: string; tone?: 'dark' | 'light' }) {
  return (
    <Link
      href="/"
      className={cn(
        'group inline-flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      <Image
        src="/assets/mark.svg"
        alt=""
        width={32}
        height={32}
        className="size-8 pixelated transition-transform group-hover:rotate-[8deg]"
        priority
      />
      <span
        className={cn('text-[17px] font-semibold tracking-tight', tone === 'light' ? 'text-white' : 'text-foreground')}
      >
        {site.brand}
      </span>
    </Link>
  );
}
