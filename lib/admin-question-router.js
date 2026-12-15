function cleanQuery(value, stopWords) {
  return String(value || '').toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter(word => word && !stopWords.has(word))
    .join(' ')
    .trim()
    .slice(0, 100);
}

const common = new Set('how many what show find search lookup look up tell me about the is are there please can you could would do we have does from latest recent summarize summary total count number of all overall list'.split(' '));
const stopSet = words => new Set([...common, ...words.split(/\s+/)]);

export function routeAdminQuestion(question) {
  const q = String(question || '').trim();
  const lower = q.toLowerCase();
  if (!q) return { name: 'get_workspace_overview', args: {} };
  if (/\b(help|examples|what can you answer)\b/.test(lower)) return { help: true };

  if (/\b(series|catalogue id|catalogue number|imported records|records for)\b/.test(lower)) {
    const seriesWords = new Set(['id','code','for','of','totals','total','summary','records','record','data','imported','latest','show','list','rows']);
    const prefixCode = q.match(/\b([A-Z][A-Z0-9_-]{1,11})\s+series\b/)?.[1];
    const forCode = q.match(/\bseries(?:\s+(?:id|code))?\s+(?:for|of)\s+([a-z0-9_-]{2,12})/i)?.[1];
    const directCode = q.match(/\bseries(?:\s+(?:id|code))?\s+([a-z0-9_-]{2,12})/i)?.[1];
    const code = prefixCode || (forCode && !seriesWords.has(forCode.toLowerCase()) ? forCode : null)
      || (directCode && !seriesWords.has(directCode.toLowerCase()) ? directCode : null)
      || q.match(/\b(?:PRN|PRO|PRN[A-Z0-9_-]{0,8})\b/i)?.[0];
    if (!code) return { help: true, message: 'Name the series code, for example “Show PRN series totals”.' };
    if (/\b(records|titles|catalogue ids|catalogue id|show rows|list rows)\b/.test(lower)) return { name: 'get_series_records', args: { code, limit: 25, offset: 0 } };
    return { name: 'get_series_summary', args: { code } };
  }

  if (/\b(order|orders|shipment|shipments|delivery|deliveries|sales)\b/.test(lower)) {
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

  return { name: 'get_workspace_overview', args: {} };
}
