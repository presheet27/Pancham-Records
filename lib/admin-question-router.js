function cleanQuery(value, stopWords) {
  return String(value || '').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/)
    .filter(word => word && !stopWords.has(word)).join(' ').trim().slice(0, 100);
}

const common = new Set('how many what show find search lookup look up tell me about details detail fields field info information the is are there please can you could would do we have does from for latest recent summarize summary total count number of all overall list saved current live data'.split(' '));
const stopSet = words => new Set([...common, ...words.split(/\s+/)]);
const tokenAfter = (text, pattern) => text.match(pattern)?.[1]?.trim();

export function routeAdminQuestion(question) {
  const q = String(question || '').trim();
  const lower = q.toLowerCase();
  if (!q) return { name: 'get_workspace_overview', args: {} };
  if (/\b(help|examples|what can you answer)\b/.test(lower)) return { help: true };
  if (/\b(dashboard|activity chart|product mix|fulfilment|fulfillment|month over month|this month|last month)\b/.test(lower)) return { name: 'get_dashboard_metrics', args: {} };

  if (/\b(series|catalogue id|catalogue number|imported records|records for)\b/.test(lower) || (/\b(PRN|PRO|PRN[A-Z0-9_-]{0,8})\b/i.test(q) && /\b(records|titles|data|summary|totals|sold|unsold)\b/.test(lower))) {
    if (/\b(series\s+(names|list)|list\s+(all\s+)?series|saved series names|series names)\b/.test(lower)) return { name: 'list_series', args: { limit: 100 } };
    const quoted = q.match(/["“']([^"”']{1,80})["”']/)?.[1];
    const named = tokenAfter(q, /\bseries\s+(?:named|called|name|code|id)\s+([\p{L}\p{N}_-]{1,80})/iu);
    const prefix = tokenAfter(q, /\b([\p{L}][\p{L}\p{N}_-]{1,80})\s+series\b/iu);
    const direct = tokenAfter(q, /\bseries\s+([\p{L}\p{N}_-]{1,80})/iu);
    const trailing = tokenAfter(q, /\b(?:for|of)\s+([\p{L}\p{N}_-]{1,80})/iu);
    const knownCode = tokenAfter(q, /\b(PRN|PRO|PRN[A-Z0-9_-]{0,8})\b/i);
    const ignored = new Set(['id','code','for','of','totals','total','summary','records','record','data','imported','latest','show','list','rows','names','name']);
    const entity = quoted || named || (prefix && !ignored.has(prefix.toLowerCase()) ? prefix : null) || (direct && !ignored.has(direct.toLowerCase()) ? direct : null) || (trailing && !ignored.has(trailing.toLowerCase()) ? trailing : null) || knownCode;
    const listIntent = /\b(names|list|all series|saved series)\b/.test(lower);
    if (!entity && listIntent) return { name: 'list_series', args: { limit: 100 } };
    if (!entity) return { help: true, message: 'Name a series or ask “Show saved series names”. Series names and IDs are both accepted.' };
    if (/\b(records|titles|catalogue ids|catalogue id|show rows|list rows|data|details)\b/.test(lower)) {
      const status = /\bunsold\b/.test(lower) ? 'unsold' : /\bsold\b/.test(lower) ? 'sold' : undefined;
      return { name: 'get_series_records', args: { code: entity, ...(status ? { status } : {}), limit: 25, offset: 0 } };
    }
    return { name: 'get_series_summary', args: { code: entity } };
  }

  if (/\b(order|orders|shipment|shipments|delivery|deliveries|sales)\b/.test(lower)) {
    if (/\b(summarize|summary|overview|breakdown|totals)\b/.test(lower) && !/\b(customer|phone|order number)\b/.test(lower)) return { name: 'get_orders_summary', args: {} };
    const status = ['pending','confirmed','processing','shipped','delivered','cancelled'].find(value => lower.includes(value));
    const orderNumber = q.match(/\b[A-Z]{2,8}\d{4,}\b/)?.[0];
    const withoutStatus = q.replace(/\b(pending|confirmed|processing|shipped|delivered|cancelled|canceled)\b/gi, ' ');
    const query = orderNumber || cleanQuery(withoutStatus, stopSet('orders order sales shipment shipments delivery deliveries status customer name phone for with by')) || undefined;
    return { name: 'search_orders', args: { ...(query ? { query } : {}), ...(status ? { status } : {}), limit: 20 } };
  }
  if (/\b(customer|customers|user|users|phone|registered|registration)\b/.test(lower)) {
    const query = cleanQuery(q, stopSet('customer customers user users phone registered registration name number')) || undefined;
    return { name: 'search_customers', args: { ...(query ? { query } : {}), limit: 10 } };
  }
  if (/\b(artist|artists|performer|performers|singer|singers|lyricist|lyricists|composer|composers)\b/.test(lower)) {
    const query = cleanQuery(q, stopSet('artist artists performer performers singer singers lyricist lyricists composer composers name names list')) || undefined;
    return { name: 'search_artists', args: { ...(query ? { query } : {}), limit: 20 } };
  }
  if (/\b(product|products|item|items|inventory|stock|available|low stock|low inventory)\b/.test(lower)) {
    const status = /\binactive\b/.test(lower) ? 'inactive' : /\b(active|visible|live)\b/.test(lower) ? 'active' : undefined;
    const thresholdMatch = lower.match(/\b(?:below|under|less than)\s+(\d+)\b/);
    const lowStock = /\b(low stock|running low|low inventory|out of stock|out-of-stock)\b/.test(lower) || Boolean(thresholdMatch);
    const lowStockBelow = thresholdMatch ? Math.min(100, Number(thresholdMatch[1])) : lowStock ? 5 : undefined;
    const queryText = q.replace(/\b(?:below|under|less than)\s+\d+\b/gi, ' ');
    const query = cleanQuery(queryText, stopSet('product products item items inventory stock available active inactive visible live low running out threshold quantity units below under less than')) || undefined;
    return { name: 'search_products', args: { ...(query ? { query } : {}), ...(status ? { status } : {}), ...(lowStockBelow === undefined ? {} : { low_stock_below: lowStockBelow }), limit: 20 } };
  }

  const sourceRules = [
    ['testimonials', /\b(testimonials?|reviews?)\b/], ['product_images', /\b(images?|photos?)\b/],
    ['categories', /\b(categories|category|genres?)\b/], ['series_records', /\b(records|catalogue|catalog)\b/]
  ];
  const source = sourceRules.find(([, pattern]) => pattern.test(lower))?.[0];
  const query = cleanQuery(q, stopSet('data field fields detail details of for source table database')) || undefined;
  return { name: 'search_workspace_data', args: { ...(source ? { source } : {}), ...(query ? { query } : {}), limit: 20 } };
}
