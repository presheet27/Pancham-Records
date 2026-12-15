import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { getAdminSupabase, AdminAuthError } from '../lib/admin-auth.js';
import { createAdminMcpServer } from '../lib/admin-mcp.js';
import { routeAdminQuestion } from '../lib/admin-question-router.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST for assistant questions.' });
  try {
    const question = String(req.body?.question || '').trim().slice(0, 500);
    if (!question) return res.status(400).json({ error: 'Enter a question.' });
    const { supabase } = await getAdminSupabase(req);
    const route = routeAdminQuestion(question);
    if (route.help) return res.status(200).json({ answer: route.message || 'Ask about products, stock, orders, customers, artists, or an imported series such as PRN.' });

    const server = createAdminMcpServer(supabase);
    const client = new Client({ name: 'pancham-admin-assistant', version: '1.0.0' }, { capabilities: {} });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      const { tools } = await client.listTools();
      if (!tools.some(tool => tool.name === route.name)) throw new Error('The selected data tool is not available.');
      const result = await client.callTool({ name: route.name, arguments: route.args });
      if (result.isError) throw new Error(result.content?.find(item => item.type === 'text')?.text || 'The data lookup failed.');
      const answer = (result.content || []).filter(item => item.type === 'text').map(item => item.text).join('\n').trim();
      return res.status(200).json({ answer: answer || 'The data tool returned no results.' });
    } finally {
      await client.close().catch(() => {});
      await server.close().catch(() => {});
    }
  } catch (error) {
    const status = error instanceof AdminAuthError ? error.status : 500;
    return res.status(status).json({ error: status === 500 ? 'The admin assistant could not complete that lookup.' : error.message });
  }
}

export const config = { api: { bodyParser: { sizeLimit: '1mb' } } };
