import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

const PRODUCT_FIELDS = 'id,admin_product_number,title,product_code,format,status,stock_quantity,sold_quantity,price,categories(name),catalog_series(code)';
const ORDER_FIELDS = 'id,order_number,status,customer_name,customer_phone,total_amount,placed_at,created_at';

function textResult(text) {
  return { content: [{ type: 'text', text }] };
}

function cleanSearch(value) {
  return String(value || '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

function money(value) {
  return `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function date(value) {
  if (!value) return 'date unavailable';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(parsed);
}

async function countRows(supabase, table, filters = []) {
  let query = supabase.from(table).select('id', { count: 'exact', head: true });
  for (const [method, column, value] of filters) query = query[method](column, value);
  const { count, error } = await query;
  if (error) throw error;
  return count || 0;
}

export function createAdminMcpServer(supabase) {
  const server = new McpServer({ name: 'pancham-records-admin', version: '1.0.0' });

  server.registerTool('get_workspace_overview', {
    title: 'Admin workspace overview',
    description: 'Read accurate live counts for products, inventory, orders, and customers. Use for dashboard questions and general totals.',
    inputSchema: {}
  }, async () => {
    const checks = [
      ['Products', 'products', []],
      ['Active products', 'products', [['eq', 'status', 'active']]],
      ['Inactive products', 'products', [['neq', 'status', 'active']]],
      ['Products below five available', 'products', [['lt', 'stock_quantity', 5]]],
      ['Orders', 'orders', []],
      ['Pending orders', 'orders', [['eq', 'status', 'pending']]],
      ['Processing orders', 'orders', [['eq', 'status', 'processing']]],
      ['Shipped orders', 'orders', [['eq', 'status', 'shipped']]],
      ['Delivered orders', 'orders', [['eq', 'status', 'delivered']]],
      ['Customers', 'customers', []],
      ['Artists', 'artists', []],
      ['Series', 'catalog_series', []]
    ];
    const totals = await Promise.all(checks.map(([, table, filters]) => countRows(supabase, table, filters)));
    return textResult(checks.map(([label], index) => `${label}: ${totals[index].toLocaleString('en-IN')}`).join('\n'));
  });

  server.registerTool('search_products', {
    title: 'Search products and stock',
    description: 'Search the admin product catalogue by title, catalogue ID, or product number; optionally filter by active status or low stock.',
    inputSchema: {
      query: z.string().trim().max(100).optional().describe('Words from the product title, catalogue ID, or product number'),
      status: z.enum(['active', 'inactive']).optional().describe('Filter by visibility status'),
      low_stock_below: z.number().int().min(0).max(100).optional().describe('Only include products with fewer available units than this number'),
      limit: z.number().int().min(1).max(50).default(20).describe('Maximum number of matching products to return')
    }
  }, async ({ query: rawQuery, status, low_stock_below: lowStockBelow, limit }) => {
    const queryText = cleanSearch(rawQuery);
    let request = supabase.from('products').select(PRODUCT_FIELDS, { count: 'exact' }).order('created_at', { ascending: false }).limit(limit);
    if (status === 'active') request = request.eq('status', 'active');
    if (status === 'inactive') request = request.neq('status', 'active');
    if (lowStockBelow !== undefined) request = request.lt('stock_quantity', lowStockBelow);
    if (queryText) {
      const escaped = queryText.replace(/[%_\\]/g, '');
      const { data, count, error } = await request.or(`title.ilike.%${escaped}%,product_code.ilike.%${escaped}%`);
      if (error) throw error;
      const rows = data || [];
      if (/^\d+$/.test(queryText)) {
        let numberRequest = supabase.from('products').select(PRODUCT_FIELDS).eq('admin_product_number', Number(queryText)).limit(1);
        if (status === 'active') numberRequest = numberRequest.eq('status', 'active');
        if (status === 'inactive') numberRequest = numberRequest.neq('status', 'active');
        if (lowStockBelow !== undefined) numberRequest = numberRequest.lt('stock_quantity', lowStockBelow);
        const { data: byNumber, error: numberError } = await numberRequest;
        if (numberError) throw numberError;
        rows.push(...(byNumber || []));
      }
      const unique = [...new Map(rows.map(row => [row.id, row])).values()];
      return textResult(productList(unique, count || unique.length, queryText, limit));
    }
    const { data, count, error } = await request;
    if (error) throw error;
    return textResult(productList(data || [], count || 0, lowStockBelow === undefined ? '' : `below ${lowStockBelow} available`, limit));
  });

  server.registerTool('search_orders', {
    title: 'Search orders',
    description: 'Find orders by order number, customer name, or status, or list recent orders. Returns order status, total, customer, and date.',
    inputSchema: {
      query: z.string().trim().max(100).optional().describe('Order number or customer name/phone'),
      status: z.enum(['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'canceled']).optional(),
      limit: z.number().int().min(1).max(50).default(20)
    }
  }, async ({ query: rawQuery, status, limit }) => {
    const queryText = cleanSearch(rawQuery);
    let request = supabase.from('orders').select(ORDER_FIELDS, { count: 'exact' }).order('created_at', { ascending: false }).limit(limit);
    if (status) request = request.eq('status', status);
    if (queryText) {
      const escaped = queryText.replace(/[%_\\]/g, '');
      request = request.or(`order_number.ilike.%${escaped}%,customer_name.ilike.%${escaped}%,customer_phone.ilike.%${escaped}%`);
    }
    const { data, count, error } = await request;
    if (error) throw error;
    const rows = data || [];
    if (!rows.length) return textResult('No matching orders were found.');
    return textResult(`Found ${Number(count || 0).toLocaleString('en-IN')} order(s).\n${rows.map(row => `• ${row.order_number || 'Order ID unavailable'} · ${row.status || 'status unavailable'} · ${row.customer_name || 'customer not listed'} · ${money(row.total_amount)} · ${date(row.placed_at || row.created_at)}`).join('\n')}${count > rows.length ? `\nShowing ${rows.length} most recent matches.` : ''}`);
  });

  server.registerTool('get_series_summary', {
    title: 'Series inventory summary',
    description: 'Get live imported sold and unsold record counts and the latest catalogue ID for a series code such as PRN.',
    inputSchema: { code: z.string().trim().min(2).max(12).describe('Series code, for example PRN') }
  }, async ({ code }) => {
    const normalized = code.trim().toUpperCase();
    const { data: series, error: seriesError } = await supabase.from('catalog_series').select('id,code,name').eq('code', normalized).maybeSingle();
    if (seriesError) throw seriesError;
    if (!series) return textResult(`Series ${normalized} was not found.`);
    const [total, sold, unsold, latest] = await Promise.all([
      countRows(supabase, 'series_records', [['eq', 'series_id', series.id]]),
      countRows(supabase, 'series_records', [['eq', 'series_id', series.id], ['eq', 'status', 'sold']]),
      countRows(supabase, 'series_records', [['eq', 'series_id', series.id], ['eq', 'status', 'unsold']]),
      supabase.from('series_records').select('catalogue_id').eq('series_id', series.id).order('catalogue_id', { ascending: false }).limit(1).maybeSingle()
    ]);
    if (latest.error) throw latest.error;
    return textResult(`${series.name || series.code} (${series.code})\nImported records: ${total.toLocaleString('en-IN')}\nSold: ${sold.toLocaleString('en-IN')}\nUnsold: ${unsold.toLocaleString('en-IN')}\nLatest catalogue ID: ${latest.data?.catalogue_id || 'not available'}`);
  });

  server.registerTool('get_series_records', {
    title: 'Read imported series records',
    description: 'Read imported record rows for a series, including title, catalogue ID, billing ID, status, sale status, and order date. Results are paged.',
    inputSchema: {
      code: z.string().trim().min(2).max(12).describe('Series code, for example PRN'),
      status: z.enum(['sold', 'unsold']).optional(),
      limit: z.number().int().min(1).max(100).default(25),
      offset: z.number().int().min(0).default(0)
    }
  }, async ({ code, status, limit, offset }) => {
    const { data: series, error: seriesError } = await supabase.from('catalog_series').select('id,code').eq('code', code.trim().toUpperCase()).maybeSingle();
    if (seriesError) throw seriesError;
    if (!series) return textResult(`Series ${code.toUpperCase()} was not found.`);
    let request = supabase.from('series_records').select('title,catalogue_id,billing_id,status,sale_status,order_date', { count: 'exact' }).eq('series_id', series.id).order('order_date', { ascending: false, nullsFirst: false }).order('catalogue_id', { ascending: false }).range(offset, offset + limit - 1);
    if (status) request = request.eq('status', status);
    const { data, count, error } = await request;
    if (error) throw error;
    const rows = data || [];
    if (!rows.length) return textResult('No imported rows match that series and status.');
    return textResult(`Showing ${offset + 1}–${Math.min(offset + rows.length, count || 0)} of ${Number(count || 0).toLocaleString('en-IN')} records for ${series.code}.\n${rows.map(row => `• ${row.title} · ${row.catalogue_id} · ${row.billing_id || 'N/A'} · ${row.status} · ${row.sale_status || '—'} · ${date(row.order_date)}`).join('\n')}`);
  });

  server.registerTool('search_customers', {
    title: 'Search customer accounts',
    description: 'Search admin customer accounts by name or phone number. Returns only basic account details.',
    inputSchema: {
      query: z.string().trim().max(100).optional().describe('Customer name or phone digits'),
      limit: z.number().int().min(1).max(25).default(10)
    }
  }, async ({ query: rawQuery, limit }) => {
    const queryText = cleanSearch(rawQuery);
    let request = supabase.from('customers').select('full_name,phone,created_at', { count: 'exact' }).order('created_at', { ascending: false }).limit(limit);
    if (queryText) {
      const escaped = queryText.replace(/[%_\\]/g, '');
      request = request.or(`full_name.ilike.%${escaped}%,phone.ilike.%${escaped}%`);
    }
    const { data, count, error } = await request;
    if (error) throw error;
    const rows = data || [];
    if (!rows.length) return textResult(queryText ? 'No matching customers were found.' : 'There are no customer accounts yet.');
    return textResult(`${queryText ? `Found ${count || 0} matching` : `Customers (${count || rows.length})`}:\n${rows.map(row => `• ${row.full_name || 'Name unavailable'} · ${row.phone || 'phone unavailable'} · joined ${date(row.created_at)}`).join('\n')}${count > rows.length ? `\nShowing ${rows.length} recent matches.` : ''}`);
  });

  server.registerTool('search_artists', {
    title: 'Search artists',
    description: 'Find artist names saved in the admin artist list.',
    inputSchema: { query: z.string().trim().max(100).optional().describe('Part of an artist name'), limit: z.number().int().min(1).max(50).default(20) }
  }, async ({ query: rawQuery, limit }) => {
    const queryText = cleanSearch(rawQuery);
    let request = supabase.from('artists').select('name', { count: 'exact' }).order('name').limit(limit);
    if (queryText) request = request.ilike('name', `%${queryText.replace(/[%_\\]/g, '')}%`);
    const { data, count, error } = await request;
    if (error) throw error;
    const rows = data || [];
    return textResult(rows.length ? `${queryText ? `Found ${count || 0}` : `Artists (${count || rows.length})`}: ${rows.map(row => row.name).join(', ')}${count > rows.length ? `; showing ${rows.length}.` : ''}` : 'No matching artist names were found.');
  });

  return server;
}

function productList(rows, count, queryText, limit) {
  if (!rows.length) return queryText ? `No products matched “${queryText}”.` : 'No products matched those filters.';
  const label = queryText ? `Products matching “${queryText}”` : 'Products';
  return `${label}: ${Number(count || rows.length).toLocaleString('en-IN')} match(es).\n${rows.map(row => `• ${row.title || 'Untitled'} · ${row.product_code || `ID ${row.admin_product_number || '—'}`} · ${row.status || 'status unavailable'} · ${Number(row.stock_quantity || 0).toLocaleString('en-IN')} available · ${money(row.price)}`).join('\n')}${count > limit ? `\nShowing ${rows.length} of ${Number(count).toLocaleString('en-IN')}.` : ''}`;
}
