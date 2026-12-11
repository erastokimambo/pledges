// Local MCP server: runs on your computer and signs in with your own Pledges account.
//   PLEDGES_EMAIL, PLEDGES_PASSWORD           your Pledges login (accounts that sign in by phone code: use the hosted server)
//   FIREBASE_API_KEY, FIREBASE_PROJECT_ID     same public values as web/.env (FIREBASE_AUTH_DOMAIN, FIREBASE_APP_ID optional)
//   PLEDGES_APP_URL                           web app address for card links (default https://pledges-8xs.pages.dev)
//   PLEDGES_API_URL                           Pledges API (server/), only needed for integration keys

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { buildServer } from './server';
import { firebaseConfigFromEnv, signInWithPassword } from './firebase';

async function main() {
  const email = process.env.PLEDGES_EMAIL;
  const password = process.env.PLEDGES_PASSWORD;
  if (!email || !password) throw new Error('Set PLEDGES_EMAIL and PLEDGES_PASSWORD to your Pledges login.');
  const session = await signInWithPassword(firebaseConfigFromEnv(), email, password);
  const { user } = session.ctx;
  if (!user.verified) {
    await session.close();
    throw new Error('Verify your email address first (check your inbox), as the web app requires.');
  }
  console.error(`[pledges-mcp] signed in as ${user.email || user.phone}${user.superAdmin ? ' (super admin)' : ''}`);
  const server = buildServer(session.ctx);
  await server.connect(new StdioServerTransport());
  const stop = async () => { await server.close(); await session.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e) => {
  console.error(`[pledges-mcp] ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
