(async function () {
  const $ = selector => document.querySelector(selector);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[char]);
  const columns = [
    { key:'title', label:'Title', value:row => row.title || '—' },
    { key:'catalogueId', label:'Catalogue Id', value:row => row.catalogueId || '—' },
    { key:'billingId', label:'Billing Id', value:row => row.billingId || 'N/A' },
    { key:'status', label:'Status', value:row => row.status || '—' },
    { key:'saleStatus', label:'Sale Status', value:row => row.saleStatus || '—' },
    { key:'orderDate', label:'Order Date', value:row => formatDate(row.orderDate) }
  ];
  const tbody = $('#records-body');
  const head = $('#records-head');
  const exportButton = $('#export-records');
  const pageSizeSelect = $('#rows-per-page');
  const range = $('#page-range');
  const previous = $('#page-prev');
  const next = $('#page-next');
  const menu = $('#column-menu');
  const exportBackdrop = $('#export-backdrop');
  const seriesCode = new URLSearchParams(location.search).get('series')?.trim();
  let seriesLabel = '';
  let allRows = [];
  let page = 0;
  let sortKey = null;
  let filters = Object.fromEntries(columns.map(column => [column.key, '']));
  let hiddenColumns = new Set();
  let menuColumn = null;

  function showError(message) { tbody.innerHTML = `<tr><td class="empty-cell" colspan="6">${escapeHtml(message)}</td></tr>`; }
  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat('en-GB', { day:'2-digit', month:'2-digit', year:'numeric' }).format(date);
  }
  function selectedRows() {
    let rows = allRows.filter(row => columns.every(column => !filters[column.key] || String(column.value(row)).toLowerCase().includes(filters[column.key].toLowerCase())));
    if (sortKey) {
      const column = columns.find(item => item.key === sortKey);
      rows = [...rows].sort((a, b) => {
        const left = sortKey === 'orderDate' ? a.orderDate || '' : column.value(a);
        const right = sortKey === 'orderDate' ? b.orderDate || '' : column.value(b);
        return String(left).localeCompare(String(right), undefined, { numeric:true, sensitivity:'base' });
      });
    }
    return rows;
  }
  function renderHead() {
    head.innerHTML = `<tr>${columns.map(column => hiddenColumns.has(column.key) ? '' : `<th data-column="${column.key}"><div class="th-inner"><span>${column.label}${sortKey === column.key ? ' ↑' : ''}</span><button type="button" class="column-menu-button" aria-label="${column.label} column options" aria-expanded="false" data-menu-column="${column.key}">⋮</button></div></th>`).join('')}</tr>`;
  }
  function renderRows() {
    renderHead();
    const rows = selectedRows();
    const pageSize = Number(pageSizeSelect.value) || 100;
    const pageCount = Math.ceil(rows.length / pageSize);
    page = Math.max(0, Math.min(page, Math.max(0, pageCount - 1)));
    const visible = rows.slice(page * pageSize, (page + 1) * pageSize);
    tbody.innerHTML = visible.length ? visible.map(row => `<tr>${columns.map(column => hiddenColumns.has(column.key) ? '' : `<td title="${escapeHtml(column.value(row))}">${escapeHtml(column.value(row))}</td>`).join('')}</tr>`).join('') : `<tr><td class="empty-cell" colspan="${Math.max(1, columns.length - hiddenColumns.size)}">${allRows.length ? 'No records match the current filters.' : 'No records are available for this series yet.'}</td></tr>`;
    const start = rows.length ? page * pageSize + 1 : 0;
    const end = Math.min((page + 1) * pageSize, rows.length);
    range.textContent = `${start}–${end} of ${rows.length.toLocaleString('en-IN')}`;
    previous.disabled = page <= 0;
    next.disabled = page >= pageCount - 1;
    exportButton.disabled = !allRows.length;
  }
  function closeMenu() { menu.hidden = true; menu.replaceChildren(); menuColumn = null; }
  function openMenu(columnKey, button) {
    if (menuColumn === columnKey && !menu.hidden) { closeMenu(); button.setAttribute('aria-expanded','false'); return; }
    document.querySelectorAll('.column-menu-button').forEach(item => item.setAttribute('aria-expanded','false'));
    menuColumn = columnKey;
    const column = columns.find(item => item.key === columnKey);
    menu.innerHTML = `<button type="button" data-action="sort">↑&nbsp; Sort by ASC</button><button type="button" data-action="unsort">↕&nbsp; Unsort</button><button type="button" data-action="filter">⌕&nbsp; Filter</button><div class="menu-divider"></div><button type="button" data-action="hide">◉&nbsp; Hide column</button><button type="button" data-action="manage">▥&nbsp; Manage columns</button><div class="menu-filter" hidden><input type="search" aria-label="Search ${column.label}" placeholder="Search ${column.label}…" value="${escapeHtml(filters[columnKey])}"></div><div class="menu-columns" hidden>${columns.map(item => `<label><input type="checkbox" data-column-toggle="${item.key}" ${hiddenColumns.has(item.key) ? '' : 'checked'}> ${item.label}</label>`).join('')}</div>`;
    const rect = button.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(rect.right - 230, innerWidth - 238))}px`;
    menu.style.top = `${Math.min(rect.bottom + 4, innerHeight - 255)}px`;
    menu.hidden = false;
    button.setAttribute('aria-expanded','true');
  }
  function exportXml(status) {
    const rows = allRows.filter(row => status === 'all' || String(row.status).toLowerCase() === status);
    const xmlEscape = value => escapeHtml(value).replace(/&#39;/g, '&apos;');
    const headers = columns.map(column => `<Cell><Data ss:Type="String">${xmlEscape(column.label)}</Data></Cell>`).join('');
    const body = rows.map(row => `<Row>${columns.map(column => `<Cell><Data ss:Type="String">${xmlEscape(column.key === 'orderDate' ? (row.orderDate ? formatDate(row.orderDate) : '') : row[column.key])}</Data></Cell>`).join('')}</Row>`).join('');
    const xml = `<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="${xmlEscape(seriesLabel || 'Series')}"><Table><Row>${headers}</Row>${body}</Table></Worksheet></Workbook>`;
    const date = new Intl.DateTimeFormat('en-GB', { day:'2-digit', month:'short', year:'numeric' }).format(new Date()).replaceAll(' ', '').toLowerCase();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([xml], { type:'application/vnd.ms-excel;charset=utf-8' }));
    link.download = `${(seriesLabel || seriesCode || 'series').replace(/[^\p{L}\p{N}-]+/gu, '-')}-${status}-${date}.xls`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    exportBackdrop.hidden = true;
  }

  head.addEventListener('click', event => {
    const button = event.target.closest('[data-menu-column]');
    if (button) openMenu(button.dataset.menuColumn, button);
  });
  menu.addEventListener('click', event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action === 'sort') { sortKey = menuColumn; page = 0; closeMenu(); renderRows(); }
    if (action === 'unsort') { sortKey = null; page = 0; closeMenu(); renderRows(); }
    if (action === 'filter') { const region = menu.querySelector('.menu-filter'); region.hidden = !region.hidden; if (!region.hidden) region.querySelector('input').focus(); }
    if (action === 'hide' && columns.length - hiddenColumns.size > 1) { hiddenColumns.add(menuColumn); closeMenu(); renderRows(); }
    if (action === 'manage') menu.querySelector('.menu-columns').hidden = !menu.querySelector('.menu-columns').hidden;
  });
  menu.addEventListener('input', event => {
    if (event.target.matches('.menu-filter input')) {
      filters[menuColumn] = event.target.value.trim(); page = 0; renderRows();
      head.querySelector(`[data-menu-column="${menuColumn}"]`)?.setAttribute('aria-expanded', 'true');
    }
  });
  menu.addEventListener('change', event => {
    const key = event.target.dataset.columnToggle;
    if (!key) return;
    if (event.target.checked) hiddenColumns.delete(key); else if (columns.length - hiddenColumns.size > 1) hiddenColumns.add(key);
    renderRows();
    head.querySelector(`[data-menu-column="${menuColumn}"]`)?.setAttribute('aria-expanded', 'true');
  });
  document.addEventListener('click', event => { if (!menu.hidden && !event.target.closest('.column-menu') && !event.target.closest('.column-menu-button')) closeMenu(); });
  pageSizeSelect.addEventListener('change', () => { page = 0; renderRows(); });
  previous.addEventListener('click', () => { page -= 1; renderRows(); $('#table-scroll').scrollTop = 0; });
  next.addEventListener('click', () => { page += 1; renderRows(); $('#table-scroll').scrollTop = 0; });
  exportButton.addEventListener('click', () => { $('#export-status').value = 'all'; exportBackdrop.hidden = false; });
  exportBackdrop.addEventListener('click', event => { if (event.target === exportBackdrop || event.target.closest('.export-close')) exportBackdrop.hidden = true; });
  $('#confirm-export').addEventListener('click', () => exportXml($('#export-status').value));
  document.addEventListener('keydown', event => { if (event.key === 'Escape') { closeMenu(); exportBackdrop.hidden = true; } });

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
    seriesLabel = series.name || series.code;
    document.title = `${seriesLabel} · Series · Pancham Records`;
    $('#series-panel-title').textContent = seriesLabel;
    const importedRows = [];
    for (let offset = 0; ; offset += 1000) {
      const { data: batch, error: rowsError } = await supabase.from('series_records').select('title,catalogue_id,billing_id,status,sale_status,order_date').eq('series_id', series.id).order('order_date', { ascending:false, nullsFirst:false }).order('catalogue_id', { ascending:false }).range(offset, offset + 999);
      if (rowsError) throw rowsError;
      importedRows.push(...(batch || []));
      if (!batch || batch.length < 1000) break;
    }
    allRows = importedRows.map(item => ({ title:item.title || '', catalogueId:item.catalogue_id || '', billingId:item.billing_id || '', status:item.status || '', saleStatus:item.sale_status || '', orderDate:item.order_date || '' }));
    renderRows();
  } catch (error) { showError(error.message || 'Could not load this series.'); }
})();
