(async function () {
  const $ = selector => document.querySelector(selector);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[char]);
  const tbody = $('#records-body');
  const notice = $('#page-notice');
  const exportButton = $('#export-records');
  const pageSizeSelect = $('#rows-per-page');
  const range = $('#page-range');
  const previous = $('#page-prev');
  const next = $('#page-next');
  const seriesCode = new URLSearchParams(location.search).get('series')?.trim();
  let allRows = [];
  let page = 0;

  function showError(message) {
    tbody.innerHTML = `<tr><td class="empty-cell" colspan="6">${escapeHtml(message)}</td></tr>`;
    notice.classList.add('hidden');
  }

  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? escapeHtml(value) : new Intl.DateTimeFormat('en-GB', { day:'2-digit', month:'2-digit', year:'numeric' }).format(date);
  }

  function renderRows() {
    const pageSize = Number(pageSizeSelect.value) || 100;
    const pageCount = Math.ceil(allRows.length / pageSize);
    page = Math.max(0, Math.min(page, pageCount - 1));
    const visible = allRows.slice(page * pageSize, (page + 1) * pageSize);
    tbody.innerHTML = visible.length ? visible.map(row => `<tr><td title="${escapeHtml(row.title)}">${escapeHtml(row.title || '—')}</td><td>${escapeHtml(row.catalogueId || '—')}</td><td>${escapeHtml(row.billingId || 'N/A')}</td><td>${escapeHtml(row.status || '—')}</td><td>${escapeHtml(row.saleStatus || '—')}</td><td>${formatDate(row.orderDate)}</td></tr>`).join('') : '<tr><td class="empty-cell" colspan="6">No imported records are available for this series yet.</td></tr>';
    const start = allRows.length ? page * pageSize + 1 : 0;
    const end = Math.min((page + 1) * pageSize, allRows.length);
    range.textContent = `${start}–${end} of ${allRows.length.toLocaleString('en-IN')}`;
    previous.disabled = page <= 0;
    next.disabled = page >= pageCount - 1;
    exportButton.disabled = !allRows.length;
  }

  function exportCsv() {
    if (!allRows.length) return;
    const columns = ['Title','Catalogue Id','Billing Id','Status','Sale Status','Order Date'];
    const csv = [columns, ...allRows.map(row => [row.title, row.catalogueId, row.billingId || 'N/A', row.status, row.saleStatus, row.orderDate ? formatDate(row.orderDate) : ''])]
      .map(record => record.map(value => `"${String(value ?? '').replaceAll('"','""')}"`).join(',')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\ufeff', csv], { type:'text/csv;charset=utf-8' }));
    link.download = `series-${seriesCode || 'records'}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  pageSizeSelect.addEventListener('change', () => { page = 0; renderRows(); });
  previous.addEventListener('click', () => { page -= 1; renderRows(); $('#table-scroll').scrollTop = 0; });
  next.addEventListener('click', () => { page += 1; renderRows(); $('#table-scroll').scrollTop = 0; });
  exportButton.addEventListener('click', exportCsv);

  if (!seriesCode) { showError('No Series ID was provided. Return to the Series page and select OPEN.'); return; }
  try {
    const supabase = await window.panchamSupabaseReady;
    if (!supabase) throw new Error(window.panchamSupabaseStatus?.message || 'Could not connect to the catalog database.');
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!authData.user) throw new Error('Sign in to the admin panel before opening series records.');
    const { data: admin, error: adminError } = await supabase.from('admin_users').select('user_id').eq('user_id', authData.user.id).maybeSingle();
    if (adminError) throw adminError;
    if (!admin) throw new Error('This page is available to approved admins only.');

    const { data: series, error: seriesError } = await supabase.from('catalog_series').select('id,code,name').eq('code', seriesCode).maybeSingle();
    if (seriesError) throw seriesError;
    if (!series) throw new Error(`Series “${seriesCode}” could not be found.`);
    const seriesLabel = series.name || series.code;
    document.title = `${seriesLabel} · Series · Pancham Records`;
    $('#series-title').textContent = seriesLabel;
    $('#series-breadcrumb').textContent = seriesLabel;
    $('#series-panel-title').textContent = seriesLabel;

    const { data: importedRows, error: rowsError } = await supabase.from('order_items')
      .select('id,product_title,product_code,created_at,orders(order_number,status,order_type,placed_at,created_at),products!inner(title,product_code,catalog_series_id)')
      .eq('products.catalog_series_id', series.id)
      .order('created_at', { ascending:false });
    if (rowsError) throw rowsError;
    allRows = (importedRows || []).map(item => {
      const order = item.orders || {};
      const product = item.products || {};
      const orderType = String(order.order_type || '').toLowerCase().replace(/[ _-]+/g, ' ');
      return {
        title: item.product_title || product.title || '',
        catalogueId: item.product_code || product.product_code || '',
        billingId: order.order_number || '',
        status: 'sold',
        saleStatus: orderType.includes('store') ? 'store sales' : order.status || order.order_type || '',
        orderDate: order.placed_at || order.created_at || item.created_at
      };
    });
    renderRows();
    if (!allRows.length) {
      notice.textContent = 'No CSV-imported sales are available for this series yet. Attach the CSV file when ready so its columns can be connected to this page.';
      notice.classList.remove('hidden');
    }
  } catch (error) {
    showError(error.message || 'Could not load this series.');
  }
})();
