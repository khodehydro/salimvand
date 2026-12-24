import type { MetadataRoute } from 'next';

const PRIVATE_DISALLOW = ['/admin', '/api/', '/search', '/p/', '/i/', '/invoice/', '/mini/'];

const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'PerplexityBot',
  'ClaudeBot',
  'Claude-SearchBot',
  'Google-Extended',
  'Applebot',
];

export default function robots(): MetadataRoute.Robots {
  const base = (process.env.PUBLIC_SITE_URL ?? 'https://salimvand.ir').replace(/\/+$/, '');
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: PRIVATE_DISALLOW,
      },
      // Explicitly allow AI search & answer engines to read public catalog and local store info (AEO/GEO).
      ...AI_CRAWLERS.map((userAgent) => ({
        userAgent,
        allow: '/',
        disallow: PRIVATE_DISALLOW,
      })),
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
