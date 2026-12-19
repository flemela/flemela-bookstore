// server/routes/sitemap.xml.ts
// =============================================================================
// Dynamic Search Engine XML Sitemap Generator
// Automatically crawls all published book titles and outputs a valid XML sitemap
// =============================================================================

import { sokoClient } from '../utils/sokoClient';
import type { Book } from '~/types';

function xmlEscape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function safeDate(value: string | undefined | null, fallback: string): string {
  if (!value) return fallback;
  try {
    const d = new Date(value);
    if (isNaN(d.getTime())) return fallback;
    return d.toISOString().split('T')[0];
  } catch {
    return fallback;
  }
}

function minimalSitemap(currentDate: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://www.flemelabookstore.com/</loc>
    <lastmod>${currentDate}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>`;
}

export default defineEventHandler(async (event) => {
  const currentDate = new Date().toISOString().split('T')[0];

  try {
    const config = useRuntimeConfig();
    const storeSlug = config.public?.storeSlug || 'flemela';

    let books: Book[] = [];
    try {
      const fetched = await sokoClient<Book[]>(`/public/stores/${storeSlug}/products`);
      books = Array.isArray(fetched) ? fetched : [];
    } catch {
      books = [];
    }

    const urls: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [
      {
        loc: 'https://www.flemelabookstore.com/',
        lastmod: currentDate,
        changefreq: 'daily',
        priority: '1.0',
      },
    ];

    for (const book of books) {
      if (book && book.slug) {
        const updatedAt = safeDate(book.updated_at, currentDate);
        urls.push({
          loc: `https://www.flemelabookstore.com/book/${xmlEscape(String(book.slug))}`,
          lastmod: updatedAt,
          changefreq: 'weekly',
          priority: '0.8',
        });
      }
    }

    const xmlEntries = urls
      .map(
        (item) => `
  <url>
    <loc>${item.loc}</loc>
    <lastmod>${item.lastmod}</lastmod>
    <changefreq>${item.changefreq}</changefreq>
    <priority>${item.priority}</priority>
  </url>`
      )
      .join('');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${xmlEntries}
</urlset>`;

    setResponseHeader(event, 'Content-Type', 'application/xml; charset=utf-8');
    setResponseHeader(event, 'Cache-Control', 'public, max-age=3600, s-maxage=7200');

    return xml;
  } catch {
    // Never return 500 — always return valid XML
    const xml = minimalSitemap(currentDate);
    setResponseHeader(event, 'Content-Type', 'application/xml; charset=utf-8');
    setResponseHeader(event, 'Cache-Control', 'public, max-age=3600, s-maxage=7200');
    return xml;
  }
});