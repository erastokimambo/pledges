import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { jsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/types.js';
import { ToolError, type Ctx } from './context';
import { ALL_TOOLS } from './tools';

export const SERVER_NAME = 'pledges';
export const SERVER_VERSION = '0.2.0';

/** Firestore's permission error, from the rules. */
const isPermissionDenied = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && String((e as { code: unknown }).code).includes('permission-denied');

/** One MCP server for one signed-in user. Admin tools are only listed for super admins. */
export interface BuildOptions {
  /** Cloudflare Workers can't compile schemas with Ajv (no eval): pass CfWorkerJsonSchemaValidator there. */
  jsonSchemaValidator?: jsonSchemaValidator;
}

/** Name, logo and site shown by MCP apps that support them (brand: Progress ring, emerald #0B4F3E). */
export function serverInfo(appUrl: string) {
  const base = appUrl.replace(/\/$/, '');
  return {
    name: SERVER_NAME,
    title: 'Michango (Pledges)',
    version: SERVER_VERSION,
    websiteUrl: base,
    icons: [
      { src: `${base}/brand/mark-ink.svg`, mimeType: 'image/svg+xml', sizes: ['any'] },
      { src: `${base}/icons/icon-512.png`, mimeType: 'image/png', sizes: ['512x512'] },
      { src: `${base}/icons/icon-192.png`, mimeType: 'image/png', sizes: ['192x192'] },
    ],
  };
}

export function buildServer(ctx: Ctx, opts: BuildOptions = {}): McpServer {
  const server = new McpServer(
    serverInfo(ctx.appUrl),
    {
      ...(opts.jsonSchemaValidator ? { jsonSchemaValidator: opts.jsonSchemaValidator } : {}),
      instructions:
        'Pledges (Michango) manages contributions for weddings and events in Tanzania: contacts, pledges (ahadi), payments, budget, invitation cards and messages. ' +
        'Start with list_events to get an eventId. Amounts are whole Tanzanian shillings (TZS). Phone numbers are Tanzanian (+255). ' +
        'Before queue_messages or import_payment_sms, run them with dryRun: true and show the person the result.',
    },
  );
  for (const t of ALL_TOOLS) {
    if (t.tier === 'admin' && !ctx.user.superAdmin) continue;
    server.registerTool(
      t.name,
      {
        description: t.description,
        inputSchema: t.input,
        annotations: { readOnlyHint: !!t.readOnly, destructiveHint: !!t.destructive, openWorldHint: false },
      },
      async (args: Record<string, unknown>) => {
        try {
          const out = await t.run(ctx, args as never);
          return { content: [{ type: 'text' as const, text: JSON.stringify(out, null, 2) }] };
        } catch (e) {
          const text = e instanceof ToolError
            ? e.message
            : isPermissionDenied(e)
              ? 'Not allowed: the Pledges security rules refused this for your account.'
              : `Something went wrong: ${(e as Error)?.message ?? String(e)}`;
          return { isError: true, content: [{ type: 'text' as const, text }] };
        }
      },
    );
  }
  return server;
}
