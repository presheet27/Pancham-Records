(async function () {
  document.getElementById('dashboard-view')?.classList.add('hidden');
  document.getElementById('login-view')?.classList.remove('hidden');
  const supabase = await window.panchamSupabaseReady;
  const login = document.getElementById('login-view');
  const dashboard = document.getElementById('dashboard-view');
  const form = document.getElementById('login-form');
  const loginCard = document.querySelector('.login-card');
  let catalog = [];
  let currentUser = null;
  if (!document.getElementById('product-duplicate-styles')) {
    const style = document.createElement('style');
    style.id = 'product-duplicate-styles';
    style.textContent = '.product-actions{white-space:nowrap}.product-actions button{margin-right:7px}.product-duplicate{padding:9px 13px;border:1px solid #287fe1;border-radius:6px;background:#fff;color:#287fe1;font-weight:700;cursor:pointer}.product-duplicate:disabled{opacity:.6;cursor:wait}';
    document.head.append(style);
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

  function displayProduct(product) {
    return {
      id: product.product_code || product.id.slice(0, 8),
      dbId: product.id,
      status: String(product.status || 'draft').toUpperCase(),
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
      .select('*,categories(name)')
      .order('created_at', { ascending: false });
    if (error) throw error;
    catalog = data || [];
    if (render && typeof renderProducts === 'function') renderProducts();
    return catalog;
  }

  function renderProducts(query = '') {
    const needle = query.trim().toLowerCase();
    const filtered = catalog.filter(product => `${product.title} ${product.artist || ''} ${product.categories?.name || ''}`.toLowerCase().includes(needle));
    const rows = filtered.length ? filtered.map(product => {
      const p = displayProduct(product);
      const code = String(p.id).replace(/[&<>"']/g, '');
      const title = String(p.name).replace(/[&<>"']/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[char]);
      return `<tr><td>${code}</td><td><span class="active-pill">${p.status}</span></td><td>${title}</td><td>${p.type}</td><td>${p.category}</td><td>${p.price.replace('₹','')}</td><td>${p.mrp.replace('₹','')}</td><td>${p.available}</td><td>${p.sold}</td><td class="product-actions"><button class="product-open" type="button" data-product-edit="${product.id}">OPEN</button><button class="product-duplicate" type="button" data-product-duplicate="${product.id}">DUPLICATE</button></td></tr>`;
    }).join('') : '';
    contentRoot.innerHTML = `<section class="panel"><div class="panel-header"><h2>Products</h2><div class="header-actions"><input id="product-search" class="search-input" type="search" placeholder="Search by Title..." value="${query.replace(/[&<>"']/g, '')}" /><button id="add-product" class="section-action" type="button">ADD PRODUCT</button></div></div><div class="table-wrap"><table><thead><tr>${['Product ID','Status','Name','Product Type','Category','Selling Price','MRP','Available','Sold','Action'].map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div></section>`;
    document.getElementById('product-search').addEventListener('input', event => renderProducts(event.target.value));
    document.getElementById('add-product').addEventListener('click', () => renderAddProduct());
    contentRoot.querySelectorAll('[data-product-edit]').forEach(button => button.addEventListener('click', () => {
      location.assign(`/update-product.html?id=${encodeURIComponent(button.dataset.productEdit)}`);
    }));
    contentRoot.querySelectorAll('[data-product-duplicate]').forEach(button => button.addEventListener('click', () => {
      const product = catalog.find(item => item.id === button.dataset.productDuplicate);
      if (product) duplicateProduct(product, button);
    }));
  }
  window.renderProducts = renderProducts;

  async function duplicateProduct(product, button) {
    if (!currentUser) {
      window.alert('Sign in with an approved admin account to duplicate products.');
      return;
    }
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = 'COPYING…';
    let duplicateId = null;
    try {
      const copy = {
        product_code: `PR-DUP-${Date.now().toString().slice(-8)}`,
        catalog_series_id: product.catalog_series_id || null,
        serial_number: null,
        title: `${product.title} (Copy)`,
        slug: `${(product.slug || product.title).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-copy-${Date.now().toString(36)}`,
        artist: product.artist || null,
        record_label: product.record_label || null,
        release_year: product.release_year || null,
        format: product.format || 'Vinyl Record',
        category_id: product.category_id || null,
        description: product.description || null,
        price: Number(product.price || 0),
        compare_at_price: product.compare_at_price == null ? null : Number(product.compare_at_price),
        currency: product.currency || 'INR',
        sleeve_condition: product.sleeve_condition || null,
        media_condition: product.media_condition || null,
        stock_quantity: Number(product.stock_quantity || 0),
        sold_quantity: 0,
        status: 'draft',
        cover_image_url: product.cover_image_url || null,
        is_featured: false,
        condition_type: product.condition_type || null,
        condition_of_cover: product.condition_of_cover || null,
        condition_of_record: product.condition_of_record || null,
        max_quantity: Number(product.max_quantity || 0),
        free_courier_charge: Boolean(product.free_courier_charge),
        artists: Array.isArray(product.artists) ? product.artists : [],
        lyricists: Array.isArray(product.lyricists) ? product.lyricists : [],
        music_directors: Array.isArray(product.music_directors) ? product.music_directors : [],
        country: product.country || null,
        language: product.language || null,
        product_tag: product.product_tag || null,
        product_details: Array.isArray(product.product_details) ? product.product_details : [],
        media_count: Number(product.media_count || 0),
        media: Array.isArray(product.media) ? product.media : []
      };
      const { data, error } = await supabase.from('products').insert(copy).select('id').single();
      if (error) throw error;
      duplicateId = data.id;
      const { data: images, error: imagesError } = await supabase.from('product_images').select('image_url,alt_text,display_order').eq('product_id', product.id).order('display_order', { ascending: true });
      if (imagesError) throw imagesError;
      if (images?.length) {
        const { error: insertImagesError } = await supabase.from('product_images').insert(images.map(image => ({ ...image, product_id: duplicateId })));
        if (insertImagesError) throw insertImagesError;
      }
      await loadProducts();
      location.assign(`/update-product.html?id=${encodeURIComponent(duplicateId)}`);
    } catch (error) {
      if (duplicateId) {
        await supabase.from('product_images').delete().eq('product_id', duplicateId);
        await supabase.from('products').delete().eq('id', duplicateId);
      }
      window.alert(`Could not duplicate this product: ${error.message || 'Please try again.'}`);
      button.disabled = false;
      button.textContent = originalText;
    }
  }

  function openProductEditor(product = null) {
    if (document.getElementById('pancham-product-editor')) return;
    const p = product || {};
    const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[char]);
    document.body.insertAdjacentHTML('beforeend', `<div id="pancham-product-editor" class="product-modal-backdrop"><section class="product-modal-window" role="dialog" aria-modal="true" aria-labelledby="pancham-editor-title"><header class="product-modal-header"><h2 id="pancham-editor-title">${product ? 'Update product' : 'Add product'}</h2><button type="button" data-editor-close aria-label="Close">×</button></header><div class="product-modal-scroll"><form id="pancham-product-form" class="product-form"><div class="form-grid">
      <label class="span-all">Title<input name="title" value="${esc(p.title)}" required></label>
      <label>Artist<input name="artist" value="${esc(p.artist)}"></label>
      <label>Record label<input name="record_label" value="${esc(p.record_label)}"></label>
      <label>Release year<input name="release_year" type="number" min="1800" max="2200" value="${esc(p.release_year)}"></label>
      <label>Format<select name="format"><option ${p.format === 'Vinyl Record' || !p.format ? 'selected' : ''}>Vinyl Record</option><option ${p.format === 'Cassette' ? 'selected' : ''}>Cassette</option><option ${p.format === 'CD' ? 'selected' : ''}>CD</option><option ${p.format === 'Other' ? 'selected' : ''}>Other</option></select></label>
      <label>Category<input name="category" value="${esc(p.categories?.name)}" placeholder="e.g. Movie Sound Track"></label>
      <label>Price (INR)<input name="price" type="number" min="0" step="0.01" value="${esc(p.price ?? '')}" required></label>
      <label>Compare at price (INR)<input name="compare_at_price" type="number" min="0" step="0.01" value="${esc(p.compare_at_price ?? '')}"></label>
      <label>Quantity available<input name="stock_quantity" type="number" min="0" step="1" value="${esc(p.stock_quantity ?? 0)}" required></label>
      <label>Status<select name="status"><option value="active" ${p.status === 'active' || !p.status ? 'selected' : ''}>Active (visible on PR User)</option><option value="draft" ${p.status === 'draft' ? 'selected' : ''}>Draft</option><option value="inactive" ${p.status === 'inactive' ? 'selected' : ''}>Inactive</option><option value="archived" ${p.status === 'archived' ? 'selected' : ''}>Archived</option></select></label>
      <label class="span-all">Cover image URL<input name="cover_image_url" type="url" value="${esc(p.cover_image_url)}" placeholder="https://..."></label>
      <label class="span-all">Description<textarea name="description" class="description">${esc(p.description)}</textarea></label>
      <label class="switch-line"><input name="is_featured" type="checkbox" ${p.is_featured ? 'checked' : ''}> Featured</label>
      </div><p style="color:#69758a;font-size:13px">Active products appear on PR User. Updates are published to the customer page as soon as Supabase receives them.</p><div style="display:flex;justify-content:flex-end;gap:10px"><button type="button" class="section-action" data-editor-close>Cancel</button><button type="submit" class="section-action">Save product</button></div><p id="pancham-save-message" role="status"></p></form></div></section></div>`);
    const editor = document.getElementById('pancham-product-editor');
    editor.querySelectorAll('[data-editor-close]').forEach(button => button.addEventListener('click', () => editor.remove()));
    editor.addEventListener('click', event => { if (event.target === editor) editor.remove(); });
    document.getElementById('pancham-product-form').addEventListener('submit', async event => {
      event.preventDefault();
      const saveButton = event.currentTarget.querySelector('[type="submit"]');
      const message = document.getElementById('pancham-save-message');
      saveButton.disabled = true;
      message.textContent = 'Saving to Supabase…';
      const values = new FormData(event.currentTarget);
      const categoryName = String(values.get('category') || '').trim();
      let categoryId = p.category_id || null;
      try {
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
          title,
          slug: product ? (p.slug || slug) : `${slug}-${Date.now().toString(36)}`,
          product_code: p.product_code || (product ? null : `PR-${Date.now().toString().slice(-8)}`),
          artist: String(values.get('artist') || '').trim() || null,
          record_label: String(values.get('record_label') || '').trim() || null,
          release_year: values.get('release_year') ? Number(values.get('release_year')) : null,
          format: String(values.get('format') || 'Vinyl Record'),
          category_id: categoryId,
          price: Number(values.get('price')),
          compare_at_price: values.get('compare_at_price') ? Number(values.get('compare_at_price')) : null,
          stock_quantity: Number(values.get('stock_quantity')),
          status: String(values.get('status')),
          cover_image_url: String(values.get('cover_image_url') || '').trim() || null,
          description: String(values.get('description') || '').trim() || null,
          is_featured: values.get('is_featured') === 'on',
          currency: 'INR'
        };
        const result = product
          ? await supabase.from('products').update(payload).eq('id', product.id)
          : await supabase.from('products').insert(payload);
        if (result.error) throw result.error;
        await loadProducts();
        editor.remove();
      } catch (error) {
        message.textContent = error.message || 'Could not save this product.';
        message.style.color = '#b42318';
        saveButton.disabled = false;
      }
    });
  }
  window.openAddProductModal = () => renderAddProduct();

  document.addEventListener('submit', async event => {
    const form = event.target;
    if (form?.id !== 'product-form') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!currentUser) {
      setSaveStatus(form, 'Sign in with an approved Supabase admin account to save this product.', true);
      return;
    }
    if (!form.checkValidity()) {
      form.reportValidity();
      setSaveStatus(form, 'Please complete all required product fields before saving.', true);
      return;
    }
    const selectedImages = window.panchamSelectedProductImages || [];
    const mediaEntries = [...form.querySelectorAll('#media-groups .media-entry')];
    if (!selectedImages.length || !mediaEntries.length) {
      setSaveStatus(form, 'Add at least one product image and create the media details before saving.', true);
      return;
    }

    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    setSaveStatus(form, 'Saving product and images to Supabase…');
    const field = selector => form.querySelector(selector);
    const value = selector => field(selector)?.value?.trim() || '';
    const labelValue = label => [...form.querySelectorAll('label.floating-field')]
      .find(item => item.textContent.toLowerCase().includes(label.toLowerCase()))?.querySelector('input')?.value || '';
    const people = role => {
      const box = [...form.querySelectorAll('.search-select')]
        .find(item => item.dataset.role.toLowerCase() === role.toLowerCase());
      return [...(box?.querySelectorAll('.person-chip') || [])];
    };
    const peopleValues = role => [...people(role)].map(chip => chip.dataset.name || chip.textContent.replace(/\s*×\s*$/, '').trim()).filter(Boolean);
    const media = mediaEntries.map(entry => ({
      title: entry.querySelector('.media-title-row input')?.value.trim() || '',
      songs: [...entry.querySelectorAll('.media-song-card')].map(song => {
        const selects = song.querySelectorAll('select');
        return {
          title: song.querySelector('input[placeholder="Title"]')?.value.trim() || '',
          singers: selects[0]?.value || '',
          lyricists: selects[1]?.value || '',
          music_directors: selects[2]?.value || '',
          side: selects[3]?.value || ''
        };
      }).filter(song => song.title || song.singers || song.lyricists || song.music_directors)
    }));
    const productDetails = [...form.querySelectorAll('#detail-list .detail-row')].map(row => ({
      key: row.querySelector('input')?.value.trim() || '',
      description: row.querySelector('textarea')?.value.trim() || ''
    })).filter(item => item.key || item.description);
    const typeDetails = [...form.querySelectorAll('#product-type-fields [data-product-detail-key]')]
      .filter(control => control.type !== 'radio' || control.checked)
      .map(control => ({ key: control.dataset.productDetailKey, description: control.value.trim() }))
      .filter(item => item.description);

    let productId = null;
    const uploadedPaths = [];
    try {
      const title = value('#product-step-add [placeholder="Title"]');
      const seriesCode = value('#series-select');
      const catalogueNumber = value('#product-step-add [placeholder="Catalogue Number"]');
      const categoryName = value('[aria-label="Category"]');
      let categoryId = null;
      const categorySlug = categoryName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const { data: existingCategory, error: categoryLookupError } = await supabase.from('categories').select('id').eq('name', categoryName).maybeSingle();
      if (categoryLookupError) throw categoryLookupError;
      if (existingCategory) categoryId = existingCategory.id;
      else {
        const { data: newCategory, error: categoryInsertError } = await supabase.from('categories')
          .insert({ name: categoryName, slug: categorySlug }).select('id').single();
        if (categoryInsertError) throw categoryInsertError;
        categoryId = newCategory.id;
      }

      const { data: existingSeries, error: seriesLookupError } = await supabase.from('catalog_series').select('id').eq('code', seriesCode).maybeSingle();
      if (seriesLookupError) throw seriesLookupError;
      let seriesId = existingSeries?.id;
      if (!seriesId) {
        const { data: newSeries, error: seriesInsertError } = await supabase.from('catalog_series')
          .insert({ code: seriesCode, name: seriesCode }).select('id').single();
        if (seriesInsertError) throw seriesInsertError;
        seriesId = newSeries.id;
      }

      const imageUrls = [];
      for (const [index, file] of selectedImages.entries()) {
        const safeName = file.name.toLowerCase().replace(/[^a-z0-9._-]/g, '-');
        const storagePath = `products/${Date.now()}-${index}-${safeName}`;
        const imageType = file.type.startsWith('image/') ? file.type : ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff' }[safeName.split('.').pop()] || 'application/octet-stream');
        const { error: uploadError } = await supabase.storage.from('product-images').upload(storagePath, file, {
          cacheControl: '3600', upsert: false, contentType: imageType
        });
        if (uploadError) throw uploadError;
        uploadedPaths.push(storagePath);
        imageUrls.push(supabase.storage.from('product-images').getPublicUrl(storagePath).data.publicUrl);
      }

      const artists = peopleValues('Artists');
      const slugBase = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const numericSerial = /^\d+$/.test(catalogueNumber) ? Number(catalogueNumber) : null;
      const payload = {
        product_code: `${seriesCode}${catalogueNumber}`,
        catalog_series_id: seriesId,
        serial_number: numericSerial,
        title,
        slug: `${slugBase}-${Date.now().toString(36)}`,
        artist: artists[0] || null,
        record_label: value('#product-step-add [placeholder="Label"]') || null,
        release_year: value('#product-step-add [placeholder="Year"]') ? Number(value('#product-step-add [placeholder="Year"]')) : null,
        format: value('[aria-label="Product Type"]'),
        category_id: categoryId,
        description: value('#product-step-add textarea.description') || null,
        price: Number(value('[aria-label="Selling Price"]')),
        compare_at_price: Number(value('[aria-label="MRP"]') || 0),
        currency: 'INR',
        stock_quantity: Number(value('#quantity-available') || 0),
        status: 'active',
        cover_image_url: imageUrls[0] || null,
        condition_type: value('#condition-type'),
        condition_of_cover: value('#condition-cover') || null,
        condition_of_record: value('#condition-record') || null,
        max_quantity: Number(labelValue('Max Quantity') || 0),
        free_courier_charge: Boolean(form.querySelector('.toggle-input')?.checked),
        artists,
        lyricists: peopleValues('lyricists'),
        music_directors: peopleValues('Music Directors'),
        country: value('#product-step-add [placeholder="Country"]'),
        language: value('#language-search'),
        product_tag: form.querySelector('[name="product-tag"]:checked')?.value || null,
        product_details: [...productDetails, ...typeDetails],
        media_count: Number(form.querySelector('#media-count-input').value),
        media
      };

      const { data: savedProduct, error: productError } = await supabase.from('products').insert(payload).select('id').single();
      if (productError) throw productError;
      productId = savedProduct.id;
      const imageRows = imageUrls.map((url, index) => ({
        product_id: productId,
        image_url: url,
        alt_text: `${title} image ${index + 1}`,
        display_order: index
      }));
      const { error: imageRowsError } = await supabase.from('product_images').insert(imageRows);
      if (imageRowsError) throw imageRowsError;

      await loadProducts();
      window.panchamUnsaved = false;
      window.alert('Product added Successfully');
      location.assign(`/update-product.html?id=${encodeURIComponent(productId)}`);
    } catch (error) {
      if (productId) {
        await supabase.from('product_images').delete().eq('product_id', productId);
        await supabase.from('products').delete().eq('id', productId);
      }
      if (uploadedPaths.length) await supabase.storage.from('product-images').remove(uploadedPaths);
      setSaveStatus(form, error.message || 'Could not save the product.', true);
      submitButton.disabled = false;
    }
  }, true);

  function setSaveStatus(form, message, isError = false) {
    let status = form.querySelector('#supabase-product-save-status');
    if (!status) {
      status = document.createElement('p');
      status.id = 'supabase-product-save-status';
      status.setAttribute('role', 'status');
      status.className = 'save-note';
      const buttons = form.querySelector('.form-submit');
      (buttons || form).before(status);
    }
    status.textContent = message;
    status.style.color = isError ? '#b42318' : '#24693a';
  }

  function isAdmin(userId) {
    return supabase.from('admin_users').select('user_id').eq('user_id', userId).maybeSingle()
      .then(({ data, error }) => { if (error) throw error; return Boolean(data); });
  }

  async function enterDashboard(user, displayName = 'Admin') {
    let admin = false;
    if (user && supabase) {
      try { admin = await isAdmin(user.id); } catch (error) { console.warn('Admin access check failed:', error.message); }
      if (!admin) await supabase.auth.signOut();
    }
    currentUser = admin ? user : null;
    const userChip = document.querySelector('.user-chip');
    if (userChip) userChip.textContent = `${displayName}${admin ? '' : ' · Preview'}`;
    login.classList.add('hidden');
    dashboard.classList.remove('hidden');
    let note = document.getElementById('admin-access-note');
    if (admin) note?.remove();
    else {
      if (!note) {
        note = document.createElement('p');
        note.id = 'admin-access-note';
        note.style.cssText = 'margin:0 0 18px;padding:12px 16px;border-radius:8px;font-size:13px;line-height:1.5;background:#fff4d6;color:#725200';
        contentRoot.before(note);
      }
      note.textContent = 'Preview access is open. Sign in with an approved Supabase admin account to save product changes.';
    }
    try { await loadProducts(); }
    catch (error) {
      contentRoot.innerHTML = `<section class="empty-state"><h2>Supabase catalog unavailable</h2><p>${String(error.message || 'Check your connection.').replace(/[&<>"']/g, '')}</p></section>`;
    }
  }

  showLogin();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    const name = document.getElementById('email').value.trim() || 'Admin';
    const credential = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    let user = null;
    if (supabase && credential.includes('@') && password) {
      const { data, error } = await supabase.auth.signInWithPassword({ email: credential, password });
      if (!error) user = data.user;
    }
    await enterDashboard(user, name);
  }, true);

  document.getElementById('sign-out').addEventListener('click', async () => {
    await supabase.auth.signOut();
    currentUser = null;
    showLogin();
  }, true);

  if (supabase) {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session?.user) enterDashboard(data.session.user, 'Admin').catch(error => console.error(error));
    });
    supabase.channel('pancham-admin-catalog')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
        if (!currentUser) return;
        loadProducts().catch(error => console.error('Catalog refresh failed:', error.message));
      })
      .subscribe();
  }
})();
