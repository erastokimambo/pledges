// Runs at the end of `vite build` (plugin in vite.config.ts), before the offline worker is generated,
// after `vite build --ssr src/site/prerender.tsx` made dist-ssr/. Writes the public pages as ready-made HTML, plus robots.txt and sitemap.xml.
//   dist/index.html  English page at /      (the app also boots from it)
//   dist/sw.html     Swahili page at /sw
//   dist/app.html    the empty app shell every other address gets (marked noindex), see public/_redirects
// The site address comes from VITE_PUBLIC_URL (set it to the custom domain once there is one).
import { readFile, writeFile, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');
const ssrDir = resolve(root, 'dist-ssr');

export async function prerender(siteUrl) {
  const SITE = String(siteUrl || 'https://pledges-8xs.pages.dev').replace(/\/$/, '');
  const { render, COPY, DEFAULT_PRICING } = await import(pathToFileURL(resolve(ssrDir, 'prerender.js')).href);
  const shell = await readFile(resolve(dist, 'index.html'), 'utf8');

  const PAGES = [
    { lang: 'en', path: '/', file: 'index.html' },
    { lang: 'sw', path: '/sw', file: 'sw.html' },
  ];
  const url = (p) => SITE + p;
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // JSON inside <script>: keep "</script>" from closing the tag early.
  const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

  function structuredData(lang, pageUrl) {
    const c = COPY[lang];
    const plans = DEFAULT_PRICING.plans.filter((p) => !p.hidden);
    return [
      {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        '@id': `${SITE}/#org`,
        name: 'Michango',
        url: `${SITE}/`,
        logo: `${SITE}/icons/icon-512.png`,
        areaServed: 'TZ',
      },
      {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'Michango',
        url: pageUrl,
        inLanguage: lang,
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web, Android',
        description: c.meta.description,
        publisher: { '@id': `${SITE}/#org` },
        offers: plans.map((p) => ({ '@type': 'Offer', name: p.name[lang], price: p.price, priceCurrency: 'TZS' })),
      },
      {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        inLanguage: lang,
        mainEntity: c.faq.items.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
      },
    ];
  }

  function head(lang, path) {
    const c = COPY[lang];
    const pageUrl = url(path);
    const other = PAGES.filter((p) => p.lang !== lang).map((p) => COPY[p.lang].meta.locale);
    const image = `${SITE}/brand/og-image.png`;
    return [
      `<link rel="icon" href="/favicon.svg" type="image/svg+xml" />`,
      `<link rel="canonical" href="${pageUrl}" />`,
      ...PAGES.map((p) => `<link rel="alternate" hreflang="${p.lang}" href="${url(p.path)}" />`),
      `<link rel="alternate" hreflang="x-default" href="${url('/')}" />`,
      `<meta property="og:type" content="website" />`,
      `<meta property="og:site_name" content="Michango" />`,
      `<meta property="og:url" content="${pageUrl}" />`,
      `<meta property="og:title" content="${esc(c.meta.title)}" />`,
      `<meta property="og:description" content="${esc(c.meta.description)}" />`,
      `<meta property="og:locale" content="${c.meta.locale}" />`,
      ...other.map((l) => `<meta property="og:locale:alternate" content="${l}" />`),
      `<meta property="og:image" content="${image}" />`,
      `<meta property="og:image:width" content="1200" />`,
      `<meta property="og:image:height" content="630" />`,
      `<meta property="og:image:alt" content="Michango" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
      `<meta name="twitter:title" content="${esc(c.meta.title)}" />`,
      `<meta name="twitter:description" content="${esc(c.meta.description)}" />`,
      `<meta name="twitter:image" content="${image}" />`,
      `<script type="application/ld+json">${json(structuredData(lang, pageUrl))}</script>`,
    ].map((l) => '    ' + l).join('\n');
  }

  // Runs before the app's script. The ready-made page is only for the public addresses: on any other
  // address (offline fallback, the Android app) clear it at once so it never flashes before the app.
  const GUARD = `<script>(function(){var p=location.pathname.replace(/\\/$/,'')||'/';if(window.Capacitor||(p!=='/'&&p!=='/sw'))document.getElementById('root').innerHTML='';})();</script>`;

  function page(lang, path) {
    const c = COPY[lang];
    const { html, styles } = render(lang, path);
    let out = shell
      .replace(/<html lang="[^"]*">/, `<html lang="${lang}">`)
      .replace(/<title>[^<]*<\/title>/, `<title>${esc(c.meta.title)}</title>`)
      .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(c.meta.description)}" />`)
      .replace('</head>', `${head(lang, path)}\n    ${styles}\n  </head>`)
      .replace('<div id="root"></div>', `<div id="root">${html}</div>\n    ${GUARD}`);
    for (const must of [`<html lang="${lang}">`, `<title>${esc(c.meta.title)}</title>`, 'rel="canonical"', c.hero.title.slice(0, 12)]) {
      if (!out.includes(must)) throw new Error(`prerender: ${path} is missing ${must}`);
    }
    return out;
  }

  // Every non-public address gets the plain shell, kept out of search results.
  await writeFile(resolve(dist, 'app.html'), shell.replace('</head>', '    <meta name="robots" content="noindex" />\n  </head>'));
  for (const p of PAGES) await writeFile(resolve(dist, p.file), page(p.lang, p.path));

  await writeFile(resolve(dist, 'robots.txt'), [
    'User-agent: *',
    'Allow: /',
    '# Signed-in app and private guest cards',
    'Disallow: /events',
    'Disallow: /e/',
    'Disallow: /admin',
    'Disallow: /c/',
    '',
    `Sitemap: ${SITE}/sitemap.xml`,
    '',
  ].join('\n'));

  const today = new Date().toISOString().slice(0, 10);
  const alternates = PAGES.map((p) => `    <xhtml:link rel="alternate" hreflang="${p.lang}" href="${url(p.path)}" />`)
    .concat(`    <xhtml:link rel="alternate" hreflang="x-default" href="${url('/')}" />`).join('\n');
  await writeFile(resolve(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${PAGES.map((p) => `  <url>\n    <loc>${url(p.path)}</loc>\n    <lastmod>${today}</lastmod>\n${alternates}\n  </url>`).join('\n')}
</urlset>
`);

  await rm(ssrDir, { recursive: true, force: true });
  console.log(`prerender: ${PAGES.map((p) => p.path).join(', ')} + robots.txt, sitemap.xml for ${SITE}`);
}
