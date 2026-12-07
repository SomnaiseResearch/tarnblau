import type { MetadataRoute } from 'next';
import { appRobotsRules } from '@/lib/hosts';
import { site } from '@/lib/site';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/api/', ...appRobotsRules()] }],
    sitemap: `${site.origin}/sitemap.xml`,
    host: site.origin,
  };
}
