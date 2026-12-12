// On Cloudflare Pages (CF_PAGES=1), also builds the hosted MCP connector into dist/_worker.js, so
// https://<site>/mcp ships with every deploy of the app. Elsewhere (local, Android) it does nothing
// unless run with --force. See mcp/README.md.
import { execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (!process.env.CF_PAGES && !process.argv.includes('--force')) process.exit(0);
const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mcp = resolve(web, '../mcp');
const run = (cmd) => execSync(cmd, { cwd: mcp, stdio: 'inherit' });
run('npm ci --no-audit --no-fund');
run(`node build-worker.mjs "${resolve(web, 'dist')}"`);
