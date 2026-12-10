(async function () {
  const client = await window.panchamSupabaseReady;
  if (!client) return;

  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' })[char]);
  const price = value => `₹${Number(value || 0).toLocaleString('en-IN')}`;
  let activeProducts = [];
  let currentSession = null;
  const preownedSection = document.createElement('section');
  preownedSection.className = 'section gray';
  preownedSection.id = 'pre-owned';
  preownedSection.innerHTML = '<div class="wrap"><div class="section-heading"><h2>Pre-Owned</h2></div><div class="product-grid" id="preownedGrid"></div></div>';
  document.getElementById('new-arrivals')?.after(preownedSection);

  // Dynamic catalog sections start empty so sample content never flashes if the
  // database is slow or temporarily unavailable.
  ['#arrivalGrid','#arrivalPageGrid','#preownedGrid'].forEach(selector => {
    const grid = document.querySelector(selector);
    if (grid) grid.replaceChildren();
  });
  document.querySelectorAll('#genres .genre-grid,#page-shop-by-genre .genre-grid').forEach(grid => grid.replaceChildren());
  document.querySelector('#sale .sale-list')?.replaceChildren();
  document.getElementById('sale')?.setAttribute('hidden', '');

  function productCard(product) {
    const title = esc(product.title);
    const cover = product.cover_image_url || product.product_images?.[0]?.image_url;
    const available = Number(product.stock_quantity || 0);
    const condition = String(product.condition_type || '').toLowerCase() === 'preowned' ? 'Pre-Owned' : 'New';
    const edition = Array.isArray(product.product_details) ? product.product_details.find(item => /edition|pressing|type|weight/i.test(item.key || ''))?.description : '';
    const subline = [product.categories?.name,product.format].filter(Boolean).join(' · ');
    const image = cover ? `<img src="${esc(cover)}" alt="${title}" loading="lazy">` : `<span>${title}</span>`;
    return `<article class="product-card pancham-live-card" data-product-url="record-details.html?id=${encodeURIComponent(product.id)}" tabindex="0" aria-label="Open details for ${title}">
      <div class="live-card-image">${image}<span class="condition-badge">${condition}</span>${available > 0 && available <= 2 ? `<span class="stock-badge">Only ${available} left</span>` : ''}</div>
      <div class="live-card-copy"><div class="live-card-head"><h3 class="product-name">${title}</h3><div class="live-card-price"><strong>${price(product.price)}</strong>${Number(product.compare_at_price || 0) > Number(product.price || 0) ? `<del>${price(product.compare_at_price)}</del>` : ''}</div></div><p class="live-card-subtitle">${esc(subline)}</p><p class="live-edition">${esc(edition || product.description || [product.condition_of_cover,product.condition_of_record].filter(Boolean).join(' · '))}</p><button class="add-cart" data-db-product="${esc(product.id)}" data-name="${title}" data-price="${Number(product.price || 0)}" ${available < 1 ? 'disabled' : ''}>${currentSession ? 'Add to Cart' : 'Login to Shop'}</button></div>
    </article>`;
  }

  function renderTagGroups(products) {
    const groups = [...new Set(products.map(p => p.product_tag).filter(Boolean))];
    const markup = groups.length ? groups.map((tag,index) => {
      const item = products.find(p => p.product_tag === tag);
      const src = item?.cover_image_url || item?.product_images?.[0]?.image_url;
      return `<article class="genre-card"><div class="genre-photo">${src ? `<img src="${esc(src)}" alt="${esc(tag)}" loading="lazy">` : ''}</div><div class="genre-info"><h3>${esc(tag)}</h3><p>${esc(item?.categories?.name || item?.format || 'Explore records in this collection.')}</p></div></article>`;
    }).join('') : '<p class="catalog-empty">No product collections have been tagged yet.</p>';
    document.querySelectorAll('#genres .genre-grid,#page-shop-by-genre .genre-grid').forEach(grid => { grid.innerHTML = markup; grid.classList.add('catalog-loaded'); });
  }

  function renderDiscounts(products) {
    const section = document.getElementById('sale');
    const list = section?.querySelector('.sale-list');
    if (!section || !list) return;
    const discounted = products.filter(product =>
      String(product.product_tag || '').toLowerCase() === 'on discount' ||
      Number(product.compare_at_price || 0) > Number(product.price || 0)
    );
    section.hidden = discounted.length === 0;
    list.innerHTML = discounted.map(product => {
      const title = esc(product.title);
      const cover = product.cover_image_url || product.product_images?.[0]?.image_url;
      const oldPrice = Number(product.compare_at_price || 0) > Number(product.price || 0)
        ? `<del>${price(product.compare_at_price)}</del>` : '';
      const condition = [product.condition_of_cover, product.condition_of_record].filter(Boolean).map(esc).join(' · ');
      return `<article class="sale-row pancham-live-card" tabindex="0" data-product-url="record-details.html?id=${encodeURIComponent(product.id)}" aria-label="Open details for ${title}">
        <div class="sale-cover"><span class="sale-tag">Sale</span>${cover ? `<img src="${esc(cover)}" alt="${title}" loading="lazy">` : ''}</div>
        <div class="sale-description"><div class="sale-brand">${esc(product.record_label || 'Pancham Records')}</div><h3 class="sale-title">${title}</h3><div class="product-grade">${condition || esc(product.format || 'Record')}</div><div class="stock">In stock (${Number(product.stock_quantity || 0)})</div></div>
        <div class="sale-end"><div class="sale-pricing">${oldPrice}<strong>${price(product.price)}</strong></div><button class="add-cart" data-db-product="${esc(product.id)}" data-name="${title}" data-price="${Number(product.price || 0)}">${currentSession ? 'Add to Cart' : 'Login to Shop'}</button></div>
      </article>`;
    }).join('');
  }

  async function loadCatalog() {
    const { data, error } = await client.from('products')
      .select('id,admin_product_number,title,artist,artists,lyricists,music_directors,record_label,release_year,format,product_code,price,compare_at_price,currency,condition_type,condition_of_cover,condition_of_record,sleeve_condition,media_condition,stock_quantity,max_quantity,cover_image_url,is_featured,created_at,product_tag,country,language,description,product_details,media_count,media,categories(name),product_images(image_url,display_order)')
      .eq('status','active').gt('stock_quantity',0)
      .order('created_at',{ascending:false});
    if (error) {
      console.error('Could not load the Pancham Records catalog:', error.message);
      ['#arrivalGrid','#arrivalPageGrid','#preownedGrid'].forEach(selector => {
        const grid = document.querySelector(selector);
        if (grid) { grid.innerHTML = '<p class="catalog-empty">Records are unavailable right now. Please try again shortly.</p>'; grid.classList.add('catalog-loaded'); }
      });
      document.querySelectorAll('#genres .genre-grid,#page-shop-by-genre .genre-grid').forEach(grid => { grid.innerHTML = '<p class="catalog-empty">Collections are unavailable right now.</p>'; grid.classList.add('catalog-loaded'); });
      loadRecentlySold();
      loadTestimonials();
      return;
    }
    activeProducts = data || [];
    activeProducts.forEach(product => product.product_images?.sort((a,b) => a.display_order - b.display_order));
    const fresh = activeProducts.filter(p => String(p.condition_type || '').toLowerCase() === 'new');
    const preowned = activeProducts.filter(p => String(p.condition_type || '').toLowerCase() === 'preowned');
    const arrivals = document.getElementById('arrivalGrid');
    const preownedGrid = document.getElementById('preownedGrid');
    const arrivalPage = document.getElementById('arrivalPageGrid');
    if (arrivals) arrivals.innerHTML = fresh.length ? fresh.map(productCard).join('') : '<p class="catalog-empty">No new records are listed yet.</p>';
    if (arrivalPage) arrivalPage.innerHTML = fresh.length ? fresh.map(productCard).join('') : '<p class="catalog-empty">No new records are listed yet.</p>';
    if (preownedGrid) preownedGrid.innerHTML = preowned.length ? preowned.map(productCard).join('') : '<p class="catalog-empty">No pre-owned records are listed yet.</p>';
    arrivals?.classList.add('catalog-loaded'); arrivalPage?.classList.add('catalog-loaded'); preownedGrid?.classList.add('catalog-loaded');
    renderTagGroups(activeProducts);
    renderDiscounts(activeProducts);
    loadRecentlySold();
    loadTestimonials();
  }

  async function loadRecentlySold() {
    let section = document.getElementById('recently-sold-strip');
    if (!section) {
      section = document.createElement('section'); section.id = 'recently-sold-strip'; section.className = 'recently-sold-strip';
      document.getElementById('hero')?.after(section);
    }
    const { data, error } = await client.rpc('get_public_recent_sales', { limit_count: 8 });
    if (error || !data.length) { section.hidden = true; return; }
    section.hidden = false;
    const cards = data.map(row => `<article class="recent-sale-card"><span class="recent-open" aria-hidden="true">↗</span><strong>${esc(row.product_title)}</strong><span>${esc(row.format || 'Vinyl Record')}</span><b>${price(row.unit_price)}</b></article>`).join('');
    section.innerHTML = `<div class="recent-sale-inner"><h2>Recently Sold</h2><div class="recent-sale-track">${cards}${cards}</div></div>`;
    section.addEventListener('mouseenter', () => section.classList.add('paused'));
    section.addEventListener('mouseleave', () => section.classList.remove('paused'));
  }

  async function loadTestimonials() {
    let section = document.getElementById('customer-testimonials');
    const features = document.querySelector('.features');
    if (!section && features) {
      section = document.createElement('section'); section.id = 'customer-testimonials'; section.className = 'customer-testimonials';
      features.before(section);
    }
    if (!section) return;
    const { data, error } = await client.from('testimonials').select('display_name,rating,message,created_at').eq('status','approved').order('created_at',{ascending:false}).limit(6);
    if (error) { section.hidden = true; return; }
    if (!data?.length) {
      section.hidden = false;
      section.innerHTML = '<div class="wrap"><div class="testimonial-heading"><h2>What our clients say</h2></div><p class="testimonial-empty">Customer stories will appear here after approval.</p></div>';
      return;
    }
    section.hidden = false;
    let start = 0;
    const draw = () => {
      const page = Array.from({length:Math.min(3,data.length)},(_,i)=>data[(start+i)%data.length]);
      section.innerHTML = `<div class="wrap"><div class="testimonial-heading"><h2>What our clients say</h2><div><button type="button" data-testimonial-prev aria-label="Previous testimonials">‹</button><button type="button" data-testimonial-next aria-label="Next testimonials">›</button></div></div><div class="testimonial-grid">${page.map(row => `<article class="testimonial-card"><div class="testimonial-customer"><span>${esc(row.display_name.trim().charAt(0).toUpperCase())}</span><div><strong>${esc(row.display_name)}</strong><small>Verified customer</small></div></div><div class="testimonial-stars">${'★'.repeat(row.rating)}</div><blockquote>${esc(row.message)}</blockquote><small class="testimonial-date">${new Date(row.created_at).toLocaleDateString('en-IN')}</small></article>`).join('')}</div></div>`;
      section.querySelector('[data-testimonial-prev]')?.addEventListener('click',()=>{start=(start-1+data.length)%data.length;draw();});
      section.querySelector('[data-testimonial-next]')?.addEventListener('click',()=>{start=(start+1)%data.length;draw();});
    };
    draw();
  }

  function addTestimonialDialog() {
    if (document.getElementById('testimonial-modal')) return;
    document.body.insertAdjacentHTML('beforeend', `<div class="testimonial-modal-backdrop" id="testimonial-modal"><section class="testimonial-modal" role="dialog" aria-modal="true" aria-labelledby="testimonial-title"><div class="testimonial-modal-intro"><h2 id="testimonial-title">Share Your Experience</h2><p>Your feedback helps us improve our collection and services for everyone!</p><small>Once the admin approves your feedback, it will appear in testimonials.</small><h3>Your rating</h3><div class="rating-stars" role="radiogroup" aria-label="Your rating">${[1,2,3,4,5].map(n=>`<button type="button" aria-label="${n} stars" data-rating="${n}">★</button>`).join('')}</div></div><form id="testimonial-form"><button type="button" class="testimonial-modal-close" aria-label="Close">×</button><label>Your name<input name="display_name" required maxlength="80"></label><label>Your feedback<textarea name="message" required maxlength="1600" placeholder="Tell us what you think about our services and collection…"></textarea></label><p id="testimonial-message" role="status"></p><div class="testimonial-form-actions"><button type="button" data-close-testimonial>Cancel</button><button type="submit">Submit Review</button></div></form></section></div>`);
    const modal = document.getElementById('testimonial-modal'); let rating = 0;
    modal.querySelectorAll('[data-rating]').forEach(button => button.addEventListener('click', () => { rating = Number(button.dataset.rating); modal.querySelectorAll('[data-rating]').forEach(star => star.classList.toggle('selected', Number(star.dataset.rating) <= rating)); }));
    modal.querySelectorAll('[data-close-testimonial],.testimonial-modal-close').forEach(button => button.addEventListener('click', () => modal.remove()));
    modal.addEventListener('click',event=>{if(event.target===modal)modal.remove()});
    modal.querySelector('form').addEventListener('submit',async event=>{
      event.preventDefault();const form=new FormData(event.currentTarget);const message=document.getElementById('testimonial-message');
      if(!rating){message.textContent='Choose a rating before submitting.';return;}
      const {error}=await client.from('testimonials').insert({display_name:String(form.get('display_name')).trim(),rating,message:String(form.get('message')).trim(),status:'pending'});
      if(error){message.textContent=error.message;return;}
      message.textContent='Thank you. Your review is waiting for admin approval.';event.currentTarget.reset();
    });
  }

  await client.auth.getSession().then(({data})=>{currentSession=data.session;});
  // Keep the storefront open to browse; account and cart actions require sign-in.
  document.addEventListener('click', event => {
    const cartButton = event.target.closest('#cartButton,button.add-cart[data-db-product]');
    if (cartButton) {
      if (!currentSession) { event.preventDefault(); event.stopImmediatePropagation(); location.href = `customer-login.html?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`; return; }
      const addButton = event.target.closest('button.add-cart[data-db-product]');
      if (addButton) {
        const name=addButton.dataset.name||'Record',amount=Number(addButton.dataset.price||0),found=window.panchamCart?.find(item=>item.name===name);
        if(found)found.qty+=1;else window.panchamCart?.push({name,price:amount,qty:1});
        window.panchamRenderCart?.();window.panchamShowToast?.(`${name} added to cart`);
      }
    }
    if (event.target.closest('#accountButton')) { event.preventDefault(); event.stopImmediatePropagation(); location.href = 'customer-login.html'; return; }
    const card = event.target.closest('.pancham-live-card');
    if (card && !event.target.closest('button,a')) location.href = card.dataset.productUrl;
    if (event.key === 'Enter' && event.target.matches('.pancham-live-card')) location.href = event.target.dataset.productUrl;
    if (event.target.closest('.hero-copy a.btn,.promo-pair .promo-tile')) { event.preventDefault(); }
  }, true);
  document.addEventListener('keydown', event => { if(event.key==='Enter'&&event.target.matches('.pancham-live-card')) location.href=event.target.dataset.productUrl; });

  document.addEventListener('click', event => { if (event.target.closest('#testimonial-fab')) addTestimonialDialog(); }, true);
  const backTop = document.getElementById('backTop');
  if (backTop && !document.getElementById('testimonial-fab')) {
    const fab = document.createElement('button'); fab.id='testimonial-fab'; fab.type='button'; fab.setAttribute('aria-label','Add Testimonial'); fab.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v9a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-4.4a2.5 2.5 0 0 1-1-2.1z"/><path d="m9 12 5.8-5.8 2 2L11 14H9z"/></svg><span class="testimonial-fab-label">Add Testimonial</span>'; backTop.before(fab);
  }
  document.querySelectorAll('.reviews').forEach(item=>item.remove());
  await loadCatalog();
  client.channel('pancham-public-catalog').on('postgres_changes',{event:'*',schema:'public',table:'products'},loadCatalog).subscribe();
  client.channel('pancham-public-testimonials').on('postgres_changes',{event:'*',schema:'public',table:'testimonials'},loadTestimonials).subscribe();
})();
