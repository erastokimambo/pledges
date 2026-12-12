// Bundles the hosted MCP server for Cloudflare into the web app's Pages output:
//   web/dist/_worker.js   (src/worker.ts with every dependency inlined)
//   web/dist/_routes.json (only /mcp, /oauth/* and /.well-known/* run the worker; the rest stays static)
// Run after `vite build`. Usage: node build-worker.mjs [outDir]   (default ../web/dist)
import { build } from 'esbuild';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.argv[2] ?? resolve(here, '../web/dist'));
if (!existsSync(out)) mkdirSync(out, { recursive: true });

await build({
  absWorkingDir: here,
  entryPoints: [resolve(here, 'src/worker.ts')],
  outfile: resolve(out, '_worker.js'),
  bundle: true,
  format: 'esm',
  platform: 'browser',
  conditions: ['workerd', 'worker', 'browser'],
  mainFields: ['module', 'main'],
  target: 'es2022',
  external: ['cloudflare:*', 'node:*'],
  // Shared code from web/src resolves its packages from mcp/node_modules.
  nodePaths: [resolve(here, 'node_modules')],
  minify: true,
  legalComments: 'none',
  logLevel: 'info',
});

writeFileSync(resolve(out, '_routes.json'), JSON.stringify({
  version: 1,
  include: ['/mcp', '/oauth/*', '/.well-known/*'],
  exclude: [],
}, null, 2) + '\n');
console.log(`MCP worker written to ${out}`);
