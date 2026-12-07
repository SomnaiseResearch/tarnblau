import { type NextRequest, NextResponse } from 'next/server';
import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';
import { hostRedirect } from './lib/hosts';

const intl = createMiddleware(routing);

/**
 * The app's own host (TB_APP_ORIGIN) and the old /app addresses first, then locale detection and translated paths.
 * API calls, assets and files with extensions pass through.
 */
export default function proxy(request: NextRequest) {
  const target = hostRedirect(request.nextUrl, request.headers.get('host'), {
    site: process.env.TB_PUBLIC_ORIGIN || 'http://localhost:3000',
    app: process.env.TB_APP_ORIGIN || undefined,
  });
  return target ? NextResponse.redirect(target, 308) : intl(request);
}

export const config = {
  matcher: ['/((?!api|_next|_vercel|assets|.*\\..*).*)'],
};
