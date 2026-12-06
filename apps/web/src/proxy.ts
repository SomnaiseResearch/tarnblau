import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

/** Locale detection and translated paths. API calls, assets and files with extensions pass through. */
export default createMiddleware(routing);

export const config = {
  matcher: ['/((?!api|_next|_vercel|assets|.*\\..*).*)'],
};
