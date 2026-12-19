(async function () {
  document.getElementById('dashboard-view')?.classList.add('hidden');
  document.getElementById('login-view')?.classList.remove('hidden');
  const supabase = await window.panchamSupabaseReady;
  const adminDataStyle = document.createElement('style');
  adminDataStyle.textContent = '.test-record-label{display:inline-block;margin-left:6px;padding:2px 6px;border-radius:999px;background:#fff2cc;color:#805b00;font-size:10px;font-weight:700;letter-spacing:.04em}.order-status-select{max-width:140px;padding:8px;border:1px solid #ccd5e2;border-radius:8px;background:#fff;color:#29466d;font:inherit}.delete-test-order,.delete-test-user{font-size:11px;padding:8px 10px}#orders-action-message{color:#365477}';
  document.head.append(adminDataStyle);
  const login = document.getElementById('login-view');
  const dashboard = document.getElementById('dashboard-view');
  const form = document.getElementById('login-form');
  const loginCard = document.querySelector('.login-card');
  const passwordInput = document.getElementById('password');
  const passwordVisibilityToggle = document.getElementById('password-visibility-toggle');
  let catalog = [];
  let currentUser = null;
  let assistantScriptPromise;
  let activeImport = null;

  passwordVisibilityToggle?.addEventListener('click', () => {
    const visible = passwordInput.type === 'password';
    passwordInput.type = visible ? 'text' : 'password';
    passwordVisibilityToggle.textContent = visible ? 'Hide' : 'Show';
    passwordVisibilityToggle.setAttribute('aria-label', `${visible ? 'Hide' : 'Show'} password`);
    passwordVisibilityToggle.setAttribute('aria-pressed', String(visible));
  });

  function setImportLock(locked) {
    document.querySelectorAll('.sidebar .nav-item, #sign-out').forEach(control => { control.disabled = locked; });
    if (locked) {
      window.addEventListener('beforeunload', preventImportExit);
      window.addEventListener('popstate', preventImportBack);
      history.pushState({ panchamImportGuard: true }, '', location.href);
    } else {
      window.removeEventListener('beforeunload', preventImportExit);
      window.removeEventListener('popstate', preventImportBack);
      if (history.state?.panchamImportGuard) history.replaceState(null, '', location.href);
    }
  }
  function preventImportExit(event) { event.preventDefault(); event.returnValue = ''; }
  function preventImportBack() {
    if (activeImport) history.pushState({ panchamImportGuard: true }, '', location.href);
  }
  window.addEventListener('click', event => {
    if (!activeImport) return;
    const blocked = event.target.closest('.sidebar .nav-item, #sign-out');
    if (!blocked) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);

  async function runImport({ importType, file, button, fileInput, progress, status, seriesId = null }) {
    if (activeImport) return;
    let progressValue = 0;
    const update = (value, message, kind = '') => {
      progressValue = value;
      if (progress) { progress.hidden = false; progress.value = value; }
      if (status) { status.textContent = message; status.dataset.state = kind; }
    };
    if (importType === 'series' && !seriesId) {
      update(0, 'Choose the destination series before importing.', 'error');
      if (fileInput) fileInput.value = '';
      return;
    }
    activeImport = { type: importType };
    if (button) button.disabled = true;
    setImportLock(true);
    update(3, `Checking ${file.name}…`);
    let completedRows = 0;
    let totalRows = 0;
    let savedRows = 0;
    let successMessage = 'Data Imported Successfully. Refresh page to view changes.';
    try {
      const sessionResult = await supabase.auth.getSession();
      const accessToken = sessionResult.data?.session?.access_token;
      if (sessionResult.error || !accessToken) throw new Error('Your admin session has expired. Sign in again, then retry the import.');
      const fileBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('The browser could not read this file. Choose it again or save a fresh .xlsx copy.'));
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.readAsDataURL(file);
      });
      const response = await fetch('/api/admin-import-preview', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ importType, fileName: file.name, fileBase64 })
      });
      const preview = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(preview.error || (response.status === 413 ? 'The upload is too large for the import service. Keep the .xlsx workbook under 3 MB, remove unused sheets or images, and retry.' : `Workbook validation failed (HTTP ${response.status}). Check your connection and try again.`));
      const rows = preview.rows || [];
      totalRows = rows.length;
      if (!totalRows) throw new Error('No data rows were found. Add records below the column headings and try again.');

      if (importType === 'series') {
        const normalize = value => String(value ?? '').trim().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const existingCatalogueIds = new Set();
        const existingBillingIds = new Set();
        const existingTitleDates = new Set();
        const pageSize = 1000;
        let offset = 0;
        update(5, `Checking ${totalRows.toLocaleString()} records against this series…`);
        while (true) {
          const { data: existingRows, error: existingError } = await supabase.from('series_records')
            .select('catalogue_id,billing_id,title,order_date')
            .eq('series_id', seriesId)
            .order('id')
            .range(offset, offset + pageSize - 1);
          if (existingError) throw new Error(`Could not check records already saved in this series: ${existingError.message}. Check your connection and Series table permissions, then retry. No records from this file have been imported.`);
          for (const record of existingRows || []) {
            const catalogueId = normalize(record.catalogue_id);
            const billingId = normalize(record.billing_id);
            if (catalogueId) existingCatalogueIds.add(catalogueId);
            if (billingId) existingBillingIds.add(billingId);
            if (!catalogueId && !billingId) existingTitleDates.add(`${normalize(record.title)}|${record.order_date || ''}`);
          }
          if (!existingRows || existingRows.length < pageSize) break;
          offset += pageSize;
        }

        const seenCatalogueIds = new Set();
        const seenBillingIds = new Set();
        const seenTitleDates = new Set();
        const records = [];
        let skippedRows = 0;
        for (const { rowNumber, ...row } of rows) {
          const catalogueId = normalize(row.catalogue_id);
          const billingId = normalize(row.billing_id);
          const titleDate = `${normalize(row.title)}|${row.order_date || ''}`;
          const duplicate = (catalogueId && (existingCatalogueIds.has(catalogueId) || seenCatalogueIds.has(catalogueId)))
            || (billingId && (existingBillingIds.has(billingId) || seenBillingIds.has(billingId)))
            || (!catalogueId && !billingId && (existingTitleDates.has(titleDate) || seenTitleDates.has(titleDate)));
          completedRows += 1;
          if (duplicate) {
            skippedRows += 1;
          } else {
            records.push({ ...row, series_id: seriesId });
            if (catalogueId) seenCatalogueIds.add(catalogueId);
            if (billingId) seenBillingIds.add(billingId);
            if (!catalogueId && !billingId) seenTitleDates.add(titleDate);
          }
          if (completedRows % 250 === 0 || completedRows === totalRows) {
            update(10 + Math.round((completedRows / totalRows) * 20), `Checking records: ${completedRows.toLocaleString()} of ${totalRows.toLocaleString()}…`);
          }
        }
        const batchSize = 100;
        let insertedRows = 0;
        for (let batchOffset = 0; batchOffset < records.length; batchOffset += batchSize) {
          const batch = records.slice(batchOffset, batchOffset + batchSize);
          const { data: inserted, error } = await supabase.from('series_records').upsert(batch, { onConflict: 'series_id,catalogue_id', ignoreDuplicates: true }).select('id');
          if (error) throw new Error(`Database rejected Series records ${batchOffset + 1}–${Math.min(batchOffset + batch.length, records.length)}: ${error.message}. Check the Series table permissions and column types, then retry the remaining rows.`);
          const insertedCount = inserted?.length ?? batch.length;
          insertedRows += insertedCount;
          savedRows += insertedCount;
          skippedRows += batch.length - insertedCount;
          update(30 + Math.round((insertedRows / Math.max(records.length, 1)) * 68), `Adding new Series records: ${insertedRows.toLocaleString()} of ${records.length.toLocaleString()}…`);
        }
        successMessage = `Data Imported Successfully. ${savedRows.toLocaleString()} new records added; ${skippedRows.toLocaleString()} existing or duplicate rows skipped. Refresh page to view changes.`;
      } else {
        const duplicateCodes = new Set();
        for (let offset = 0; offset < rows.length; offset += 400) {
          const codes = rows.slice(offset, offset + 400).map(row => row.product_code);
          const { data, error } = await supabase.from('products').select('product_code').in('product_code', codes);
          if (error) throw new Error(`Could not check existing catalogue IDs: ${error.message}. Check your connection and try again; no product rows have been imported yet.`);
          for (const product of data || []) duplicateCodes.add(product.product_code);
        }
        if (duplicateCodes.size) throw new Error(`These catalogue IDs already exist in Products: ${[...duplicateCodes].slice(0, 12).join(', ')}${duplicateCodes.size > 12 ? ', …' : ''}. Remove or change those rows in Excel before retrying. No products have been imported.`);

        const seriesCodes = [...new Set(rows.map(row => row.series_code).filter(Boolean))];
        const seriesIds = new Map();
        for (const code of seriesCodes) {
          const { data, error } = await supabase.from('catalog_series').select('id').eq('code', code).maybeSingle();
          if (error) throw new Error(`Could not find Series “${code}”: ${error.message}. Check the Series list and retry; no products have been imported yet.`);
          if (!data) throw new Error(`Series “${code}” is not in the Series list. Add the series first or correct the Series ID in Excel. No products have been imported yet.`);
          seriesIds.set(code.toLowerCase(), data.id);
        }
        const { data: categories, error: categoriesError } = await supabase.from('categories').select('id,name,slug');
        if (categoriesError) throw new Error(`Could not load product categories: ${categoriesError.message}. Check your connection and retry; no products have been imported yet.`);
        const categoryIds = new Map((categories || []).map(category => [category.name.trim().toLowerCase(), category.id]));
        const neededCategories = [...new Set(rows.map(row => row.category).filter(Boolean))];
        for (const name of neededCategories) {
          if (categoryIds.has(name.toLowerCase())) continue;
          const slug = name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          const { data, error } = await supabase.from('categories').insert({ name, slug }).select('id').single();
          if (error) throw new Error(`Could not create category “${name}”: ${error.message}. Create or correct this category in the database, then retry. No products have been imported yet.`);
          categoryIds.set(name.toLowerCase(), data.id);
        }
        const records = rows.map(({ rowNumber, _rowError, ...row }) => {
          const slugBase = row.title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
          return {
            title: row.title, slug: `${slugBase}-${row.product_code.toLowerCase()}`,
            product_code: row.product_code, condition_type: row.condition_type,
            condition_of_cover: row.condition_of_cover, condition_of_record: row.condition_of_record,
            artist: row.artists.join(', ') || null, artists: row.artists, lyricists: row.lyricists, music_directors: row.music_directors,
            record_label: row.record_label, release_year: row.release_year, format: row.format,
            category_id: row.category ? categoryIds.get(row.category.toLowerCase()) : null,
            price: row.price, compare_at_price: row.compare_at_price, stock_quantity: row.stock_quantity,
            cover_image_url: row.cover_image_url, description: row.description, max_quantity: row.max_quantity,
            country: row.country, language: row.language, product_tag: row.product_tag,
            catalog_series_id: row.series_code ? seriesIds.get(row.series_code.toLowerCase()) : null,
            free_courier_charge: row.free_courier_charge, product_details: row.product_details, media_count: row.media_count, media: row.media, is_featured: row.is_featured,
            status: row.status, currency: 'INR'
          };
        });
        const batchSize = 50;
        for (let offset = 0; offset < records.length; offset += batchSize) {
          const batch = records.slice(offset, offset + batchSize);
          const { error } = await supabase.from('products').insert(batch);
          if (error) throw new Error(`Database rejected product rows ${offset + 1}–${Math.min(offset + batch.length, totalRows)}: ${error.message}. Fix the listed rows or database issue, then import only rows that are not already present.`);
          completedRows += batch.length;
          savedRows += batch.length;
          update(10 + Math.round((completedRows / totalRows) * 88), `Importing products: ${completedRows.toLocaleString()} of ${totalRows.toLocaleString()}…`);
        }
      }
      update(100, successMessage, 'success');
    } catch (error) {
      const message = error.message || 'The import failed. Check the workbook and your connection, then try again.';
      const partial = savedRows ? ` ${savedRows.toLocaleString()} rows were saved before the failure.` : '';
      update(progressValue, `${message}${partial}`, 'error');
    } finally {
      activeImport = null;
      setImportLock(false);
      if (button) button.disabled = false;
      if (fileInput) fileInput.value = '';
    }
  }

  async function exportProducts(button) {
    button.disabled = true;
    const originalLabel = button.textContent;
    button.textContent = 'EXPORTING…';
    try {
      const { data, error: sessionError } = await supabase.auth.getSession();
      const accessToken = data?.session?.access_token;
      if (sessionError || !accessToken) throw new Error('Your admin session has expired. Sign in again, then export.');
      const response = await fetch('/api/admin-products-export', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ search: document.getElementById('product-search')?.value || '' })
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || `The Products file could not be created (HTTP ${response.status}). Check your connection and try again.`);
      }
      const file = await response.blob();
      const objectUrl = URL.createObjectURL(file);
      const download = document.createElement('a');
      const disposition = response.headers.get('Content-Disposition') || '';
      const fileName = disposition.match(/filename="?([^";]+)"?/i)?.[1] || `Pancham-Products-${new Date().toISOString().slice(0, 10)}.xlsx`;
      download.href = objectUrl;
      download.download = fileName;
      document.body.append(download);
      download.click();
      download.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (error) {
      window.alert(error.message || 'Products could not be exported. Check your connection and try again.');
    } finally {
      button.disabled = false;
      button.textContent = originalLabel;
    }
  }

  async function enableAdminAssistant() {
    if (!window.panchamAdminAssistant) {
      if (!assistantScriptPromise) assistantScriptPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '/pancham-admin-assistant.js';
        script.onload = resolve;
        script.onerror = () => reject(new Error('Could not load the admin assistant.'));
        document.head.append(script);
      });
      await assistantScriptPromise;
    }
    window.panchamAdminAssistant.mount(supabase);
  }

  function showLogin(message = '') {
    dashboard.classList.add('hidden');
    login.classList.remove('hidden');
    let note = document.getElementById('login-message');
    if (!note) {
      note = document.createElement('p');
      note.id = 'login-message';
      note.setAttribute('role', 'status');
      note.style.cssText = 'margin:16px 0 0;color:#b42318;font-size:14px;line-height:1.5';
      loginCard.append(note);
    }
    note.textContent = message;
  }

  function loginErrorMessage(error) {
    const message = String(error?.message || '').toLowerCase();
    if (message.includes('invalid login credentials') || message.includes('invalid_credentials')) return 'Admin name or password is incorrect. Check both fields and try again.';
    if (message.includes('email not confirmed')) return 'This admin account has not been confirmed. Contact the system administrator.';
    if (message.includes('too many requests') || message.includes('rate limit')) return 'Too many sign-in attempts. Wait a few minutes, then try again.';
    if (message.includes('invalid email')) return 'Enter a valid admin email address or admin name.';
    if (message.includes('failed to fetch') || message.includes('network') || message.includes('fetcherror')) return 'Could not reach the sign-in service. Check your internet connection and try again.';
    return 'Sign in failed. Check your admin name and password, then try again.';
  }

  function showAdminLoginSuccess() {
    document.getElementById('admin-login-success')?.remove();
    const toast = document.createElement('div');
    toast.id = 'admin-login-success';
    toast.className = 'success-toast admin-login-success';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.textContent = 'Logged In Successful';
    document.body.append(toast);
    window.setTimeout(() => toast.remove(), 3500);
  }

  function displayProduct(product, index = 0) {
    return {
      id: Number.isFinite(Number(product.admin_product_number)) && Number(product.admin_product_number) > 0 ? Number(product.admin_product_number) : index + 1,
      dbId: product.id,
      status: product.status === 'active' ? 'ACTIVE' : 'INACTIVE',
      name: product.title,
      type: product.format || 'Vinyl Record',
      category: product.categories?.name || '',
      price: `₹${Number(product.price || 0).toLocaleString('en-IN')}`,
      mrp: `₹${Number(product.compare_at_price ?? product.price ?? 0).toLocaleString('en-IN')}`,
      available: Number(product.stock_quantity || 0),
      sold: Number(product.sold_quantity || 0),
      raw: product
    };
  }

  async function loadProducts(render = true) {
    const { data, error } = await supabase.from('products')
      .select('*,categories(name),catalog_series(code,name),product_images(*)')
      .order('created_at', { ascending: true });
    if (error) throw error;
    catalog = data || [];
    if (render && typeof renderProducts === 'function') renderProducts();
    return catalog;
  }

  async function loadAllRows(makeQuery) {
    const rows = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await makeQuery().range(offset, offset + pageSize - 1);
      if (error) throw error;
      const page = data || [];
      rows.push(...page);
      if (page.length < pageSize) return rows;
    }
  }

  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[char]);
  const orderRows = () => loadAllRows(() => supabase.from('orders')
    .select('id,order_number,status,customer_name,customer_email,customer_phone,total_amount,placed_at,created_at,updated_at,notes,tracking_number,payment_status')
    .order('created_at', { ascending: false }));

  function monthKey(value) {
    const date = value ? new Date(value) : null;
    return date && Number.isFinite(date.getTime()) ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}` : '';
  }

  function monthTrend(current, previous, singular, plural) {
    if (!current && !previous) return '';
    if (!previous) return `${current} ${current === 1 ? singular : plural} this month`;
    const change = Math.round(((current - previous) / previous) * 100);
    if (!change) return 'No change from last month';
    return `${change > 0 ? '↗' : '↘'} ${Math.abs(change)}% vs last month`;
  }

  function renderDashboardActivity(container, productRows, orders) {
    if (!container) return;
    const now = new Date();
    const months = Array.from({ length: 12 }, (_, index) => new Date(now.getFullYear(), now.getMonth() - 11 + index, 1));
    const labels = months.map(date => date.toLocaleDateString('en-IN', { month: 'short' }));
    const keys = months.map(monthKey);
    const productCounts = keys.map(key => productRows.filter(row => monthKey(row.created_at) === key).length);
    const orderCounts = keys.map(key => orders.filter(row => monthKey(row.placed_at || row.created_at) === key).length);
    const max = Math.max(0, ...productCounts, ...orderCounts);
    if (!max) { container.replaceChildren(); return; }
    const points = values => values.map((value, index) => `${5 + index * (710 / (values.length - 1))},${205 - (value / max) * 180}`).join(' ');
    const productLine = productCounts.some(Boolean) ? `<polyline class="activity-products" points="${points(productCounts)}"></polyline>` : '';
    const orderLine = orderCounts.some(Boolean) ? `<polyline class="activity-orders" points="${points(orderCounts)}"></polyline>` : '';
    container.innerHTML = `<svg viewBox="0 0 720 220" role="img" aria-label="Products added and orders placed over the last 12 months">${productLine}${orderLine}</svg><div class="chart-month-labels">${labels.filter((_, index) => index % 2 === 0).map(label => `<span>${label}</span>`).join('')}</div>`;
  }

  function renderProductMix(container, productRows) {
    if (!container) return;
    const colors = ['#3e788d', '#79c889', '#e5a53c', '#8d82c4', '#b2bdc6'];
    const counts = new Map();
    productRows.forEach(product => {
      const format = String(product.format || 'Other').trim() || 'Other';
      counts.set(format, (counts.get(format) || 0) + 1);
    });
    const entries = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const total = productRows.length;
    if (!total) { container.replaceChildren(); return; }
    let angle = 0;
    const segments = entries.map(([format, count], index) => {
      const end = angle + (count / total) * 360;
      const segment = `${colors[index % colors.length]} ${angle}deg ${end}deg`;
      angle = end;
      return segment;
    });
    container.innerHTML = `<div class="genre-key">${entries.map(([format, count], index) => `<p><span><i style="--mix-color:${colors[index % colors.length]}"></i>${escapeHtml(format)}</span><b>${Math.round((count / total) * 100)}%</b></p>`).join('')}</div><div class="genre-donut" role="img" aria-label="Product mix across ${entries.length} formats" style="background:conic-gradient(${segments.join(',')})"><div><strong>${total.toLocaleString('en-IN')}</strong><span>products</span></div></div>`;
  }

  async function renderAdminDashboard() {
    const dashboardRoot = contentRoot.querySelector('.admin-dashboard');
    if (!dashboardRoot) return;
    const requestId = Number(dashboardRoot.dataset.requestId || 0) + 1;
    dashboardRoot.dataset.requestId = String(requestId);
    const status = dashboardRoot.querySelector('#dashboard-data-status');
    if (status) status.textContent = '';
    try {
      const [productRows, orders] = await Promise.all([
        loadAllRows(() => supabase.from('products').select('id,title,format,status,created_at,updated_at,stock_quantity,sold_quantity,price').order('created_at', { ascending: true })),
        orderRows()
      ]);
      if (!dashboardRoot.isConnected || Number(dashboardRoot.dataset.requestId) !== requestId) return;

      const now = new Date();
      const currentMonth = monthKey(now);
      const previousMonth = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));
      const productsThisMonth = productRows.filter(row => monthKey(row.created_at) === currentMonth).length;
      const productsLastMonth = productRows.filter(row => monthKey(row.created_at) === previousMonth).length;
      const ordersThisMonth = orders.filter(row => monthKey(row.placed_at || row.created_at) === currentMonth).length;
      const ordersLastMonth = orders.filter(row => monthKey(row.placed_at || row.created_at) === previousMonth).length;
      const setMetric = (name, value, subtext = '') => {
        const card = dashboardRoot.querySelector(`[data-dashboard-metric="${name}"]`);
        if (!card) return;
        card.querySelector('strong').textContent = value;
        card.querySelector('small').textContent = subtext;
      };
      setMetric('products', productRows.length.toLocaleString('en-IN'), monthTrend(productsThisMonth, productsLastMonth, 'product added', 'products added'));
      setMetric('orders', orders.length.toLocaleString('en-IN'), monthTrend(ordersThisMonth, ordersLastMonth, 'order', 'orders'));

      const delivered = orders.filter(order => String(order.status || '').toLowerCase() === 'delivered');
      const deliveryDays = delivered.map(order => {
        const start = new Date(order.placed_at || order.created_at).getTime();
        const end = new Date(order.updated_at).getTime();
        return Number.isFinite(start) && Number.isFinite(end) && end >= start ? (end - start) / 86400000 : null;
      }).filter(value => value !== null);
      const averageDays = deliveryDays.length ? deliveryDays.reduce((sum, days) => sum + days, 0) / deliveryDays.length : null;
      setMetric('fulfilment', averageDays === null ? '—' : `${averageDays.toFixed(1)} days`, deliveryDays.length ? `From ${deliveryDays.length} delivered order${deliveryDays.length === 1 ? '' : 's'}` : '');

      renderDashboardActivity(dashboardRoot.querySelector('#dashboard-activity-chart'), productRows, orders);
      renderProductMix(dashboardRoot.querySelector('#dashboard-product-mix'), productRows);
      const activeProducts = productRows.filter(product => product.status === 'active');
      const lowStock = activeProducts.filter(product => Number(product.stock_quantity || 0) > 0 && Number(product.stock_quantity || 0) < 5).length;
      const outOfStock = activeProducts.filter(product => Number(product.stock_quantity || 0) === 0).length;
      const pendingOrders = orders.filter(order => ['pending', 'confirmed', 'processing'].includes(String(order.status || '').toLowerCase())).length;
      const alertValues = [lowStock, outOfStock, pendingOrders];
      const alertMax = Math.max(1, ...alertValues);
      [['low-stock', lowStock], ['out-stock', outOfStock], ['pending-orders', pendingOrders]].forEach(([name, value]) => {
        dashboardRoot.querySelector(`[data-dashboard-count="${name}"]`).textContent = Number(value).toLocaleString('en-IN');
        dashboardRoot.querySelector(`[data-dashboard-bar="${name}"]`).style.width = `${(Number(value) / alertMax) * 100}%`;
      });

      const topSellers = [...productRows].filter(product => Number(product.sold_quantity || 0) > 0).sort((a, b) => Number(b.sold_quantity) - Number(a.sold_quantity)).slice(0, 5);
      dashboardRoot.querySelector('#dashboard-top-sellers').innerHTML = topSellers.map(product => `<div class="admin-recent-row"><p><strong>${escapeHtml(product.title)}</strong><small>${escapeHtml(product.format || 'Product')}</small></p><b>${Number(product.sold_quantity).toLocaleString('en-IN')}</b></div>`).join('');
      const latestOrders = [...orders].sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at)).slice(0, 5);
      dashboardRoot.querySelector('#dashboard-latest-orders').innerHTML = latestOrders.map(order => `<div class="admin-recent-row"><p><strong>${escapeHtml(order.order_number || order.id.slice(0, 8))}</strong><small>${escapeHtml(order.customer_name || 'Customer')}</small></p><b>${escapeHtml(order.status || '')}</b></div>`).join('');
      const recentlyUpdated = [...productRows].sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at)).slice(0, 5);
      dashboardRoot.querySelector('#dashboard-recent-items').innerHTML = recentlyUpdated.map(product => `<div class="admin-recent-row"><span class="admin-avatar">♫</span><p><strong>${escapeHtml(product.title)}</strong><small>${escapeHtml(product.format || 'Product')}</small></p></div>`).join('');
      dashboardRoot.querySelector('[data-fulfilment-definition]')?.setAttribute('title', 'Average time from the placed date to the last updated date for orders marked delivered. The database has no separate delivered_at field.');
    } catch (error) {
      if (!dashboardRoot.isConnected || Number(dashboardRoot.dataset.requestId) !== requestId) return;
      if (status) status.textContent = `Dashboard data could not be loaded: ${error.message}`;
      dashboardRoot.querySelectorAll('.admin-metric-grid strong,.admin-metric-grid small').forEach(node => { node.textContent = ''; });
      dashboardRoot.querySelector('#dashboard-activity-chart')?.replaceChildren();
      dashboardRoot.querySelector('#dashboard-product-mix')?.replaceChildren();
    }
  }
  window.renderAdminDashboard = renderAdminDashboard;

  window.renderAdminOrders = async () => {
    contentRoot.innerHTML = `<section class="panel"><div class="panel-header"><h2>Orders</h2><button id="orders-refresh" class="section-action" type="button">REFRESH</button></div><div class="table-wrap"><table><thead><tr><th>Order ID</th><th>Customer Name</th><th>Phone No</th><th>Order Value</th><th>Order Date</th><th>Payment</th><th>Status</th><th>Order Items</th><th>Action</th></tr></thead><tbody><tr><td colspan="9">Loading orders…</td></tr></tbody></table><div class="table-footer" id="orders-table-footer"></div></div><p id="orders-action-message" role="status" aria-live="polite"></p></section>`;
    const body = contentRoot.querySelector('tbody');
    const message = contentRoot.querySelector('#orders-action-message');
    contentRoot.querySelector('#orders-refresh').addEventListener('click', () => window.renderAdminOrders());
    try {
      const orders = await orderRows();
      if (!body.isConnected) return;
      body.innerHTML = orders.length ? orders.map(order => {
        const state = String(order.status || 'pending').toLowerCase();
        const statuses = ['pending','confirmed','processing','shipped','delivered','cancelled','refunded'];
        const testRecord = String(order.notes || '').startsWith('TEST DATA:');
        return `<tr><td>${escapeHtml(order.order_number || order.id.slice(0, 8))}${testRecord ? '<small class="test-record-label">TEST</small>' : ''}</td><td>${escapeHtml(order.customer_name || '—')}<small>${escapeHtml(order.customer_email || '')}</small></td><td>${escapeHtml(order.customer_phone || '—')}</td><td>₹${Number(order.total_amount || 0).toLocaleString('en-IN')}</td><td>${order.placed_at || order.created_at ? new Date(order.placed_at || order.created_at).toLocaleString('en-IN') : '—'}</td><td>${escapeHtml(order.payment_status || 'unpaid')}</td><td><select class="order-status-select" data-order-status="${escapeHtml(order.id)}" aria-label="Update order ${escapeHtml(order.order_number || '')} status">${statuses.map(status => `<option value="${status}" ${status === state ? 'selected' : ''}>${status[0].toUpperCase()}${status.slice(1)}</option>`).join('')}</select></td><td><button type="button" class="product-open" data-order-details="${escapeHtml(order.id)}">VIEW</button></td><td>${testRecord ? `<button type="button" class="section-action delete-test-order" data-delete-test-order="${escapeHtml(order.id)}">DELETE TEST</button>` : '—'}</td></tr>`;
      }).join('') : '<tr><td colspan="9">No orders have been recorded yet.</td></tr>';
      contentRoot.querySelector('#orders-table-footer').textContent = `${orders.length.toLocaleString('en-IN')} orders`;
      body.querySelectorAll('[data-order-status]').forEach(select => select.addEventListener('change', async () => {
        const order = orders.find(row => row.id === select.dataset.orderStatus);
        const previous = order?.status || 'pending';
        select.disabled = true;
        message.textContent = 'Updating order status…';
        const { error } = await supabase.from('orders').update({ status: select.value, updated_at: new Date().toISOString() }).eq('id', select.dataset.orderStatus);
        select.disabled = false;
        if (error) {
          select.value = previous;
          message.textContent = `Order status could not be updated: ${error.message}`;
          return;
        }
        order.status = select.value;
        message.textContent = `Order ${order.order_number || order.id.slice(0, 8)} updated to ${select.options[select.selectedIndex].text}.`;
      }));
      body.querySelectorAll('[data-order-details]').forEach(button => button.addEventListener('click', async () => {
        const order = orders.find(row => row.id === button.dataset.orderDetails);
        const existing = [...body.querySelectorAll('[data-order-detail-row]')].find(row => row.dataset.orderDetailRow === button.dataset.orderDetails);
        if (existing) { existing.remove(); button.textContent = 'VIEW'; return; }
        const detailRow = document.createElement('tr');
        detailRow.dataset.orderDetailRow = button.dataset.orderDetails;
        detailRow.innerHTML = '<td colspan="9">Loading order items…</td>';
        button.closest('tr').after(detailRow);
        const { data: items, error } = await supabase.from('order_items').select('product_title,product_code,quantity,unit_price,line_total').eq('order_id', button.dataset.orderDetails).order('created_at');
        if (!detailRow.isConnected) return;
        if (error) { detailRow.innerHTML = `<td colspan="9">Order items could not be loaded: ${escapeHtml(error.message)}</td>`; return; }
        const itemSummary = items?.length ? items.map(item => `${escapeHtml(item.product_title)} × ${Number(item.quantity)} — ₹${Number(item.line_total).toLocaleString('en-IN')}`).join('<br>') : 'No item rows are attached to this order.';
        detailRow.innerHTML = `<td colspan="9"><strong>Items</strong><br>${itemSummary}${order?.tracking_number ? `<br><strong>Tracking:</strong> ${escapeHtml(order.tracking_number)}` : ''}${order?.notes ? `<br><strong>Notes:</strong> ${escapeHtml(order.notes)}` : ''}</td>`;
        button.textContent = 'HIDE';
      }));
      body.querySelectorAll('[data-delete-test-order]').forEach(button => button.addEventListener('click', async () => {
        if (!window.confirm('Delete this TEST order and its item rows?')) return;
        button.disabled = true;
        const { error } = await supabase.from('orders').delete().eq('id', button.dataset.deleteTestOrder).like('notes', 'TEST DATA:%');
        if (error) { button.disabled = false; message.textContent = `Test order could not be deleted: ${error.message}`; return; }
        message.textContent = 'Test order deleted.';
        window.renderAdminOrders();
      }));
    } catch (error) {
      if (body.isConnected) body.innerHTML = `<tr><td colspan="9">Orders could not be loaded: ${escapeHtml(error.message)}</td></tr>`;
    }
  };

  function renderProducts(query = '') {
    if (activeImport?.type === 'products') return;
    const needle = query.trim().toLowerCase();
    const filtered = catalog.filter(product => `${product.title} ${product.artist || ''} ${product.categories?.name || ''}`.toLowerCase().includes(needle));
    const rows = filtered.length ? filtered.map((product,index) => {
      const p = displayProduct(product,catalog.indexOf(product));
      const code = String(p.id).replace(/[&<>"']/g, '');
      const title = String(p.name).replace(/[&<>"']/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[char]);
      return `<tr><td>${code}</td><td><span class="${p.status === 'ACTIVE' ? 'active-pill' : 'inactive-pill'}">${p.status}</span></td><td>${title}</td><td>${p.type}</td><td>${p.category}</td><td>${p.price.replace('₹','')}</td><td>${p.mrp.replace('₹','')}</td><td>${p.available}</td><td>${p.sold}</td><td class="product-actions"><button class="product-open" type="button" data-product-edit="${product.id}">OPEN</button><button class="product-duplicate" type="button" data-product-copy="${product.id}">DUPLICATE</button></td></tr>`;
    }).join('') : '<tr><td colspan="10">Use ADD PRODUCT to create the first listing.</td></tr>';
    contentRoot.innerHTML = `<section class="panel"><div class="panel-header"><h2>Products</h2><div class="header-actions"><input id="product-search" class="search-input" type="search" placeholder="Search by Title..." value="${query.replace(/[&<>"']/g, '')}" /><div class="import-tool"><button id="product-import-trigger" class="section-action" type="button">IMPORT</button><input id="product-import-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden><progress id="product-import-progress" max="100" value="0" hidden></progress><small id="product-import-status" role="status" aria-live="polite"></small></div><button id="products-export-button" class="section-action" type="button">EXPORT EXCEL</button><button id="add-product" class="section-action" type="button">ADD PRODUCT</button></div></div><div class="table-wrap"><table><thead><tr>${['Product ID','Status','Name','Product Type','Category','Selling Price','MRP','Available','Sold','Action'].map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div></section>`;
    document.getElementById('product-search').addEventListener('input', event => renderProducts(event.target.value));
    document.getElementById('add-product').addEventListener('click', () => openProductEditor());
    document.getElementById('products-export-button').addEventListener('click', event => exportProducts(event.currentTarget));
    const productImportFile = document.getElementById('product-import-file');
    document.getElementById('product-import-trigger').addEventListener('click', () => productImportFile.click());
    productImportFile.addEventListener('change', () => {
      const file = productImportFile.files?.[0];
      if (file) runImport({ importType: 'products', file, button: document.getElementById('product-import-trigger'), fileInput: productImportFile, progress: document.getElementById('product-import-progress'), status: document.getElementById('product-import-status') });
    });
    contentRoot.querySelectorAll('[data-product-edit]').forEach(button => button.addEventListener('click', () => {
      const product = catalog.find(item => item.id === button.dataset.productEdit);
      if (product) openProductEditor(product);
    }));
    contentRoot.querySelectorAll('[data-product-copy]').forEach(button => button.addEventListener('click', () => {
      const product = catalog.find(item => item.id === button.dataset.productCopy);
      if (product) openProductEditor(product, { duplicate: true });
    }));
  }
  window.renderProducts = renderProducts;

  async function openProductEditor(product = null, { duplicate = false } = {}) {
    if (document.getElementById('pancham-product-editor')) return;
    const p = product || {};
    const editing = Boolean(product && !duplicate);
    const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[char]);
    const selected = value => (p[value] ?? '');
    const arr = value => Array.isArray(p[value]) ? p[value].join(', ') : (p[value] || '');
    const detailRows = Array.isArray(p.product_details) ? p.product_details : [];
    let productImageQueue = Array.isArray(p.product_images) ? [...p.product_images].sort((a,b) => a.display_order - b.display_order).map(image => ({ ...image, file: null, preview: image.image_url })) : [];
    document.body.insertAdjacentHTML('beforeend', `<div id="pancham-product-editor" class="product-modal-backdrop"><section class="product-modal-window" role="dialog" aria-modal="true" aria-labelledby="pancham-editor-title"><header class="product-modal-header"><h2 id="pancham-editor-title">${editing ? 'Update Product' : duplicate ? 'Duplicate Product' : 'Add Product'}</h2><button type="button" data-editor-close aria-label="Close">×</button></header><nav class="pancham-editor-stepper" aria-label="Product creation steps"><button type="button" class="active" data-editor-step="product"><span>1</span><small>Add Product</small></button><i></i><button type="button" data-editor-step="media" disabled><span>2</span><small>Media</small></button></nav><div class="product-modal-scroll"><form id="pancham-product-form" class="product-form">
      <div class="pancham-editor-banner"><strong>${editing ? 'Update Product' : duplicate ? 'Duplicate Product' : 'Create Product'}</strong><label class="switch-line"><input name="status_active" type="checkbox" ${!p.status || p.status === 'active' ? 'checked' : ''}><span>Active</span></label></div>
      <div class="pancham-editor-stage" data-stage="product"><div class="form-grid">
      <label>Condition Type<select name="condition_type" required><option value="" ${selected('condition_type') ? '' : 'selected'}>Condition Type</option><option ${selected('condition_type') === 'New' ? 'selected' : ''}>New</option><option ${selected('condition_type') === 'Preowned' ? 'selected' : ''}>Preowned</option></select></label>
      <label>Product Type<select name="format" required><option value="" ${p.format ? '' : 'selected'}>Product Type</option><option ${p.format === 'Vinyl Record' ? 'selected' : ''}>Vinyl Record</option><option ${p.format === 'Cassette' ? 'selected' : ''}>Cassette</option><option ${p.format === 'Liquid' ? 'selected' : ''}>Liquid</option><option ${p.format === 'CD' ? 'selected' : ''}>CD</option><option ${p.format === 'Other' ? 'selected' : ''}>Other</option></select></label>
      <label>Category<select name="category"><option value="">Category</option>${['Movie Sound Track','Compilation','Album'].map(name=>`<option value="${name}" ${p.categories?.name===name?'selected':''}>${name}</option>`).join('')}</select></label>
      <section class="pancham-editor-section condition-edit-grid span-all" hidden><h3>Condition Details</h3><label>Condition of Cover<input name="condition_of_cover" value="${esc(p.condition_of_cover)}"></label><label>Condition of Record<input name="condition_of_record" value="${esc(p.condition_of_record)}"></label></section>
      <label class="span-all">Title<input name="title" value="${esc(duplicate ? `${p.title || ''} (Copy)` : p.title)}" required></label>
      <label class="span-all">Description<textarea name="description" class="description">${esc(p.description)}</textarea></label>
      <section class="pancham-editor-section span-all" id="pancham-type-details" ${p.format === 'Vinyl Record' ? '' : 'hidden'}><h3>Vinyl Record Type</h3><div class="form-grid"></div></section>
      <label>Label<input name="record_label" value="${esc(p.record_label)}"></label><label>Year<input name="release_year" type="number" min="1800" max="2200" value="${esc(p.release_year)}"></label>
      <label>Series Name<select name="series_code" id="admin-series-options"><option value="">Select series</option></select></label>
      <label>Catalogue Number<input name="product_code" value="${esc(duplicate ? '' : p.product_code)}"></label>
      <label>Max Quantity<input name="max_quantity" type="number" min="0" value="${esc(p.max_quantity ?? 0)}"></label>
      <label>MRP (INR)<input name="compare_at_price" type="number" min="0" step="0.01" value="${esc(p.compare_at_price ?? 0)}"></label>
      <label>Selling Price (INR)<input name="price" type="number" min="0" step="0.01" value="${esc(p.price ?? '')}" required></label>
      <label>Quantity Available<input name="stock_quantity" type="number" min="0" value="${esc(p.stock_quantity ?? 0)}" required></label>
      <label class="artist-picker-label span-all"><div class="artist-picker" data-artist-picker><span class="artist-picker-caption">Select Artists</span><div class="artist-chip-list" data-artist-chips></div><input type="text" data-artist-search="artists" aria-label="Select Artists" autocomplete="off"><div class="artist-suggestions" data-artist-suggestions role="listbox" hidden></div></div><input type="hidden" name="artists" value="${esc(arr('artists') || p.artist)}"></label>
      <label class="artist-picker-label span-all"><div class="artist-picker" data-artist-picker><span class="artist-picker-caption">Select lyricists</span><div class="artist-chip-list" data-artist-chips></div><input type="text" data-artist-search="lyricists" aria-label="Select lyricists" autocomplete="off"><div class="artist-suggestions" data-artist-suggestions role="listbox" hidden></div></div><input type="hidden" name="lyricists" value="${esc(arr('lyricists'))}"></label>
      <label class="artist-picker-label span-all"><div class="artist-picker" data-artist-picker><span class="artist-picker-caption">Select Music Directors</span><div class="artist-chip-list" data-artist-chips></div><input type="text" data-artist-search="music_directors" aria-label="Select Music Directors" autocomplete="off"><div class="artist-suggestions" data-artist-suggestions role="listbox" hidden></div></div><input type="hidden" name="music_directors" value="${esc(arr('music_directors'))}"></label>
      <label class="span-all">Country<input name="country" value="${esc(p.country)}" placeholder="Country"></label>
      <div class="product-tag-layout span-all"><label>Language<input name="language" value="${esc(p.language)}" placeholder="Language"></label><div><span class="editor-field-heading">Product Tag</span><div class="tag-radio-options">${['Exclusive','Prebooking','Bestseller','Premium','Rare','Coming Soon','Latest Releases','On Discount','Combo'].map(tag=>`<label><input type="radio" name="product_tag" value="${tag}" ${p.product_tag===tag?'checked':''}><span>${tag}</span></label>`).join('')}</div></div></div>
      <label class="span-all">Product Images<input id="pancham-image-files" type="file" accept="image/*" multiple><small>Choose up to 10 images. The first image is the cover; use the arrows to change upload order.</small></label>
      <div id="pancham-image-preview" class="pancham-image-preview span-all"></div>
      <label class="switch-line"><input name="free_courier_charge" type="checkbox" ${p.free_courier_charge ? 'checked' : ''}> Free Courier Charge</label>
      </div>
      <section class="pancham-editor-section"><h3>Details</h3><div id="pancham-detail-rows"></div><button type="button" class="section-action" data-detail-add>ADD DETAIL</button></section>
      <section class="pancham-editor-section"><h3>Product Catalogue</h3><div class="table-wrap"><table><thead><tr><th>ID</th><th>Series ID</th><th>Catalogue ID</th><th>Status</th></tr></thead><tbody id="pancham-catalogue-rows"></tbody></table></div></section>
      <section class="pancham-editor-section"><label>Number of media sections<input name="media_count" id="pancham-media-count" type="number" min="0" max="50" value="${esc(p.media_count ?? 0)}" disabled></label><p class="editor-help">Enter how many records or discs are included in this product.</p></section>
      </div><div class="pancham-editor-stage" data-stage="media" hidden><section class="pancham-editor-section"><h3>Media</h3><div id="pancham-media-editor"></div></section></div>
      <p id="pancham-save-message" role="status"></p><div style="display:flex;justify-content:flex-end;gap:10px"><button type="button" class="section-action" data-editor-close>Cancel</button><button type="submit" class="section-action" id="pancham-save-button">${editing ? 'Save changes' : 'CREATE PRODUCT'}</button></div></form></div></section></div>`);
    const editor = document.getElementById('pancham-product-editor');
    editor.querySelectorAll('[data-editor-close]').forEach(button => button.addEventListener('click', () => editor.remove()));
    const productForm = document.getElementById('pancham-product-form');
    const saveControl = document.getElementById('pancham-save-button');
    const mediaCountControl = productForm.elements.media_count;
    const editorStages = [...productForm.querySelectorAll('[data-stage]')];
    const stepControls = [...editor.querySelectorAll('[data-editor-step]')];
    const setStage = stage => {
      editorStages.forEach(item => { item.hidden = item.dataset.stage !== stage; });
      stepControls.forEach(item => item.classList.toggle('active', item.dataset.editorStep === stage));
    };
    editor.querySelector('[data-editor-step="product"]').addEventListener('click', () => setStage('product'));
    editor.querySelector('[data-editor-step="media"]').addEventListener('click', () => { if (!editor.querySelector('[data-editor-step="media"]').disabled) setStage('media'); });
    const detailRowsRoot = document.getElementById('pancham-detail-rows');
    const typedDetailKeys = ['Vinyl Record Type','RPM','Color','Cassette Type','CD Type','Disc Count','Volume','Liquid Type'];
    const customDetails = detailRows.filter(detail => !typedDetailKeys.includes(detail.key));
    const detailRowMarkup = detail => `<div class="pancham-detail-row" data-detail-row><input data-detail-key placeholder="Key" value="${esc(detail.key)}"><textarea data-detail-value placeholder="Description">${esc(detail.description)}</textarea><button type="button" data-detail-remove aria-label="Remove detail">×</button></div>`;
    detailRowsRoot.innerHTML = customDetails.length ? customDetails.map(detailRowMarkup).join('') : detailRowMarkup({});
    productForm.querySelector('[data-detail-add]').addEventListener('click', () => { detailRowsRoot.insertAdjacentHTML('beforeend', detailRowMarkup({})); dirty = true; validateEditor(); });
    detailRowsRoot.addEventListener('click', event => { if (!event.target.closest('[data-detail-remove]')) return; event.target.closest('[data-detail-row]').remove(); dirty = true; validateEditor(); });
    let dirty = false;
    const validateEditor = () => {
      const mediaCount = Number(mediaCountControl.value || 0);
      const invalidField = productForm.querySelector(':invalid');
      const baseValid = productForm.checkValidity() && productImageQueue.length > 0;
      mediaCountControl.disabled = editing || !baseValid;
      const canContinue = mediaCount > 0;
      editor.querySelector('[data-editor-step="media"]').disabled = !canContinue;
      const reason = !productForm.checkValidity() ? `Complete the required field: ${invalidField?.labels?.[0]?.textContent.trim() || invalidField?.name || 'product information'}.` : productImageQueue.length === 0 ? 'Add at least one product image before continuing.' : mediaCount < 1 ? 'Enter at least one media section to continue.' : (Boolean(product) && !dirty) ? 'Make a change to enable Save changes.' : '';
      saveControl.disabled = Boolean(reason);
      const status = document.getElementById('pancham-save-message');
      if (status && !status.textContent.startsWith('Adding Product')) { status.textContent = reason; status.style.color = reason ? '#a35200' : ''; }
    };
    productForm.addEventListener('input', event => { if (event.target.matches('[data-artist-search]')) return; dirty = true; validateEditor(); });
    productForm.addEventListener('change', event => { if (event.target.matches('[data-artist-search]')) return; dirty = true; validateEditor(); });
    const artistsResult = await supabase.from('artists').select('name').order('name');
    let knownArtistNames = artistsResult.error ? [] : artistsResult.data.map(item => item.name);
    const seriesList = await supabase.from('catalog_series').select('code,name').order('name');
    const seriesSelect = document.getElementById('admin-series-options');
    if (seriesSelect) {
      const availableSeries = seriesList.error ? [] : (seriesList.data || []);
      const currentSeries = p.catalog_series?.code
        ? [{ code: p.catalog_series.code, name: p.catalog_series.name || p.catalog_series.code }]
        : [];
      const seriesOptions = [...availableSeries];
      for (const current of currentSeries) {
        if (!seriesOptions.some(row => row.code === current.code)) seriesOptions.push(current);
      }
      seriesSelect.innerHTML = `<option value="">Select series</option>${seriesOptions.map(row => `<option value="${esc(row.code)}">${esc(row.name || row.code)}</option>`).join('')}`;
      seriesSelect.value = p.catalog_series?.code || '';
    }
    const detailsPanel = document.querySelector('#pancham-type-details .form-grid');
    const detailValue = key => detailRows.find(row => row.key === key)?.description || '';
    const selectField = (label,name,current,options) => `<label>${label}<select name="${name}"><option value="" ${current ? '' : 'selected'}>${label}</option>${[...new Set([...(current?[current]:[]),...options])].map(value=>`<option value="${esc(value)}" ${current===value?'selected':''}>${esc(value)}</option>`).join('')}</select></label>`;
    const renderTypeFields = () => {
      const format = productForm.elements.format.value;
      document.getElementById('pancham-type-details').hidden = format !== 'Vinyl Record';
      detailsPanel.querySelectorAll('select').forEach(select => { select.required = format === 'Vinyl Record'; });
      const choices = {
        'Vinyl Record': `${selectField('Category','type_vinyl_category',detailValue('Vinyl Record Type'),['LP / 12"','EP/SP/7"','10"'])}${selectField('RPM','type_vinyl_rpm',detailValue('RPM'),['33 1/3','45','78'])}<label>Color<input name="type_vinyl_color" value="${esc(detailValue('Color') || 'Black')}" placeholder="Color"></label>`,
        'Cassette': `<div class="cassette-type-options span-all"><span>Cassette Type</span>${['Normal','Chrome','Metal'].map(value=>`<label><input type="radio" name="type_cassette" value="${value}" ${detailValue('Cassette Type')===value||(!detailValue('Cassette Type')&&value==='Normal')?'checked':''}><span>${value}</span></label>`).join('')}</div>`,
        'CD': `<label>CD Type<select name="type_cd"><option value="Audio CD" ${detailValue('CD Type') === 'Audio CD' ? 'selected' : ''}>Audio CD</option><option value="VCD" ${detailValue('CD Type') === 'VCD' ? 'selected' : ''}>VCD</option><option value="DVD" ${detailValue('CD Type') === 'DVD' ? 'selected' : ''}>DVD</option></select></label><label>Disc count<input name="type_cd_discs" type="number" min="1" value="${esc(detailValue('Disc Count') || 1)}"></label>`,
        'Liquid': `<label>Volume<input name="type_liquid_volume" value="${esc(detailValue('Volume'))}" placeholder="ml"></label><label>Liquid type<input name="type_liquid_kind" value="${esc(detailValue('Liquid Type'))}"></label>`
      };
      detailsPanel.innerHTML = choices[format] || '<p>Choose a product type to add its type details.</p>';
    };
    renderTypeFields(); productForm.elements.format.addEventListener('change', () => { renderTypeFields(); renderMediaEditor(); validateEditor(); });
    const syncConditionDetails = () => {
      const conditionDetails = productForm.querySelector('.condition-edit-grid');
      const isPreowned = productForm.elements.condition_type.value === 'Preowned';
      conditionDetails.hidden = !isPreowned;
      if (!isPreowned) {
        productForm.elements.condition_of_cover.value = '';
        productForm.elements.condition_of_record.value = '';
      }
      validateEditor();
    };
    syncConditionDetails();
    productForm.elements.condition_type.addEventListener('change', syncConditionDetails);
    const mediaEditor = document.getElementById('pancham-media-editor');
    const renderEditorTables = () => {
      document.getElementById('pancham-catalogue-rows').innerHTML = `<tr><td>${esc(p.admin_product_number || 'New')}</td><td>${esc(p.catalog_series?.code || '—')}</td><td>${esc(p.product_code || '—')}</td><td>${esc(p.status || 'Draft').toUpperCase()}</td></tr>`;
    };
    let currentMedia = Array.isArray(p.media) ? p.media : [];
    const trackMarkup = (track = {}) => `<article class="pancham-track" data-media-track><label>Track title<input data-track-title value="${esc(track.title)}"></label><label>Singers<input data-track-singers value="${esc(track.singers)}"></label><label>Lyricists<input data-track-lyricists value="${esc(track.lyricists)}"></label><label>Music directors<input data-track-directors value="${esc(track.music_directors)}"></label><label>Select Side<select data-track-side></select></label><button type="button" data-track-remove>Remove track</button></article>`;
    function renderMediaEditor() {
      const count = Math.max(0,Math.min(50,Number(mediaCountControl.value || 0)));
      const options = count === 1 ? ['A','B'] : ['A','B','C','D'];
      mediaEditor.innerHTML = Array.from({length:count},(_,i)=>{
        const media = currentMedia[i] || {};
        const tracks = Array.isArray(media.songs) && media.songs.length ? media.songs : [{}];
        return `<section class="pancham-record" data-media-record><header><strong>Record ${i+1}</strong><span>Side options: ${options.join(', ')}</span></header><label>Media title<input data-media-title value="${esc(media.title)}" placeholder="Optional record / media title"></label><div data-track-list>${tracks.map(trackMarkup).join('')}</div><button type="button" data-track-add>Add track</button></section>`;
      }).join('');
      mediaEditor.querySelectorAll('[data-track-side]').forEach(select=>{select.innerHTML=options.map(side=>`<option value="${side}">${side}</option>`).join('');});
      mediaEditor.querySelectorAll('[data-media-record]').forEach((record,index)=>record.querySelectorAll('[data-track-side]').forEach((select,trackIndex)=>{const current=currentMedia[index]?.songs?.[trackIndex]?.side;if(current&&[...select.options].some(o=>o.value===current))select.value=current;}));
      renderEditorTables();
    }
    const readMediaDraft = () => { currentMedia = [...mediaEditor.querySelectorAll('[data-media-record]')].map(record=>({title:record.querySelector('[data-media-title]').value,songs:[...record.querySelectorAll('[data-media-track]')].map(track=>({title:track.querySelector('[data-track-title]').value,singers:track.querySelector('[data-track-singers]').value,lyricists:track.querySelector('[data-track-lyricists]').value,music_directors:track.querySelector('[data-track-directors]').value,side:track.querySelector('[data-track-side]').value}))})); };
    mediaEditor.addEventListener('input',()=>{readMediaDraft();renderEditorTables();});
    mediaCountControl.addEventListener('input',()=>{readMediaDraft();dirty=true;renderMediaEditor();validateEditor();});
    renderMediaEditor();
    mediaEditor.addEventListener('click',event=>{
      const add=event.target.closest('[data-track-add]'),remove=event.target.closest('[data-track-remove]');
      if(add){add.parentElement.querySelector('[data-track-list]').insertAdjacentHTML('beforeend',trackMarkup());const select=add.parentElement.querySelector('[data-track-list] [data-track-side]:last-child');select.innerHTML=(Number(productForm.elements.media_count.value)===1?['A','B']:['A','B','C','D']).map(side=>`<option>${side}</option>`).join('');}
      if(remove)remove.closest('[data-media-track]').remove();
      if(add||remove){dirty=true;renderEditorTables();validateEditor();}
    });
    validateEditor();
    productForm.querySelectorAll('[data-artist-picker]').forEach(picker => {
      const input = picker.querySelector('[data-artist-search]');
      const hidden = picker.parentElement.querySelector(`input[name="${input.dataset.artistSearch}"]`);
      const chips = picker.querySelector('[data-artist-chips]');
      const suggestions = picker.querySelector('[data-artist-suggestions]');
      let selectedNames = (hidden.value || '').split(',').map(name => name.trim()).filter(Boolean);
      const paint = () => {
        chips.innerHTML = selectedNames.map((name,index) => `<span class="artist-chip">${esc(name)}<button type="button" data-chip-remove="${index}" aria-label="Remove ${esc(name)}">×</button></span>`).join('');
        hidden.value = selectedNames.join(', ');
        picker.classList.toggle('has-selection', selectedNames.length > 0);
      };
      const renderSuggestions = query => {
        const letters = [...query].filter(ch => /\p{L}/u.test(ch)).length;
        const matches = letters < 3 ? [] : knownArtistNames.filter(name => name.toLowerCase().includes(query.toLowerCase()));
        const exactMatch = matches.some(name => name.toLowerCase() === query.toLowerCase());
        suggestions.innerHTML = [
          ...matches.map(name => `<button type="button" class="artist-suggestion" role="option" data-artist-option="${esc(name)}">${esc(name)}</button>`),
          ...(letters >= 3 && !exactMatch ? [`${matches.length ? '' : '<div class="artist-suggestions-empty">No matching names</div>'}<button type="button" class="artist-suggestion artist-suggestion-create" data-artist-create="${esc(query)}">Add “${esc(query)}” to Artists</button>`] : [])
        ].join('');
        suggestions.hidden = letters < 3;
        picker.classList.toggle('is-open', !suggestions.hidden);
        return matches;
      };
      const selectName = name => {
        const existing = selectedNames.find(value => value.toLowerCase() === name.toLowerCase());
        const known = knownArtistNames.find(value => value.toLowerCase() === name.toLowerCase());
        if (!known || existing) { input.value = ''; renderSuggestions(''); suggestions.hidden = true; return; }
        selectedNames.push(known);
        paint(); input.value = ''; renderSuggestions(''); dirty = true; validateEditor();
      };
      const createArtistName = async rawName => {
        const name = rawName.replace(/\s+/g, ' ').trim();
        if ([...name].filter(ch => /\p{L}/u.test(ch)).length < 3) return;
        const known = knownArtistNames.find(value => value.toLowerCase() === name.toLowerCase());
        if (known) { selectName(known); return; }
        const addButton = suggestions.querySelector('[data-artist-create]');
        if (addButton) { addButton.disabled = true; addButton.textContent = 'Saving to Artists…'; }
        let error;
        try {
          ({ error } = await supabase.from('artists').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true }));
        } catch (failure) {
          error = failure;
        }
        if (error) {
          if (addButton) { addButton.disabled = false; addButton.textContent = `Could not save “${name}” — retry`; }
          return;
        }
        knownArtistNames = [...knownArtistNames, name].sort((a,b) => a.localeCompare(b));
        selectName(name);
      };
      paint();
      input.addEventListener('input', () => {
        const query = input.value.trim();
        picker.classList.toggle('is-active', Boolean(query) || selectedNames.length > 0);
        renderSuggestions(query);
      });
      input.addEventListener('focus', () => { picker.classList.add('is-active'); renderSuggestions(input.value.trim()); });
      input.addEventListener('blur', () => { setTimeout(() => { suggestions.hidden = true; picker.classList.remove('is-open'); if (!input.value.trim() && !selectedNames.length) picker.classList.remove('is-active'); }, 120); });
      suggestions.addEventListener('pointerdown', event => {
        const option = event.target.closest('[data-artist-option]');
        const create = event.target.closest('[data-artist-create]');
        if (!option && !create) return;
        event.preventDefault();
        if (create) createArtistName(create.dataset.artistCreate);
        else selectName(option.dataset.artistOption);
      });
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); const query = input.value.trim(); const matches = renderSuggestions(query); const exact = matches.find(name => name.toLowerCase() === query.toLowerCase()); if (exact) selectName(exact); else if (matches.length) selectName(matches[0]); else createArtistName(query); }
        if (event.key === 'Escape') { suggestions.hidden = true; picker.classList.remove('is-open'); }
        if (event.key === 'Backspace' && !input.value && selectedNames.length) { selectedNames.pop(); paint(); dirty = true; validateEditor(); }
      });
      input.addEventListener('change', () => { const exact = knownArtistNames.find(name => name.toLowerCase() === input.value.trim().toLowerCase()); if (exact) selectName(exact); });
      chips.addEventListener('click', event => {
        const remove = event.target.closest('[data-chip-remove]'); if (!remove) return;
        selectedNames.splice(Number(remove.dataset.chipRemove),1); paint(); picker.classList.toggle('is-active', Boolean(input.value.trim()) || selectedNames.length > 0); dirty = true; validateEditor();
      });
    });
    const imagePreview = document.getElementById('pancham-image-preview');
    const renderImageQueue = () => {
      imagePreview.innerHTML = productImageQueue.map((image,index) => `<div class="pancham-image-item"><img src="${esc(image.preview || image.image_url)}" alt="Product image ${index+1}"><strong>${index === 0 ? 'Cover image' : `Image ${index+1}`}</strong><div><button type="button" data-image-up="${index}" ${index === 0 ? 'disabled' : ''}>↑</button><button type="button" data-image-down="${index}" ${index === productImageQueue.length-1 ? 'disabled' : ''}>↓</button><button type="button" data-image-remove="${index}">Remove</button></div></div>`).join('');
    };
    renderImageQueue();
    document.getElementById('pancham-image-files').addEventListener('change', event => {
      const files = [...event.target.files];
      const room = Math.max(0, 10 - productImageQueue.length);
      files.slice(0, room).forEach(file => productImageQueue.push({ file, preview: URL.createObjectURL(file), id: null, image_url: null }));
      event.target.value = '';
      if (files.length > room) window.alert('You can add up to 10 product images.');
      renderImageQueue();
      dirty = true; validateEditor();
    });
    imagePreview.addEventListener('click', event => {
      const up = event.target.closest('[data-image-up]'), down = event.target.closest('[data-image-down]'), remove = event.target.closest('[data-image-remove]');
      const index = Number(up?.dataset.imageUp ?? down?.dataset.imageDown ?? remove?.dataset.imageRemove);
      if (up && index > 0) [productImageQueue[index-1],productImageQueue[index]] = [productImageQueue[index],productImageQueue[index-1]];
      if (down && index < productImageQueue.length-1) [productImageQueue[index+1],productImageQueue[index]] = [productImageQueue[index],productImageQueue[index+1]];
      if (remove) { const deleted = productImageQueue.splice(index,1)[0]; if (deleted?.file) URL.revokeObjectURL(deleted.preview); }
      renderImageQueue(); dirty = true; validateEditor();
    });
    productForm.addEventListener('submit', async event => {
      event.preventDefault();
      const saveButton = event.currentTarget.querySelector('[type="submit"]');
      const message = document.getElementById('pancham-save-message');
      if (!productForm.querySelector('[data-stage="product"]').hidden) {
        if (Number(mediaCountControl.value || 0) > 0 && !saveButton.disabled) setStage('media');
        return;
      }
      saveButton.disabled = true;
      message.textContent = 'Adding Product, Please Wait';
      const values = new FormData(event.currentTarget);
      const productCode = String(values.get('product_code') || '').trim() || null;
      let createdProductId = null;
      let productUpdateCompleted = false;
      let imageRowsChanged = false;
      const uploadedStoragePaths = [];
      if (!editing && productImageQueue.length === 0) { message.textContent = 'Add at least one product image before saving.'; saveButton.disabled = false; return; }
      const categoryName = String(values.get('category') || '').trim();
      let categoryId = p.category_id || null;
      try {
        if (productCode) {
          let existingProductQuery = supabase.from('products').select('id').eq('product_code', productCode);
          if (editing) existingProductQuery = existingProductQuery.neq('id', product.id);
          const { data: existingProduct, error: productCodeLookupError } = await existingProductQuery.maybeSingle();
          if (productCodeLookupError) throw productCodeLookupError;
          if (existingProduct) throw new Error(`Catalogue Number “${productCode}” is already in use. Enter a unique Catalogue Number, or leave it blank.`);
        }
        if (categoryName) {
          const { data: existing, error: lookupError } = await supabase.from('categories').select('id').eq('name', categoryName).maybeSingle();
          if (lookupError) throw lookupError;
          if (existing) categoryId = existing.id;
          else {
            const { data: added, error: categoryError } = await supabase.from('categories').insert({ name: categoryName, slug: categoryName.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') }).select('id').single();
            if (categoryError) throw categoryError;
            categoryId = added.id;
          }
        }
        const title = String(values.get('title')).trim();
        const slug = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const payload = {
          ...(editing ? {} : { id: crypto.randomUUID() }),
          title,
          slug: product ? (p.slug || slug) : `${slug}-${Date.now().toString(36)}`,
          product_code: productCode,
          condition_type: String(values.get('condition_type') || ''),
          condition_of_cover: String(values.get('condition_of_cover') || '').trim() || null,
          condition_of_record: String(values.get('condition_of_record') || '').trim() || null,
          artist: String(values.get('artists') || '').split(',').map(x => x.trim()).filter(Boolean).join(', ') || null,
          artists: String(values.get('artists') || '').split(',').map(x => x.trim()).filter(Boolean),
          lyricists: String(values.get('lyricists') || '').split(',').map(x => x.trim()).filter(Boolean),
          music_directors: String(values.get('music_directors') || '').split(',').map(x => x.trim()).filter(Boolean),
          record_label: String(values.get('record_label') || '').trim() || null,
          release_year: values.get('release_year') ? Number(values.get('release_year')) : null,
          format: String(values.get('format') || 'Vinyl Record'),
          category_id: categoryId,
          price: Number(values.get('price')),
          compare_at_price: values.get('compare_at_price') ? Number(values.get('compare_at_price')) : null,
          stock_quantity: Number(values.get('stock_quantity')),
          cover_image_url: productImageQueue[0]?.image_url || String(values.get('cover_image_url') || '').trim() || null,
          description: String(values.get('description') || '').trim() || null,
          max_quantity: Number(values.get('max_quantity') || 0),
          country: String(values.get('country') || '').trim() || null,
          language: String(values.get('language') || '').trim() || null,
          product_tag: String(values.get('product_tag') || '').trim() || null,
          free_courier_charge: values.get('free_courier_charge') === 'on',
          product_details: [...detailRowsRoot.querySelectorAll('[data-detail-row]')].map(row => ({key:row.querySelector('[data-detail-key]').value.trim(),description:row.querySelector('[data-detail-value]').value.trim()})).filter(detail => detail.key || detail.description),
          media_count: Number(mediaCountControl.value || 0),
          media: [...mediaEditor.querySelectorAll('[data-media-record]')].map(record=>({title:record.querySelector('[data-media-title]').value.trim(),songs:[...record.querySelectorAll('[data-media-track]')].map(track=>({title:track.querySelector('[data-track-title]').value.trim(),singers:track.querySelector('[data-track-singers]').value.trim(),lyricists:track.querySelector('[data-track-lyricists]').value.trim(),music_directors:track.querySelector('[data-track-directors]').value.trim(),side:track.querySelector('[data-track-side]').value})).filter(song=>song.title||song.singers||song.lyricists||song.music_directors)})),
          is_featured: editing ? Boolean(p.is_featured) : false,
          status: values.has('status_active') ? 'active' : 'inactive',
          currency: 'INR',
          admin_product_number: editing ? p.admin_product_number : undefined
        };
        payload.product_details = payload.product_details.filter(detail => !typedDetailKeys.includes(detail.key));
        const typeDetails = { 'Vinyl Record Type':values.get('type_vinyl_category'),'RPM':values.get('type_vinyl_rpm'),'Color':values.get('type_vinyl_color'),'Cassette Type':values.get('type_cassette'),'CD Type':values.get('type_cd'),'Disc Count':values.get('type_cd_discs'),'Volume':values.get('type_liquid_volume'),'Liquid Type':values.get('type_liquid_kind') };
        Object.entries(typeDetails).forEach(([key,value]) => { if (value !== null && String(value).trim()) payload.product_details.push({key,description:String(value).trim()}); });
        const seriesCode = String(values.get('series_code') || '').trim();
        if (seriesCode) {
          const { data: series, error: seriesError } = await supabase.from('catalog_series').select('id').eq('code', seriesCode).maybeSingle();
          if (seriesError) throw seriesError;
          if (!series) throw new Error(`Series “${seriesCode}” is not in the Series list yet.`);
          payload.catalog_series_id = series.id;
        } else payload.catalog_series_id = null;
        let productId = product?.id || payload.id;
        if (editing) {
          const result = await supabase.from('products').update(payload).eq('id', product.id).select('id').maybeSingle();
          if (result.error) throw result.error;
          if (!result.data) throw new Error('The product was not updated. It may have been deleted or your admin access may have expired. Reload the Products list and try again.');
          productUpdateCompleted = true;
        } else {
          createdProductId = productId;
          const result = await supabase.from('products').insert(payload).select('id').single();
          if (result.error) throw result.error;
          productId = result.data.id || productId;
        }
        const savedImages = [];
        for (let index = 0; index < productImageQueue.length; index += 1) {
          const item = productImageQueue[index];
          let imageUrl = item.image_url;
          if (item.file) {
            const safeName = item.file.name.replace(/[^a-zA-Z0-9._-]+/g, '-');
            const path = `${productId}/${Date.now()}-${index}-${safeName}`;
            const { error: uploadError } = await supabase.storage.from('product-images').upload(path, item.file, { upsert: true });
            if (uploadError) throw uploadError;
            uploadedStoragePaths.push(path);
            imageUrl = supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl;
          }
          if (imageUrl) savedImages.push({ product_id: productId, image_url: imageUrl, alt_text: `${payload.title} image ${index + 1}`, display_order: index });
        }
        if (editing) { const { error: clearError } = await supabase.from('product_images').delete().eq('product_id', productId); if (clearError) throw clearError; imageRowsChanged = true; }
        if (savedImages.length) {
          const { error: imageError } = await supabase.from('product_images').insert(savedImages);
          if (imageError) throw imageError;
          const { data: cover, error: coverError } = await supabase.from('products').update({ cover_image_url: savedImages[0].image_url }).eq('id', productId).select('id').maybeSingle();
          if (coverError) throw coverError;
          if (!cover) throw new Error('The product cover image was not saved. Reload the product and try again.');
        }
        const names = [...new Set([...payload.artists, ...payload.lyricists, ...payload.music_directors])];
        for (const name of names) {
          const { error: artistError } = await supabase.from('artists').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true });
          if (artistError) throw artistError;
        }
        await loadProducts();
        const savedProduct = catalog.find(item => item.id === productId);
        editor.remove();
        if (!editing && savedProduct) { window.alert('Product added Successfully'); openProductEditor(savedProduct); }
      } catch (error) {
        const rollbackErrors = [];
        if (!editing && createdProductId) {
          try {
            const { error: imageRowsError } = await supabase.from('product_images').delete().eq('product_id', createdProductId);
            const { error: productRowError } = await supabase.from('products').delete().eq('id', createdProductId);
            if (imageRowsError) rollbackErrors.push(imageRowsError.message);
            if (productRowError) rollbackErrors.push(productRowError.message);
            if (uploadedStoragePaths.length) {
              const { error: storageError } = await supabase.storage.from('product-images').remove(uploadedStoragePaths);
              if (storageError) rollbackErrors.push(storageError.message);
            }
          } catch (cleanupFailure) {
            rollbackErrors.push(cleanupFailure.message || 'Product cleanup failed.');
          }
        } else if (editing) {
          try {
            if (imageRowsChanged) {
              const { error: clearError } = await supabase.from('product_images').delete().eq('product_id', product.id);
              if (clearError) rollbackErrors.push(clearError.message);
              const oldImages = (p.product_images || []).map(({ image_url, alt_text, display_order }) => ({ product_id: product.id, image_url, alt_text, display_order }));
              if (oldImages.length) {
                const { error: restoreImagesError } = await supabase.from('product_images').insert(oldImages);
                if (restoreImagesError) rollbackErrors.push(restoreImagesError.message);
              }
            }
            if (productUpdateCompleted) {
              const previousProduct = Object.fromEntries(Object.keys(payload).filter(key => key !== 'id' && payload[key] !== undefined).map(key => [key, p[key] ?? null]));
              const { data: restored, error: restoreError } = await supabase.from('products').update(previousProduct).eq('id', product.id).select('id').maybeSingle();
              if (restoreError) rollbackErrors.push(restoreError.message);
              else if (!restored) rollbackErrors.push('The previous product details could not be restored.');
            }
            if (uploadedStoragePaths.length) {
              const { error: storageError } = await supabase.storage.from('product-images').remove(uploadedStoragePaths);
              if (storageError) rollbackErrors.push(storageError.message);
            }
          } catch (cleanupFailure) {
            rollbackErrors.push(cleanupFailure.message || 'Product update cleanup failed.');
          }
        }
        const duplicateCodeError = error.code === '23505' && /product_code_key/i.test(String(error.message || ''));
        const rowSecurityError = error.code === '42501' || /row-level security/i.test(String(error.message || ''));
        const failureMessage = duplicateCodeError
          ? `Catalogue Number “${productCode}” is already in use. Enter a unique Catalogue Number, or leave it blank.`
          : rowSecurityError
            ? 'The database rejected this save. Confirm you are signed in to the approved admin account, then try again.'
            : error.message || 'Could not save this product.';
        message.textContent = rollbackErrors.length ? `${failureMessage} Cleanup also failed: ${rollbackErrors.join('; ')}` : failureMessage;
        message.style.color = '#b42318';
        saveButton.disabled = false;
      }
    });
  }
  window.openAddProductModal = () => openProductEditor();

  window.renderAdminLookup = async key => {
    const isArtists = key === 'artists';
    const title = isArtists ? 'Artists' : 'Series';
    const table = isArtists ? 'artists' : 'catalog_series';
    const columnCount = isArtists ? 3 : 6;
    const esc = escapeHtml;
    let currentSeriesRows = [];
    const nextSeriesCode = seriesRows => {
      const codes = new Set(seriesRows.map(row => String(row.code || '')));
      const numericCodes = [...codes].filter(code => /^\d+$/.test(code)).map(Number);
      let next = Math.max(0, ...numericCodes) + 1;
      let code = String(next).padStart(2, '0');
      while (codes.has(code)) code = String(++next).padStart(2, '0');
      return code;
    };
    contentRoot.innerHTML = `<section class="panel"><div class="panel-header"><h2>${title}</h2><div class="header-actions">${isArtists ? '' : `<select id="series-import-target" aria-label="Choose destination series"><option value="">Select destination series</option></select><div class="import-tool"><button id="series-import-trigger" class="section-action" type="button">IMPORT</button><input id="series-import-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden><progress id="series-import-progress" max="100" value="0" hidden></progress><small id="series-import-status" role="status" aria-live="polite"></small></div>`}<button id="lookup-add" class="section-action" type="button">ADD ${isArtists ? 'ARTIST' : 'SERIES'}</button></div></div><div class="table-wrap"><table><thead><tr>${(isArtists ? ['ID','Name','Action'] : ['ID','Series Name','Copies Available','Copies Sold','Latest Copy ID','Action']).map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody><tr><td colspan="${columnCount}">Loading ${title.toLowerCase()}…</td></tr></tbody></table></div></section>`;
    const body = contentRoot.querySelector('tbody');
    const load = async () => {
      body.innerHTML = `<tr><td colspan="${columnCount}">Loading ${title.toLowerCase()}…</td></tr>`;
      const requestController = new AbortController();
      const timeoutId = setTimeout(() => requestController.abort(), 12000);
      try {
        const { data, error } = await supabase.from(table)
          .select(isArtists ? 'id,name,created_at' : 'id,code,name,is_active,next_serial_number')
          .order(isArtists ? 'created_at' : 'code', { ascending: true })
          .order('id', { ascending: true })
          .abortSignal(requestController.signal);
        if (error) throw error;
        if (!body.isConnected) return;
        const rows = data || [];
        if (!isArtists) {
          currentSeriesRows = rows;
          const target = contentRoot.querySelector('#series-import-target');
          if (target) target.innerHTML = `<option value="">Select destination series</option>${rows.map(row => `<option value="${esc(row.id)}">${esc(row.code)} — ${esc(row.name || row.code)}</option>`).join('')}`;
        }
        const seriesProducts = isArtists ? [] : catalog;
        const importedBySeries = new Map();
        if (!isArtists) {
          for (let offset = 0; ; offset += 1000) {
            const { data: batch, error: recordsError } = await supabase.from('series_records')
              .select('series_id,catalogue_id,status,order_date')
              .order('order_date', { ascending: false, nullsFirst: false })
              .order('catalogue_id', { ascending: false })
              .order('series_id')
              .range(offset, offset + 999)
              .abortSignal(requestController.signal);
            if (recordsError) throw recordsError;
            for (const record of batch || []) {
              if (!importedBySeries.has(record.series_id)) importedBySeries.set(record.series_id, []);
              importedBySeries.get(record.series_id).push(record);
            }
            if (!batch || batch.length < 1000) break;
          }
        }
        body.innerHTML = rows.length ? rows.map((row,index) => isArtists
        ? `<tr><td>${index + 1}</td><td>${esc(row.name)}</td><td><button class="row-danger" type="button" data-id="${row.id}">DELETE</button></td></tr>`
        : (() => { const copies=seriesProducts.filter(product=>product.catalog_series_id===row.id); const imported=importedBySeries.get(row.id)||[]; const hasImported=imported.length>0; const available=hasImported?imported.filter(record=>String(record.status).toLowerCase()==='unsold').length:copies.reduce((sum,item)=>sum+Number(item.stock_quantity||0),0); const sold=hasImported?imported.filter(record=>String(record.status).toLowerCase()==='sold').length:copies.reduce((sum,item)=>sum+Number(item.sold_quantity||0),0); const latestImported=imported[0]; const latestProduct=[...copies].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at))[0]; return `<tr><td>${esc(row.code)}</td><td>${esc(row.name || row.code)}</td><td>${available}</td><td>${sold}</td><td>${esc(latestImported?.catalogue_id || latestProduct?.product_code || latestProduct?.admin_product_number || '—')}</td><td><button class="row-primary" type="button" data-series-open="${esc(row.code)}">OPEN</button></td></tr>`; })()).join('') : `<tr><td colspan="${columnCount}">No ${title.toLowerCase()} have been added yet.</td></tr>`;
        body.querySelectorAll('.row-danger').forEach(button => button.addEventListener('click', async () => {
          const row = rows.find(item => item.id === button.dataset.id);
          if (!row || !window.confirm(`Delete ${isArtists ? 'artist' : 'series'} “${isArtists ? row.name : row.code}”?`)) return;
          let deleted, deleteError;
          try {
            ({ data: deleted, error: deleteError } = await supabase.from(table).delete().eq('id', row.id).select('id').maybeSingle());
          } catch (failure) { deleteError = failure; }
          if (deleteError) window.alert(deleteError.message);
          else if (!deleted) window.alert('Nothing was deleted. The row may already be gone or your admin access may have expired.');
          else load();
        }));
        body.querySelectorAll('[data-series-open]').forEach(button => button.addEventListener('click', () => {
          if (document.getElementById('pancham-series-details-modal')) return;
          const target = new URL('/series-details.html', window.location.origin);
          target.searchParams.set('series', button.dataset.seriesOpen);
          target.searchParams.set('embedded', '1');
          const modal = document.createElement('div');
          modal.id = 'pancham-series-details-modal';
          modal.className = 'product-modal-backdrop';
          modal.innerHTML = `<section class="product-modal-window series-details-window" role="dialog" aria-modal="true" aria-labelledby="pancham-series-details-title"><header class="product-modal-header"><h2 id="pancham-series-details-title">Series details</h2><button type="button" data-series-details-close aria-label="Close series details">×</button></header><iframe class="series-details-frame" title="Series details" src="${esc(target.href)}"></iframe></section>`;
          document.body.append(modal);
          const closeModal = () => modal.remove();
          modal.querySelector('[data-series-details-close]').addEventListener('click', closeModal);
          modal.addEventListener('click', event => { if (event.target === modal) closeModal(); });
          modal.querySelector('[data-series-details-close]').focus();
        }));
      } catch (error) {
        if (!body.isConnected) return;
        const message = requestController.signal.aborted ? 'The request timed out. Check your connection and retry.' : error.message || 'Please try again.';
        body.innerHTML = `<tr><td colspan="${columnCount}">Could not load ${title.toLowerCase()}: ${esc(message)} <button type="button" data-lookup-retry>RETRY</button></td></tr>`;
        body.querySelector('[data-lookup-retry]')?.addEventListener('click', load);
      } finally {
        clearTimeout(timeoutId);
      }
    };
    if (!isArtists) {
      const seriesFile = contentRoot.querySelector('#series-import-file');
      contentRoot.querySelector('#series-import-trigger').addEventListener('click', () => {
        if (!contentRoot.querySelector('#series-import-target').value) {
          const status = contentRoot.querySelector('#series-import-status');
          status.textContent = 'Choose the destination series before importing.';
          status.dataset.state = 'error';
          return;
        }
        seriesFile.click();
      });
      seriesFile.addEventListener('change', () => {
        const file = seriesFile.files?.[0];
        if (file) runImport({ importType: 'series', file, button: contentRoot.querySelector('#series-import-trigger'), fileInput: seriesFile, progress: contentRoot.querySelector('#series-import-progress'), status: contentRoot.querySelector('#series-import-status'), seriesId: contentRoot.querySelector('#series-import-target').value });
      });
    }
    contentRoot.querySelector('#lookup-add').addEventListener('click', async () => {
      if (isArtists) {
        const name = window.prompt('Artist name');
        if (!name?.trim()) return;
        if ([...name.trim()].filter(ch => /\p{L}/u.test(ch)).length < 3) return window.alert('Artist names must contain at least 3 letters.');
        const { error } = await supabase.from('artists').upsert({ name: name.trim() }, { onConflict: 'name', ignoreDuplicates: true });
        if (error) window.alert(error.message); else load();
      } else {
        if (document.getElementById('pancham-series-editor')) return;
        document.body.insertAdjacentHTML('beforeend', `<div id="pancham-series-editor" class="product-modal-backdrop"><section class="product-modal-window" role="dialog" aria-modal="true" aria-labelledby="pancham-series-title" style="width:min(520px,96vw);max-height:none"><header class="product-modal-header"><h2 id="pancham-series-title">Add Series</h2><button type="button" data-series-close aria-label="Close">×</button></header><form id="pancham-series-form" class="product-form" style="padding:22px"><label>Series Name<input name="name" maxlength="80" autocomplete="off" placeholder="Series Name" required></label><p id="pancham-series-message" role="status" style="margin:0;color:#b42318"></p><div style="display:flex;justify-content:flex-end;gap:10px"><button type="button" class="section-action" data-series-close>Cancel</button><button type="submit" class="section-action solid" disabled>ADD SERIES</button></div></form></section></div>`);
        const editor = document.getElementById('pancham-series-editor');
        const seriesForm = editor.querySelector('#pancham-series-form');
        const nameInput = seriesForm.elements.name;
        const message = seriesForm.querySelector('#pancham-series-message');
        const submit = seriesForm.querySelector('[type="submit"]');
        const letterCount = value => [...value].filter(character => /\p{L}/u.test(character)).length;
        const close = () => editor.remove();
        editor.querySelectorAll('[data-series-close]').forEach(button => button.addEventListener('click', close));
        editor.addEventListener('click', event => { if (event.target === editor) close(); });
        nameInput.addEventListener('input', () => { submit.disabled = letterCount(nameInput.value.trim()) < 3; });
        seriesForm.addEventListener('submit', async event => {
          event.preventDefault();
          const name = nameInput.value.trim();
          if (letterCount(name) < 3) { message.textContent = 'Enter at least 3 letters in the series name.'; submit.disabled = true; nameInput.focus(); return; }
          submit.disabled = true;
          message.textContent = 'Saving series…';
          message.style.color = '#52647a';
          try {
            let code = nextSeriesCode(currentSeriesRows);
            let saved = false;
            for (let attempt = 0; attempt < 3 && !saved; attempt += 1) {
              const { error } = await supabase.from('catalog_series').insert({ code, name, is_active: true });
              if (!error) { saved = true; break; }
              if (error.code !== '23505') throw error;
              const { data: latestRows, error: refreshError } = await supabase.from('catalog_series').select('code');
              if (refreshError) throw refreshError;
              code = nextSeriesCode(latestRows || []);
            }
            if (!saved) throw new Error('A series was added at the same time. Please try again.');
            close();
            await load();
          } catch (error) {
            message.textContent = error.message || 'Could not add this series.';
            message.style.color = '#b42318';
            submit.disabled = letterCount(nameInput.value.trim()) < 3;
          }
        });
        nameInput.focus();
      }
    });
    load();
  };

  window.renderAdminUsers = async () => {
    contentRoot.innerHTML = `<section class="panel"><div class="panel-header"><h2>Users</h2><div class="header-actions"><button id="refresh-users" class="section-action" type="button">REFRESH</button><button id="export-users" class="section-action" type="button">EXPORT</button></div></div><div class="table-wrap"><table><thead><tr><th>User ID</th><th>Name</th><th>Email</th><th>Phone No</th><th>Account</th><th>Registration Date / Time</th><th>Action</th></tr></thead><tbody><tr><td colspan="7">Loading users…</td></tr></tbody></table><div class="table-footer" id="users-table-footer"></div></div></section>`;
    const body = contentRoot.querySelector('tbody');
    document.getElementById('refresh-users').addEventListener('click', () => window.renderAdminUsers());
    const { data, error } = await supabase.from('customers').select('id,full_name,email,phone,status,auth_user_id,created_at').order('created_at', { ascending: false });
    if (error) { body.innerHTML = `<tr><td colspan="7">${esc(error.message)}</td></tr>`; return; }
    body.innerHTML = data.length ? data.map(row => {
      const testRecord = String(row.email || '').startsWith('test.pancham+');
      return `<tr><td>${esc(row.id.slice(0,8))}${testRecord ? '<small class="test-record-label">TEST</small>' : ''}</td><td>${esc(row.full_name)}</td><td>${esc(row.email || '—')}</td><td>${esc(row.phone || '—')}</td><td>${row.auth_user_id ? 'Registered' : 'Guest profile'} · ${esc(row.status)}</td><td>${new Date(row.created_at).toLocaleString('en-IN')}</td><td>${testRecord ? `<button type="button" class="section-action delete-test-user" data-delete-test-user="${esc(row.id)}">DELETE TEST</button>` : '—'}</td></tr>`;
    }).join('') : '<tr><td colspan="7">No customer accounts have been registered yet.</td></tr>';
    document.getElementById('users-table-footer').textContent = `${data.length.toLocaleString('en-IN')} users`;
    document.getElementById('export-users').addEventListener('click', () => {
      const csv = [['User ID','Name','Email','Phone','Account','Registered'], ...data.map(r => [r.id,r.full_name,r.email || '',r.phone || '',r.auth_user_id ? 'Registered' : 'Guest profile',r.created_at])].map(row => row.map(v => `"${String(v).replaceAll('"','""')}"`).join(',')).join('\r\n');
      const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); link.download = 'pancham-users.csv'; link.click(); URL.revokeObjectURL(link.href);
    });
    body.querySelectorAll('[data-delete-test-user]').forEach(button => button.addEventListener('click', async () => {
      if (!window.confirm('Delete this TEST customer profile?')) return;
      button.disabled = true;
      const { error } = await supabase.from('customers').delete().eq('id', button.dataset.deleteTestUser).like('email', 'test.pancham+%');
      if (error) { button.disabled = false; window.alert(`Test profile could not be deleted: ${error.message}`); return; }
      window.renderAdminUsers();
    }));
  };

  window.renderAdminSeriesDetail = async code => {
    const clean = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[char]);
    pageTitle.textContent = code;
    breadcrumb.innerHTML = `⌂ / Series / ${clean(code)}`;
    contentRoot.innerHTML = '<section class="panel"><div class="panel-header"><h2>Series products</h2></div><div class="table-wrap"><table><thead><tr><th>Product ID</th><th>Name</th><th>Catalogue ID</th><th>Status</th><th>Available</th><th>Sold</th><th>Action</th></tr></thead><tbody><tr><td colspan="7">Loading products…</td></tr></tbody></table></div></section>';
    const body = contentRoot.querySelector('tbody');
    const { data: series, error: seriesError } = await supabase.from('catalog_series').select('id,code').eq('code', code).maybeSingle();
    if (seriesError) { body.innerHTML = `<tr><td colspan="7">${clean(seriesError.message)}</td></tr>`; return; }
    if (!series) { body.innerHTML = '<tr><td colspan="7">This series is no longer available.</td></tr>'; return; }
    const { data: rows, error } = await supabase.from('products').select('id,admin_product_number,title,product_code,status,stock_quantity,sold_quantity').eq('catalog_series_id', series.id).order('created_at', { ascending: true });
    if (error) { body.innerHTML = `<tr><td colspan="7">${clean(error.message)}</td></tr>`; return; }
    body.innerHTML = rows.length ? rows.map(row => `<tr><td>${clean(row.admin_product_number || '—')}</td><td>${clean(row.title)}</td><td>${clean(row.product_code || '—')}</td><td><span class="${row.status === 'active' ? 'active-pill' : 'inactive-pill'}">${row.status === 'active' ? 'ACTIVE' : 'INACTIVE'}</span></td><td>${Number(row.stock_quantity || 0)}</td><td>${Number(row.sold_quantity || 0)}</td><td><button type="button" class="product-open" data-series-product="${clean(row.id)}">OPEN</button></td></tr>`).join('') : '<tr><td colspan="7">No products are assigned to this series yet.</td></tr>';
    body.querySelectorAll('[data-series-product]').forEach(button => button.addEventListener('click', () => {
      const product = catalog.find(item => item.id === button.dataset.seriesProduct);
      if (product) openProductEditor(product);
    }));
  };

  window.renderAdminTestimonials = async () => {
    contentRoot.innerHTML = `<section class="panel"><div class="panel-header"><h2>Testimonials</h2></div><div class="table-wrap"><table><thead><tr><th>Name</th><th>Rating</th><th>Review</th><th>Status</th><th>Action</th></tr></thead><tbody><tr><td colspan="5">Loading testimonials…</td></tr></tbody></table></div></section>`;
    const body = contentRoot.querySelector('tbody');
    const load = async () => {
      const { data, error } = await supabase.from('testimonials').select('*').order('created_at', { ascending: false });
      if (error) { body.innerHTML = `<tr><td colspan="5">${error.message}</td></tr>`; return; }
      body.innerHTML = data.length ? data.map(row => `<tr><td>${esc(row.display_name)}</td><td>${'★'.repeat(row.rating)}</td><td>${esc(row.message)}</td><td><span class="${row.status === 'approved' ? 'active-pill' : 'inactive-pill'}">${row.status.toUpperCase()}</span></td><td><button class="section-action" data-status="approved" data-id="${row.id}">APPROVE</button> <button class="row-danger" data-status="rejected" data-id="${row.id}">REJECT</button></td></tr>`).join('') : '<tr><td colspan="5">No customer testimonials have been submitted.</td></tr>';
      body.querySelectorAll('[data-id]').forEach(button => button.addEventListener('click', async () => {
        let updated, updateError;
        try {
          ({ data: updated, error: updateError } = await supabase.from('testimonials').update({ status: button.dataset.status }).eq('id', button.dataset.id).select('id').maybeSingle());
        } catch (failure) { updateError = failure; }
        if (updateError) window.alert(updateError.message);
        else if (!updated) window.alert('Nothing was updated. The testimonial may already be gone or your admin access may have expired.');
        else load();
      }));
    };
    load();
  };

  function isAdmin(userId) {
    return supabase.from('admin_users').select('user_id').eq('user_id', userId).maybeSingle()
      .then(({ data, error }) => { if (error) throw error; return Boolean(data); });
  }

  async function enterDashboard(user, { showSuccess = false } = {}) {
    const { data: verifiedAuth, error: authValidationError } = await supabase.auth.getUser();
    if (authValidationError || !verifiedAuth?.user || verifiedAuth.user.id !== user?.id) {
      currentUser = null;
      showLogin('Your saved session could not be verified. Check your connection and try again, or sign in again.');
      return;
    }
    user = verifiedAuth.user;
    let admin;
    try { admin = await isAdmin(user.id); }
    catch (error) {
      currentUser = null;
      showLogin(`Could not verify admin access: ${error.message || 'Please check your connection and try again.'}`);
      return;
    }
    if (!admin) {
      currentUser = null;
      showLogin('This account is not on the admin list yet. Follow README-local-setup.md to grant admin access in Supabase.');
      return;
    }
    currentUser = user;
    login.classList.add('hidden');
    dashboard.classList.remove('hidden');
    try { await enableAdminAssistant(); }
    catch (error) { console.warn(error.message); }
    try {
      await loadProducts(false);
      if (window.panchamRequestedSeries) {
        const requestedSeries = window.panchamRequestedSeries;
        window.panchamRequestedSeries = null;
        await window.renderAdminSeriesDetail(requestedSeries);
      } else {
        selectSection('products');
        if (window.panchamRequestedAddProduct) {
          window.panchamRequestedAddProduct = false;
          window.openAddProductModal?.();
        }
      }
      if (showSuccess) showAdminLoginSuccess();
    }
    catch (error) { currentUser = null; showLogin(`Could not load products: ${error.message}`); }
  }

  showLogin();
  const sidebar = document.querySelector('.sidebar');
  if (!supabase) {
    showLogin('Supabase could not be reached. Check your internet connection and reload.');
    return;
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    showLogin('Signing in…');
    const adminName = document.getElementById('admin-name').value.trim();
    const email = adminName.includes('@') ? adminName : `${adminName.toLowerCase().replace(/\s+/g, '.')}@panchamrecords.com`;
    let data, error;
    try { ({ data, error } = await supabase.auth.signInWithPassword({ email, password: document.getElementById('password').value })); }
    catch (failure) {
      button.disabled = false;
      return showLogin(loginErrorMessage(failure));
    }
    button.disabled = false;
    if (error) return showLogin(loginErrorMessage(error));
    try { await enterDashboard(data.user, { showSuccess: true }); }
    catch (failure) { showLogin(failure.message || 'Could not verify admin access.'); }
  }, true);

  document.getElementById('sign-out').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      window.panchamAdminAssistant?.unmount();
      currentUser = null;
      showLogin();
    } catch (error) {
      window.alert(`Could not sign out: ${error.message || 'Please try again.'}`);
    } finally {
      button.disabled = Boolean(activeImport);
    }
  }, true);

  supabase.auth.getSession().then(async ({ data, error }) => {
    if (error) { showLogin(`Could not restore your saved session: ${error.message}`); return; }
    if (data.session?.user) await enterDashboard(data.session.user);
  }).catch(error => showLogin(`Could not restore your saved session: ${error.message || 'Please refresh and try again.'}`));
  supabase.channel('pancham-admin-catalog')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
      if (!currentUser) return;
      loadProducts().catch(error => console.error('Catalog refresh failed:', error.message));
    })
    .subscribe();
  const refreshVisibleData = () => {
    if (!currentUser) return;
    const activeSection = document.querySelector('.nav-item.active')?.dataset.section;
    if (activeSection === 'dashboard') window.renderAdminDashboard?.();
    if (activeSection === 'orders') window.renderAdminOrders?.();
  };
  supabase.channel('pancham-admin-dashboard-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, refreshVisibleData)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, refreshVisibleData)
    .subscribe();
})();
