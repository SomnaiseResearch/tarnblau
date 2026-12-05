import { isLegalPage, pages } from './marketing/content.ts';
import { renderPage, renderSitemap } from './marketing/render.ts';

export function marketingResponse(path: string, verifiedOrigin: string | null) {
  const parsed = typeof verifiedOrigin === 'string' ? URL.parse(verifiedOrigin) : null;
  const origin = parsed?.protocol === 'https:' && parsed.origin === verifiedOrigin ? verifiedOrigin : null;
  if (path === '/robots.txt') return {
    type: 'text/plain; charset=utf-8',
    body: origin
      ? `User-agent: *\nDisallow: /api/\n\nSitemap: ${origin}/sitemap.xml\n`
      : 'User-agent: *\nDisallow: /\n',
  };
  if (path === '/sitemap.xml') return origin ? {
    type: 'application/xml; charset=utf-8',
    body: renderSitemap(origin),
  } : null;
  if (!Object.hasOwn(pages, path)) return null;
  const canonicalOrigin = isLegalPage(path) ? null : origin;
  return { type: 'text/html; charset=utf-8', body: renderPage(path, pages[path], canonicalOrigin), indexable: !!canonicalOrigin };
}
