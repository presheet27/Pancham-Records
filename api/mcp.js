import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { getAdminSupabase, AdminAuthError } from '../lib/admin-auth.js';
import { createAdminMcpServer } from '../lib/admin-mcp.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'This MCP endpoint accepts POST requests.' });
  }
  let server;
  let transport;
  try {
    const { supabase } = await getAdminSupabase(req);
    server = createAdminMcpServer(supabase);
    transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    await transport.handleRequest(req, res, req.body);
  } catch (error) {
    if (transport) await transport.close().catch(() => {});
    if (server) await server.close().catch(() => {});
    const status = error instanceof AdminAuthError ? error.status : 500;
    if (!res.headersSent) res.status(status).json({ error: status === 500 ? 'The admin MCP request failed.' : error.message });
  }
}

export const config = { api: { bodyParser: { sizeLimit: '1mb' } } };
