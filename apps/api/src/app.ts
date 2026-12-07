import { catalogStats } from '@forget-me/catalog';
import { sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { type ApiDeps, type ApiEnv, ApiError } from './context.ts';
import { accountRoutes } from './routes/account.ts';
import { adminRoutes } from './routes/admin.ts';
import { authRoutes } from './routes/auth.ts';
import { dashboardRoutes } from './routes/dashboard.ts';
import { profileRoutes } from './routes/profile.ts';
import { confirmUnsubscribe, showUnsubscribe } from './routes/unsubscribe.ts';
import { clientKey, sameOrigin, securityHeaders } from './security.ts';

/** The public JSON API used by the web app. Mounted under /api behind the reverse proxy. */
export function createApp(deps: ApiDeps): Hono<ApiEnv> {
  const app = new Hono<ApiEnv>();
  app.use('*', async (c, next) => {
    c.set('deps', deps);
    return next();
  });
  app.use('*', securityHeaders);
  app.get('/healthz', (c) => c.body(null, 204));
  app.get('/readyz', async (c) => {
    await deps.db.execute(sql`select 1`);
    return c.body(null, 204);
  });
  // Signed one-click unsubscribe links: registered before the CSRF guard, because mail clients POST without an
  // Origin header and the signature already proves the request.
  app.get('/api/unsubscribe/digest', showUnsubscribe);
  app.post('/api/unsubscribe/digest', confirmUnsubscribe);
  app.use('/api/*', clientKey, sameOrigin);
  app.get('/api/catalog/stats', (c) => c.json(catalogStats()));
  app.route('/api/auth', authRoutes);
  app.route('/api/account', accountRoutes);
  app.route('/api/profile', profileRoutes);
  app.route('/api/dashboard', dashboardRoutes);
  app.route('/api/admin', adminRoutes);
  app.notFound((c) => c.json({ error: 'not-found' }, 404));
  app.onError((error, c) => {
    if (error instanceof ApiError) return c.json({ error: error.code }, error.status);
    deps.logger.error('request failed', { path: c.req.path, method: c.req.method, error });
    return c.json({ error: 'internal' }, 500);
  });
  return app;
}
