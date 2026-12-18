(function () {
  const mount = document.getElementById('pancham-site-header');
  if (!mount) return;
  mount.innerHTML = `<div class="utility"><div class="wrap"><span>Emergency support hotline: +91 9422577724</span></div></div>
    <header class="header"><div class="wrap"><a class="brand" href="PR User.html#top" aria-label="Pancham Records home"><span class="brand-mark"><img src="/assets/pancham-records-full-logo.png" alt=""></span><span class="brand-copy"><span class="brand-name">Pancham Records</span></span></a>
      <nav class="main-nav" aria-label="Main navigation"><a href="PR User.html#page-shop-by-genre">Shop by genre</a><a href="PR User.html#top-sellers">Top sellers</a><a href="PR User.html#page-new-arrivals">Just arrived</a><a href="PR User.html#sale">Special offers</a><a href="PR User.html#staff-picks">Staff picks</a></nav>
      <div class="header-actions"><select class="country" id="currencyButton" aria-label="Display currency"><option value="INR">IN (₹)</option><option value="USD">US ($)</option><option value="GBP">UK (£)</option><option value="EUR">EU (€)</option></select><button class="action-icon" type="button" id="searchButton" aria-label="Search">⌕</button><button class="action-icon" type="button" id="accountButton" aria-label="Account">♙</button><button class="action-icon" type="button" id="cartButton" aria-label="Shopping cart">♧<span class="cart-count" id="cartCount">0</span></button><button class="mobile-toggle" type="button" id="mobileToggle" aria-label="Open menu">☰</button></div>
    </div></header><nav class="mobile-menu-panel" id="mobileMenu"><a href="PR User.html#page-shop-by-genre">Shop by genre</a><a href="PR User.html#top-sellers">Top sellers</a><a href="PR User.html#page-new-arrivals">Just arrived</a><a href="PR User.html#sale">Special offers</a><a href="PR User.html#staff-picks">Staff picks</a></nav>
    <div class="search-panel" id="searchPanel"><div class="wrap"><input id="searchInput" type="search" placeholder="Search records, artists and genres"><button id="searchClose" type="button" aria-label="Close search">×</button></div></div>`;
  const currency = document.getElementById('currencyButton');
  currency.value = localStorage.getItem('pancham-display-currency') || 'INR';
  currency.addEventListener('change', () => localStorage.setItem('pancham-display-currency', currency.value));
  if (document.getElementById('top')) return; // PR User binds the remaining controls to its existing cart and search UI.
  const mobile = document.getElementById('mobileMenu');
  document.getElementById('mobileToggle')?.addEventListener('click', () => mobile.classList.toggle('open'));
  document.getElementById('searchButton')?.addEventListener('click', () => document.getElementById('searchPanel').classList.toggle('open'));
  document.getElementById('searchClose')?.addEventListener('click', () => document.getElementById('searchPanel').classList.remove('open'));
  document.getElementById('searchInput')?.addEventListener('keydown', event => { if (event.key === 'Enter') location.href = `PR User.html#search=${encodeURIComponent(event.target.value)}`; });
  document.addEventListener('click', event => {
    if (!event.target.closest('#accountButton,#cartButton')) return;
    event.preventDefault();
    window.panchamSupabaseReady?.then(async client => {
      const { data } = await client?.auth.getSession() || { data: { session: null } };
      if (!data?.session) location.href = 'customer-login.html';
      else if (event.target.closest('#cartButton')) location.href = 'PR User.html#cart';
    });
  }, true);
})();
