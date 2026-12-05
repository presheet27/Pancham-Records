(async function () {
  const client = await window.panchamSupabaseReady;
  if (!client) return;

  const grids = ['arrivalGrid', 'sellerGrid', 'arrivalPageGrid']
    .map(id => document.getElementById(id))
    .filter(Boolean);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const formatPrice = value => `₹${Number(value || 0).toLocaleString('en-IN')}`;

  async function refreshCatalog() {
    const { data, error } = await client.from('products')
      .select('id,title,artist,artists,lyricists,music_directors,record_label,release_year,format,price,compare_at_price,currency,sleeve_condition,media_condition,stock_quantity,cover_image_url,is_featured,description,created_at,categories(name),condition_type,condition_of_cover,condition_of_record,max_quantity,free_courier_charge,country,language,product_tag,product_details,media_count,media')
      .eq('status', 'active')
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) {
      console.error('Could not load the Pancham Records catalog:', error.message);
      return;
    }

    const cards = (data || []).map(product => {
      const title = escapeHtml(product.title);
      const credits = Array.isArray(product.artists) && product.artists.length ? product.artists : [product.artist].filter(Boolean);
      const artist = escapeHtml(credits.join(', ') || product.categories?.name || 'Pancham Records');
      const image = product.cover_image_url
        ? `<img src="${escapeHtml(product.cover_image_url)}" alt="${title}" loading="lazy" style="width:100%;height:100%;object-fit:cover">`
        : `<div class="art-copy">${title}<small>${artist}</small></div>`;
      const price = Number(product.price || 0);
      const compareAt = Number(product.compare_at_price || 0);
      const conditions = [product.sleeve_condition && `Sleeve: <strong>${escapeHtml(product.sleeve_condition)}</strong>`, product.media_condition && `Media: <strong>${escapeHtml(product.media_condition)}</strong>`, product.condition_of_cover && `Cover: <strong>${escapeHtml(product.condition_of_cover)}</strong>`, product.condition_of_record && `Record: <strong>${escapeHtml(product.condition_of_record)}</strong>`].filter(Boolean).join(', ');
      const productInfo = [product.categories?.name, product.record_label, product.release_year, product.country, product.language, product.condition_type, Number(product.max_quantity) > 0 ? `Max quantity ${Number(product.max_quantity)}` : '', product.free_courier_charge ? 'Free courier' : ''].filter(Boolean).map(escapeHtml).join(' · ');
      const description = product.description ? escapeHtml(product.description) : '';
      const extraCredits = [
        ...(Array.isArray(product.lyricists) ? product.lyricists.map(name => `Lyricists: ${name}`) : []),
        ...(Array.isArray(product.music_directors) ? product.music_directors.map(name => `Music director: ${name}`) : [])
      ].map(escapeHtml).join(' · ');
      const detailText = Array.isArray(product.product_details) ? product.product_details.map(item => `${item.key}: ${item.description}`).filter(item => item !== ': ').map(escapeHtml).join(' · ') : '';
      const mediaText = Array.isArray(product.media) ? product.media.map(item => `${item.title || 'Media'}${item.songs?.length ? ` (${item.songs.length} tracks)` : ''}`).map(escapeHtml).join(' · ') : '';
      return `<article class="product-card" data-product-id="${escapeHtml(product.id)}" data-search="${escapeHtml(`${product.title} ${credits.join(' ')} ${product.categories?.name || ''}`.toLowerCase())}" tabindex="0" aria-label="Open details for ${title}"><div class="cover-frame"><div class="cover-art n1">${image}</div></div>${product.is_featured ? '<span class="sale-tag">Featured</span>' : ''}${product.product_tag ? `<span class="sale-tag">${escapeHtml(product.product_tag)}</span>` : ''}<h3 class="product-name">${title}${artist ? ` — ${artist}` : ''}</h3><a class="view-record" href="/record-details.html?id=${encodeURIComponent(product.id)}">View record details <span>→</span></a>${productInfo ? `<div class="product-grade">${productInfo}</div>` : ''}${extraCredits ? `<div class="product-grade">${extraCredits}</div>` : ''}${description ? `<div class="product-grade">${description}</div>` : ''}${detailText ? `<div class="product-grade">${detailText}</div>` : ''}${mediaText ? `<div class="product-grade">${mediaText}</div>` : ''}${conditions ? `<div class="product-grade">${conditions}</div>` : ''}<div class="stock">${Number(product.stock_quantity || 0) > 0 ? `In stock (${Number(product.stock_quantity)})` : 'Out of stock'}</div><div class="product-meta"><div class="price">${compareAt > price ? `<del style="font-size:12px;color:#777;font-weight:400">${formatPrice(compareAt)}</del> ` : ''}${formatPrice(price)} <small>incl. tax</small></div><div class="reviews">${escapeHtml(product.format || 'Vinyl Record')}${Number(product.media_count) ? ` · ${Number(product.media_count)} records` : ''}</div></div><button class="add-cart" data-db-product="${escapeHtml(product.id)}" data-name="${title}" data-price="${price}" ${Number(product.stock_quantity || 0) < 1 ? 'disabled' : ''}>Add to cart</button></article>`;
    });
    const markup = cards.length ? cards.join('') : '<p class="catalog-empty">No records are listed yet. Check back soon.</p>';
    grids.forEach(grid => { grid.innerHTML = markup; });
  }

  await refreshCatalog();
  client.channel('pancham-public-catalog')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, refreshCatalog)
    .subscribe();

  document.addEventListener('click', event => {
    const card = event.target.closest('.product-card[data-product-id]');
    if (card && !event.target.closest('a,button,input,select,textarea')) {
      location.assign(`/record-details.html?id=${encodeURIComponent(card.dataset.productId)}`);
      return;
    }
    const button = event.target.closest('button.add-cart[data-db-product]');
    if (!button) return;
    const price = Number(button.dataset.price || 0);
    const name = button.dataset.name || 'Record';
    const found = window.panchamCart?.find(item => item.name === name);
    if (found) found.qty += 1;
    else if (window.panchamCart) window.panchamCart.push({ name, price, qty: 1 });
    if (window.panchamRenderCart) window.panchamRenderCart();
    if (window.panchamShowToast) window.panchamShowToast(`${name} added to cart`);
  });
  document.addEventListener('keydown', event => {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('.product-card[data-product-id]')) {
      event.preventDefault();
      location.assign(`/record-details.html?id=${encodeURIComponent(event.target.dataset.productId)}`);
    }
  });
})();
