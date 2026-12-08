import Image from 'next/image';
import { Link } from '@/i18n/navigation';
import { site } from '@/lib/site';
import { cn } from '@/lib/utils';

/**
 * The forget-me-not mark with the word mark, linking to the start page; `href` gives an absolute address instead,
 * as on the sign-in pages, which lead back to the website when the app has its own host.
 */
export function Logo({
  className,
  tone = 'dark',
  href,
}: {
  className?: string;
  tone?: 'dark' | 'light';
  href?: string;
}) {
  const classes = cn(
    'group inline-flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring',
    className,
  );
  const content = (
    <>
      <Image
        src="/assets/mark.svg"
        alt=""
        width={32}
        height={32}
        className="size-8 pixelated transition-transform group-hover:rotate-[8deg]"
        priority
      />
      <span
        className={cn(
          'text-[17px] font-semibold tracking-tight pixel:font-pixel pixel:text-[18px] pixel:tracking-normal',
          tone === 'light' ? 'text-white' : 'text-foreground',
        )}
      >
        {site.brand}
      </span>
    </>
  );
  return href ? (
    <a href={href} className={classes}>
      {content}
    </a>
  ) : (
    <Link href="/" className={classes}>
      {content}
    </Link>
  );
}
