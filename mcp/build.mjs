// Bundles the MCP server, including the shared code from web/src (data layer, money, matching, SMS parsing).
// npm packages stay external and load from mcp/node_modules.
import { build } from 'esbuild';

await build({
  entryPoints: { index: 'src/stdio.ts', http: 'src/http.ts' },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  packages: 'external',
  sourcemap: true,
  banner: { js: '#!/usr/bin/env node' },
  logLevel: 'info',
});
