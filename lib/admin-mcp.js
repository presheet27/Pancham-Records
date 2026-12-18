import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

const PRODUCT_FIELDS = '*,categories(name),catalog_series(code,name)';

function textResult(text) {
  return { content: [{ type: 'text', text }] };
}

function cleanSearch(value) {
  return String(value || '').replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

async function countRows(supabase, table, filters = []) {
  let query = supabase.from(table).select('id', { count: 'exact', head: true });
  for (const [method, column, value] of filters) query = query[method](column, value);
  const { count, error } = await query;
  if (error) throw error;
  return count || 0;
}

async function findSeries(supabase, value) {
  const needle = String(value || '').trim();
  const { data, error } = await supabase.from('catalog_series').select('id,code,name');
  if (error) throw error;
  const rows = data || [];
  return rows.find(row => String(row.code || '').toLowerCase() === needle.toLowerCase())
    || rows.find(row => String(row.name || '').toLowerCase() === needle.toLowerCase())
    || rows.find(row => String(row.name || '').toLowerCase().includes(needle.toLowerCase()))
    || null;
}

function describeRows(rows) {
  const redact = /password|token|secret|credential|private_key/i;
  return rows.map((row, index) => {
    const values = Object.entries(row).filter(([key, value]) => !redact.test(key) && value !== null && value !== undefined && value !== '')
      .map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`).join(' · ');
    return `${index + 1}. ${values || 'No populated fields'}`;
  }).join('\n');
}

function monthKey(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', { timeZone:'Asia/Kolkata', year:'numeric', month:'2-digit' }).formatToParts(d);
  return `${parts.find(part => part.type === 'year').value}-${parts.find(part => part.type === 'month').value}`;
}

async function fetchAll(supabase, table, fields, orderColumn) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    let query = supabase.from(table).select(fields).range(offset, offset + 999);
    if (orderColumn) query = query.order(orderColumn, { ascending:true, nullsFirst:false });
    const { data, error } = await query;
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

async function searchTable(supabase, table, queryText, limit) {
  const matches = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from(table).select('*').range(offset, offset + 499);
    if (error) throw error;
    const rows = data || [];
    matches.push(...rows.filter(row => !queryText || Object.values(row).some(value => String(typeof value === 'object' ? JSON.stringify(value) : value ?? '').toLowerCase().includes(queryText))));
    if (matches.length >= limit || rows.length < 500) break;
  }
  return matches.slice(0, limit);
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

  server.registerTool('get_dashboard_metrics', {
    title: 'Live dashboard metrics',
    description: 'Read current live dashboard totals, month-over-month product and order counts, product mix, stock alerts, and delivery-time average.',
    inputSchema: {}
  }, async () => {
    const [products, orders] = await Promise.all([
      fetchAll(supabase, 'products', 'id,format,status,created_at,stock_quantity', 'created_at'),
      fetchAll(supabase, 'orders', 'id,status,placed_at,created_at,updated_at', 'created_at')
    ]);
    const thisMonth = monthKey(new Date());
    const [currentYear, currentMonthNumber] = thisMonth.split('-').map(Number);
    const previousDate = new Date(Date.UTC(currentYear, currentMonthNumber - 2, 1));
    const previousMonth = `${previousDate.getUTCFullYear()}-${String(previousDate.getUTCMonth() + 1).padStart(2, '0')}`;
    const countMonth = (rows, dateField) => rows.filter(row => monthKey(row[dateField]) === thisMonth).length;
    const priorMonth = (rows, dateField) => rows.filter(row => monthKey(row[dateField]) === previousMonth).length;
    const orderMonthCount = month => orders.filter(row => monthKey(row.placed_at || row.created_at) === month).length;
    const trend = (current, previous) => previous ? `${(((current - previous) / previous) * 100).toFixed(1)}% vs previous month` : current ? 'New activity this month; previous month had no rows' : 'No activity this month';
    const delivered = orders.filter(row => String(row.status || '').toLowerCase() === 'delivered').map(row => {
      const start = new Date(row.placed_at || row.created_at).getTime();
      const end = new Date(row.updated_at).getTime();
      return Number.isFinite(start) && Number.isFinite(end) && end >= start ? (end - start) / 86400000 : null;
    }).filter(value => value !== null);
    const mix = new Map();
    products.forEach(row => { const name = row.format || 'Unspecified'; mix.set(name, (mix.get(name) || 0) + 1); });
    const active = products.filter(row => String(row.status || '').toLowerCase() === 'active');
    const lowStock = active.filter(row => Number(row.stock_quantity || 0) > 0 && Number(row.stock_quantity || 0) < 5).length;
    const outOfStock = active.filter(row => Number(row.stock_quantity || 0) === 0).length;
    const pending = orders.filter(row => ['pending','confirmed','processing'].includes(String(row.status || '').toLowerCase())).length;
    return textResult([
      `Products listed: ${products.length.toLocaleString('en-IN')}`,
      `Products added this month: ${countMonth(products, 'created_at')} (${trend(countMonth(products, 'created_at'), priorMonth(products, 'created_at'))})`,
      `Total orders: ${orders.length.toLocaleString('en-IN')}`,
      `Orders this month: ${orderMonthCount(thisMonth)} (${trend(orderMonthCount(thisMonth), orderMonthCount(previousMonth))})`,
      `Average fulfilment time: ${delivered.length ? `${(delivered.reduce((sum, value) => sum + value, 0) / delivered.length).toFixed(1)} days from ${delivered.length} delivered orders` : 'no delivered orders with usable dates'}`,
      `Product mix: ${[...mix].map(([name, count]) => `${name} ${count} (${products.length ? Math.round(count / products.length * 100) : 0}%)`).join(', ') || 'no products'}`,
      `Stock alerts: ${lowStock} active products below five units; ${outOfStock} active products out of stock; ${pending} pending/confirmed/processing orders`
    ].join('\n'));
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
    let request = supabase.from('orders').select('*', { count: 'exact' }).order('created_at', { ascending: false }).limit(limit);
    if (status) request = request.eq('status', status);
    if (queryText) {
      const escaped = queryText.replace(/[%_\\]/g, '');
      request = request.or(`order_number.ilike.%${escaped}%,customer_name.ilike.%${escaped}%,customer_phone.ilike.%${escaped}%`);
    }
    const { data, count, error } = await request;
    if (error) throw error;
    const rows = data || [];
    if (!rows.length) return textResult('No matching orders were found.');
    return textResult(`Found ${Number(count || 0).toLocaleString('en-IN')} order(s).\n${describeRows(rows)}${count > rows.length ? `\nShowing ${rows.length} most recent matches.` : ''}`);
  });

  server.registerTool('get_orders_summary', {
    title: 'Live order summary',
    description: 'Summarize all currently visible orders by status and total amount, using live admin database rows.',
    inputSchema: {}
  }, async () => {
    const orders = await fetchAll(supabase, 'orders', 'id,status,total_amount', 'id');
    const statuses = new Map();
    orders.forEach(row => { const status = row.status || 'Unspecified'; statuses.set(status, (statuses.get(status) || 0) + 1); });
    const totalAmount = orders.reduce((sum, row) => sum + (Number(row.total_amount) || 0), 0);
    return textResult(`Orders: ${orders.length.toLocaleString('en-IN')}\n${[...statuses].map(([status, count]) => `${status}: ${count.toLocaleString('en-IN')}`).join('\n') || 'No orders are available.'}\nOrder amount total: ₹${totalAmount.toLocaleString('en-IN', { maximumFractionDigits:2 })}`);
  });

  server.registerTool('get_series_summary', {
    title: 'Series inventory summary',
    description: 'Get live imported sold and unsold record counts and the latest catalogue ID for a series code such as PRN.',
    inputSchema: { code: z.string().trim().min(1).max(80).describe('Series ID or name, for example 01 or PRN') }
  }, async ({ code }) => {
    const series = await findSeries(supabase, code);
    if (!series) return textResult(`Series ${code} was not found. Try “Show saved series names” to see available names.`);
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
      code: z.string().trim().min(1).max(80).describe('Series ID or name, for example 01 or PRN'),
      status: z.enum(['sold', 'unsold']).optional(),
      limit: z.number().int().min(1).max(100).default(25),
      offset: z.number().int().min(0).default(0)
    }
  }, async ({ code, status, limit, offset }) => {
    const series = await findSeries(supabase, code);
    if (!series) return textResult(`Series ${code} was not found. Try “Show saved series names” to see available names.`);
    let request = supabase.from('series_records').select('title,catalogue_id,billing_id,status,sale_status,order_date', { count: 'exact' }).eq('series_id', series.id).order('order_date', { ascending: false, nullsFirst: false }).order('catalogue_id', { ascending: false }).range(offset, offset + limit - 1);
    if (status) request = request.eq('status', status);
    const { data, count, error } = await request;
    if (error) throw error;
    const rows = data || [];
    if (!rows.length) return textResult(`No records match ${series.name || series.code}${status ? ` with status ${status}` : ''}.`);
    return textResult(`Showing ${offset + 1}–${Math.min(offset + rows.length, count || 0)} of ${Number(count || 0).toLocaleString('en-IN')} records for ${series.name || series.code} (${series.code}).\n${describeRows(rows)}`);
  });

  server.registerTool('list_series', {
    title: 'List saved series',
    description: 'List series IDs, codes, and names saved in the admin catalog.',
    inputSchema: { limit: z.number().int().min(1).max(100).default(100) }
  }, async ({ limit }) => {
    const { data, error } = await supabase.from('catalog_series').select('code,name').order('code').limit(limit);
    if (error) throw error;
    const rows = data || [];
    return textResult(rows.length ? `Saved series (${rows.length}):\n${rows.map(row => `• ${row.code} — ${row.name || row.code}`).join('\n')}` : 'There are no saved series yet.');
  });

  const workspaceSources = ['products','orders','customers','artists','catalog_series','series_records','product_images','categories','testimonials'];
  server.registerTool('search_workspace_data', {
    title: 'Search admin workspace data',
    description: 'Search live admin tables for matching rows and return their populated database fields. Read-only. Available sources: products, orders, customers, artists, catalog_series, series_records, product_images, categories, testimonials.',
    inputSchema: {
      source: z.enum(workspaceSources).optional().describe('Specific admin data table to search'),
      query: z.string().trim().max(100).optional().describe('Text to match in row values'),
      limit: z.number().int().min(1).max(50).default(20)
    }
  }, async ({ source, query: rawQuery, limit }) => {
    const queryText = cleanSearch(rawQuery).toLowerCase();
    const tables = source ? [source] : workspaceSources;
    const groups = await Promise.all(tables.map(async table => [table, await searchTable(supabase, table, queryText, limit)]));
    const nonEmpty = groups.filter(([, rows]) => rows.length);
    if (!nonEmpty.length) return textResult(queryText ? `No matching rows were found${source ? ` in ${source}` : ''}.` : 'No rows were found in the selected admin data sources.');
    return textResult(nonEmpty.map(([table, rows]) => `${table} (${rows.length}${rows.length === limit ? '+' : ''}):\n${describeRows(rows)}`).join('\n\n'));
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
    let request = supabase.from('customers').select('*', { count: 'exact' }).order('created_at', { ascending: false }).limit(limit);
    if (queryText) {
      const escaped = queryText.replace(/[%_\\]/g, '');
      request = request.or(`full_name.ilike.%${escaped}%,phone.ilike.%${escaped}%`);
    }
    const { data, count, error } = await request;
    if (error) throw error;
    const rows = data || [];
    if (!rows.length) return textResult(queryText ? 'No matching customers were found.' : 'There are no customer accounts yet.');
    return textResult(`${queryText ? `Found ${count || 0} matching` : `Customers (${count || rows.length})`}:\n${describeRows(rows)}${count > rows.length ? `\nShowing ${rows.length} recent matches.` : ''}`);
  });

  server.registerTool('search_artists', {
    title: 'Search artists',
    description: 'Find artist names saved in the admin artist list.',
    inputSchema: { query: z.string().trim().max(100).optional().describe('Part of an artist name'), limit: z.number().int().min(1).max(50).default(20) }
  }, async ({ query: rawQuery, limit }) => {
    const queryText = cleanSearch(rawQuery);
    let request = supabase.from('artists').select('*', { count: 'exact' }).order('name').limit(limit);
    if (queryText) request = request.ilike('name', `%${queryText.replace(/[%_\\]/g, '')}%`);
    const { data, count, error } = await request;
    if (error) throw error;
    const rows = data || [];
    return textResult(rows.length ? `${queryText ? `Found ${count || 0}` : `Artists (${count || rows.length})`}:\n${describeRows(rows)}${count > rows.length ? `\nShowing ${rows.length}.` : ''}` : 'No matching artist names were found.');
  });

  return server;
}

function productList(rows, count, queryText, limit) {
  if (!rows.length) return queryText ? `No products matched “${queryText}”.` : 'No products matched those filters.';
  const label = queryText ? `Products matching “${queryText}”` : 'Products';
  return `${label}: ${Number(count || rows.length).toLocaleString('en-IN')} match(es).\n${describeRows(rows)}${count > limit ? `\nShowing ${rows.length} of ${Number(count).toLocaleString('en-IN')}.` : ''}`;
}
