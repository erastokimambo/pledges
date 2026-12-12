// Server-side entry used only at build time (scripts/prerender.mjs): renders the public page to HTML
// with its styles, so search engines and link previews see the content without running JavaScript.
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import createCache from '@emotion/cache';
import { CacheProvider } from '@emotion/react';
import createEmotionServer from '@emotion/server/create-instance';
import { CssBaseline, ThemeProvider } from '@mui/material';
import { theme } from '../theme';
import { LandingPage } from './Landing';
import { COPY } from './copy';
import { DEFAULT_PRICING, type Lang } from './pricing';

export { COPY, DEFAULT_PRICING };

export function render(lang: Lang, url: string): { html: string; styles: string } {
  const cache = createCache({ key: 'css' });
  const { extractCriticalToChunks, constructStyleTagsFromChunks } = createEmotionServer(cache);
  const html = renderToString(
    <CacheProvider value={cache}>
      <StaticRouter location={url}>
        <ThemeProvider theme={theme}>
          <CssBaseline />
          <LandingPage lang={lang} signedIn={false} pricing={DEFAULT_PRICING} />
        </ThemeProvider>
      </StaticRouter>
    </CacheProvider>,
  );
  return { html, styles: constructStyleTagsFromChunks(extractCriticalToChunks(html)) };
}
