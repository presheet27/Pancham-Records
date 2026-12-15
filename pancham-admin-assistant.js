(function () {
  const formatNumber = value => Number(value || 0).toLocaleString('en-IN');
  const formatMoney = value => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

  function addStyles() {
    if (document.getElementById('pancham-assistant-styles')) return;
    const style = document.createElement('style');
    style.id = 'pancham-assistant-styles';
    style.textContent = `
      .pa-fab{position:fixed;right:26px;bottom:24px;z-index:1200;display:flex;align-items:center;gap:10px;padding:13px 18px;border:0;border-radius:999px;background:linear-gradient(120deg,#247fe6,#3e9ce7);box-shadow:0 8px 24px #183c6540;color:#fff;font-weight:750;cursor:pointer}
      .pa-fab-icon{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:#ffffff2b;font-size:17px}
      .pa-panel{position:fixed;right:26px;bottom:88px;z-index:1201;display:flex;flex-direction:column;width:min(420px,calc(100vw - 28px));height:min(610px,calc(100vh - 125px));min-height:370px;overflow:hidden;border:1px solid #dce3ed;border-radius:20px;background:#fff;box-shadow:0 18px 55px #17263c38;color:#24242b}
      .pa-panel[hidden],.pa-fab[hidden]{display:none!important}
      .pa-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:17px 18px;background:linear-gradient(120deg,#247fe6,#3e9ce7);color:#fff}
      .pa-head-title{display:flex;align-items:center;gap:11px}.pa-head h2{margin:0;font-size:16px}.pa-head p{margin:4px 0 0;font-size:12px;color:#eef6ff}
      .pa-head-icon{display:grid;place-items:center;width:38px;height:38px;border-radius:50%;background:#ffffff2b;font-size:19px}
      .pa-close{border:0;border-radius:50%;width:34px;height:34px;background:#ffffff24;color:#fff;font-size:22px;line-height:1;cursor:pointer}
      .pa-messages{flex:1;overflow:auto;padding:16px;background:#f5f7fb;scroll-behavior:smooth}
      .pa-message{max-width:91%;margin:0 0 12px;padding:11px 13px;border-radius:14px;background:#fff;box-shadow:0 2px 8px #1e35510d;font-size:13px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}
      .pa-message.user{margin-left:auto;background:#e6f1ff;color:#173c68}.pa-message.assistant{border:1px solid #e7ebf1}
      .pa-message.loading{color:#66748a;font-style:italic}.pa-suggestions{display:flex;flex-wrap:wrap;gap:7px;margin:2px 0 14px}
      .pa-suggestion{border:1px solid #d7e2ef;border-radius:999px;padding:7px 10px;background:#fff;color:#295d91;font-size:11px;cursor:pointer}
      .pa-composer{padding:12px;border-top:1px solid #e7ebf1;background:#fff}
      .pa-form{display:flex;gap:8px}.pa-input{flex:1;min-width:0;border:1px solid #d4dce7;border-radius:12px;padding:11px 12px;outline:none;color:#24242b;font-size:13px}
      .pa-input:focus{border-color:#2d86e8;box-shadow:0 0 0 3px #2d86e81b}.pa-send{border:0;border-radius:12px;padding:0 15px;background:#2d86e8;color:#fff;font-weight:750;cursor:pointer}.pa-send:disabled{opacity:.6;cursor:wait}
      .pa-footnote{margin:8px 2px 0;color:#7b8494;font-size:10px}
      @media(max-width:600px){.pa-fab{right:14px;bottom:14px;padding:11px 14px}.pa-panel{right:8px;bottom:72px;width:calc(100vw - 16px);height:min(72vh,610px);min-height:340px}}
    `;
    document.head.append(style);
  }

  function mount(supabase) {
    addStyles();
    let fab = document.getElementById('pancham-assistant-button');
    let panel = document.getElementById('pancham-assistant-panel');
    if (!fab) {
      fab = document.createElement('button');
      fab.type = 'button';
      fab.id = 'pancham-assistant-button';
      fab.className = 'pa-fab';
      fab.setAttribute('aria-label', 'Open admin data assistant');
      fab.innerHTML = '<span class="pa-fab-icon" aria-hidden="true">✦</span><span>Ask Admin Assistant</span>';
      panel = document.createElement('section');
      panel.id = 'pancham-assistant-panel';
      panel.className = 'pa-panel';
      panel.hidden = true;
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', 'Admin data assistant');
      panel.innerHTML = `
        <header class="pa-head"><div class="pa-head-title"><span class="pa-head-icon" aria-hidden="true">✦</span><div><h2>Admin Assistant</h2><p>Answers from your live workspace data</p></div></div><button type="button" class="pa-close" aria-label="Close assistant">×</button></header>
        <div class="pa-messages" id="pancham-assistant-messages" aria-live="polite"></div>
        <div class="pa-composer"><div class="pa-suggestions"><button type="button" class="pa-suggestion">How many products are active?</button><button type="button" class="pa-suggestion">Show low stock products</button><button type="button" class="pa-suggestion">Summarize orders</button><button type="button" class="pa-suggestion">Show PRN series totals</button></div><form class="pa-form"><label class="sr-only" for="pancham-assistant-input">Ask a question</label><input id="pancham-assistant-input" class="pa-input" autocomplete="off" placeholder="Ask about products, orders, or series…"><button class="pa-send" type="submit">Send</button></form><p class="pa-footnote">Read-only assistant · Uses the data your admin account can access</p></div>`;
      document.body.append(fab, panel);
      const messages = panel.querySelector('#pancham-assistant-messages');
      const input = panel.querySelector('.pa-input');
      const closePanel = () => { panel.hidden = true; fab.focus(); };
      fab.addEventListener('click', () => { panel.hidden = !panel.hidden; if (!panel.hidden) input.focus(); });
      panel.querySelector('.pa-close').addEventListener('click', closePanel);
      panel.addEventListener('click', event => {
        const prompt = event.target.closest('.pa-suggestion');
        if (prompt) { input.value = prompt.textContent; panel.querySelector('.pa-form').requestSubmit(); }
      });
      panel.querySelector('.pa-form').addEventListener('submit', async event => {
        event.preventDefault();
        const question = input.value.trim();
        if (!question || !supabase) return;
        input.value = '';
        appendMessage(messages, question, 'user');
        const waiting = appendMessage(messages, 'Checking the live workspace data…', 'assistant loading');
        panel.querySelector('.pa-send').disabled = true;
        try {
          waiting.textContent = await answerQuestion(supabase, question);
          waiting.classList.remove('loading');
        } catch (error) {
          waiting.textContent = `I couldn’t load that data: ${error.message || 'Please try again.'}`;
          waiting.classList.remove('loading');
        } finally {
          panel.querySelector('.pa-send').disabled = false;
          messages.scrollTop = messages.scrollHeight;
          input.focus();
        }
      });
      appendMessage(messages, 'Hi! Ask me about product counts, stock, orders, customers, or an imported series such as PRN. I’ll look up current database records.', 'assistant');
    }
    fab.hidden = false;
    fab.setAttribute('aria-expanded', String(!panel.hidden));
    panel.dataset.connected = 'true';
  }

  function appendMessage(container, text, kind) {
    const message = document.createElement('div');
    message.className = `pa-message ${kind}`;
    message.textContent = text;
    container.append(message);
    container.scrollTop = container.scrollHeight;
    return message;
  }

  async function loadAll(query) {
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await query.range(offset, offset + 999);
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < 1000) return rows;
    }
  }

  function cleanSearch(question, words) {
    let value = question.toLowerCase();
    for (const word of words) value = value.replace(new RegExp(`\\b${word}\\b`, 'gi'), ' ');
    return value.replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
  }

  function formatDate(value) {
    if (!value) return 'date unavailable';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat('en-IN', { day:'2-digit', month:'short', year:'numeric' }).format(date);
  }

  async function answerQuestion(supabase, question) {
    const q = question.toLowerCase();
    if (/\b(help|what can you|examples|how do i ask)\b/.test(q)) return 'Try questions like “How many active products?”, “Show low stock records”, “Find order PRWSI000123”, “Search products named Sholay”, “How many customers?”, or “Show PRN series totals”.';

    if (/\b(series|catalogue id|catalogue number|series id|imported records)\b/.test(q)) {
      const seriesRows = await loadAll(supabase.from('catalog_series').select('id,code,name').order('code'));
      const requested = cleanSearch(q, ['how','many','what','is','are','the','show','find','lookup','look','up','tell','me','about','series','series id','catalogue','id','number','imported','records','record','data','details','total','available','sold','latest','copies','copy','for','in','of','please']);
      const series = requested ? seriesRows.find(row => `${row.code} ${row.name || ''}`.toLowerCase().includes(requested)) || seriesRows.find(row => requested.split(' ').some(term => term.length > 1 && `${row.code} ${row.name || ''}`.toLowerCase().includes(term))) : null;
      if (!series && !requested && /\b(how many|count|total|all)\b/.test(q)) return `There are ${formatNumber(seriesRows.length)} series: ${seriesRows.map(row => row.code).join(', ') || 'none'}.`;
      if (!series) return `I couldn’t identify the series in that question. Available series: ${seriesRows.map(row => row.code).join(', ') || 'none'}. Ask, for example, “Show PRN series totals”.`;
      const rows = await loadAll(supabase.from('series_records').select('catalogue_id,status,sale_status,order_date').eq('series_id', series.id).order('catalogue_id'));
      const sold = rows.filter(row => String(row.status).toLowerCase() === 'sold').length;
      const available = rows.filter(row => String(row.status).toLowerCase() === 'unsold').length;
      const latest = rows.at(-1)?.catalogue_id || 'not available';
      return `${series.name || series.code} (${series.code}) has ${formatNumber(rows.length)} imported records: ${formatNumber(sold)} sold and ${formatNumber(available)} unsold. Latest catalogue ID: ${latest}.`;
    }

    if (/\b(order|orders|shipment|shipments|delivery|deliveries|sales)\b/.test(q)) {
      const rows = await loadAll(supabase.from('orders').select('order_number,status,customer_name,customer_phone,total_amount,placed_at,created_at').order('created_at', { ascending:false }));
      const ref = q.match(/\b[A-Z]{2,8}\d{4,}\b/i)?.[0];
      if (ref) {
        const order = rows.find(row => String(row.order_number || '').toLowerCase() === ref.toLowerCase());
        return order ? `Order ${order.order_number}: ${order.status || 'status unavailable'}, ${order.customer_name || 'customer not listed'}, ${formatMoney(order.total_amount)}, placed ${formatDate(order.placed_at || order.created_at)}.` : `I couldn’t find order ${ref}.`;
      }
      const status = ['pending','confirmed','processing','shipped','delivered','cancelled','canceled'].find(value => q.includes(value));
      const term = cleanSearch(q, ['how','many','what','show','find','search','look','up','tell','me','about','order','orders','shipment','shipments','delivery','deliveries','sales','summarize','summary','total','count','number','all','overall','customer','name','phone','for','with','the','is','are','please']);
      if (term && !status) {
        const matches = rows.filter(row => `${row.order_number || ''} ${row.customer_name || ''} ${row.customer_phone || ''} ${row.status || ''}`.toLowerCase().includes(term));
        return matches.length ? `Found ${formatNumber(matches.length)} order${matches.length === 1 ? '' : 's'} matching “${term}”:\n${matches.slice(0,10).map(row => `• ${row.order_number || 'Order ID unavailable'} · ${row.status || 'status unavailable'} · ${row.customer_name || 'customer not listed'} · ${formatMoney(row.total_amount)} · ${formatDate(row.placed_at || row.created_at)}`).join('\n')}${matches.length > 10 ? '\nShowing the first 10.' : ''}` : `No orders matched “${term}”.`;
      }
      const selected = status ? rows.filter(row => String(row.status || '').toLowerCase() === status) : rows;
      const statusCounts = [...new Set(rows.map(row => String(row.status || 'unknown').toLowerCase()))].sort().map(value => `${value}: ${formatNumber(rows.filter(row => String(row.status || 'unknown').toLowerCase() === value).length)}`);
      const revenue = selected.reduce((sum, row) => sum + Number(row.total_amount || 0), 0);
      return `${status ? `${status[0].toUpperCase()}${status.slice(1)} ` : ''}orders: ${formatNumber(selected.length)}${status ? `, value ${formatMoney(revenue)}` : ''}. Status totals: ${statusCounts.join(' · ') || 'no orders recorded'}.`;
    }

    if (/\b(customer|customers|user|users|phone|registered|registration)\b/.test(q)) {
      const rows = await loadAll(supabase.from('customers').select('full_name,phone,created_at').order('created_at', { ascending:false }));
      const term = cleanSearch(q, ['how','many','show','find','search','customer','customers','user','users','phone','registered','registration','name','number','for','with','the','a','an','is','are','me','please']);
      const matches = term ? rows.filter(row => `${row.full_name || ''} ${row.phone || ''}`.toLowerCase().includes(term)) : rows;
      if (term) return matches.length ? `Found ${formatNumber(matches.length)} customer${matches.length === 1 ? '' : 's'} matching “${term}”:\n${matches.slice(0,10).map(row => `• ${row.full_name || 'Name unavailable'} · ${row.phone || 'phone unavailable'} · joined ${formatDate(row.created_at)}`).join('\n')}${matches.length > 10 ? '\nShowing the first 10.' : ''}` : `No customers matched “${term}”.`;
      return `There are ${formatNumber(rows.length)} customer accounts in the database.`;
    }

    if (/\b(artist|artists|performer|performers|singer|singers|lyricist|lyricists|composer|composers)\b/.test(q)) {
      const rows = await loadAll(supabase.from('artists').select('name').order('name'));
      const term = cleanSearch(q, ['how','many','show','find','search','artist','artists','performer','performers','singer','singers','lyricist','lyricists','composer','composers','name','names','the','are','is','in','list','please']);
      const matches = term ? rows.filter(row => String(row.name || '').toLowerCase().includes(term)) : rows;
      return term ? (matches.length ? `Found ${formatNumber(matches.length)} artist name${matches.length === 1 ? '' : 's'} matching “${term}”: ${matches.slice(0,20).map(row => row.name).join(', ')}${matches.length > 20 ? ', …' : ''}.` : `No artist names matched “${term}”.`) : `There are ${formatNumber(rows.length)} artist names: ${rows.slice(0,30).map(row => row.name).join(', ')}${rows.length > 30 ? ', …' : ''}.`;
    }

    const productRows = await loadAll(supabase.from('products').select('admin_product_number,title,product_code,format,status,stock_quantity,sold_quantity,price,categories(name),catalog_series(code)').order('created_at', { ascending:false }));
    const lowStock = /\b(low stock|running low|low inventory|out of stock|out-of-stock)\b/.test(q);
    const activeOnly = /\b(active|visible|live)\b/.test(q) && !/inactive/.test(q);
    const inactiveOnly = /\binactive\b/.test(q);
    let filtered = productRows;
    if (activeOnly) filtered = filtered.filter(row => String(row.status || '').toLowerCase() === 'active');
    if (inactiveOnly) filtered = filtered.filter(row => String(row.status || '').toLowerCase() !== 'active');
    if (lowStock) filtered = filtered.filter(row => Number(row.stock_quantity || 0) < 5);
    const search = cleanSearch(q, ['how','many','what','show','find','search','look','up','tell','me','about','product','products','item','items','named','called','title','active','inactive','visible','live','stock','low','running','out','of','inventory','available','quantity','in','the','is','are','please','list','for']);
    if (search) filtered = filtered.filter(row => `${row.title || ''} ${row.product_code || ''} ${row.admin_product_number || ''} ${row.format || ''} ${row.categories?.name || ''} ${row.catalog_series?.code || ''}`.toLowerCase().includes(search));
    if (search || lowStock) {
      const description = lowStock ? `Low stock (under 5 available): ${formatNumber(filtered.length)} product${filtered.length === 1 ? '' : 's'}` : `Matching products: ${formatNumber(filtered.length)}`;
      if (!filtered.length) return `${description}. No matches found.`;
      return `${description}.\n${filtered.slice(0,10).map(row => `• ${row.title || 'Untitled'} · ${row.product_code || `ID ${row.admin_product_number || '—'}`} · ${row.status || 'status unavailable'} · ${formatNumber(row.stock_quantity)} available · ${formatMoney(row.price)}`).join('\n')}${filtered.length > 10 ? '\nShowing the first 10 matches.' : ''}`;
    }
    const status = inactiveOnly ? 'inactive' : activeOnly ? 'active' : 'all';
    const totals = filtered.reduce((result, row) => { result.stock += Number(row.stock_quantity || 0); result.sold += Number(row.sold_quantity || 0); return result; }, { stock:0, sold:0 });
    const byStatus = productRows.reduce((result, row) => { const key = String(row.status || 'unknown').toLowerCase(); result[key] = (result[key] || 0) + 1; return result; }, {});
    return `${status === 'all' ? 'Products' : `${status[0].toUpperCase()}${status.slice(1)} products`}: ${formatNumber(filtered.length)}. Available units: ${formatNumber(totals.stock)}; sold units: ${formatNumber(totals.sold)}. Product status totals: ${Object.entries(byStatus).map(([key,value]) => `${key}: ${formatNumber(value)}`).join(' · ')}.`;
  }

  function unmount() {
    const panel = document.getElementById('pancham-assistant-panel');
    const fab = document.getElementById('pancham-assistant-button');
    if (panel) panel.hidden = true;
    if (fab) fab.hidden = true;
  }

  window.panchamAdminAssistant = { mount, unmount };
})();
