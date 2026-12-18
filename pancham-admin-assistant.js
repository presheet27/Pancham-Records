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
        <div class="pa-composer"><div class="pa-suggestions"><button type="button" class="pa-suggestion">How many products are active?</button><button type="button" class="pa-suggestion">Show low stock products</button><button type="button" class="pa-suggestion">Summarize orders by status</button><button type="button" class="pa-suggestion">Show saved series names</button><button type="button" class="pa-suggestion">Show PRN series records</button><button type="button" class="pa-suggestion">Summarize this month on the dashboard</button><button type="button" class="pa-suggestion">Find product details for Duniya Meri Jeb Mein</button></div><form class="pa-form"><label class="sr-only" for="pancham-assistant-input">Ask a question</label><input id="pancham-assistant-input" class="pa-input" autocomplete="off" placeholder="Ask about products, orders, or series…"><button class="pa-send" type="submit">Send</button></form><p class="pa-footnote">Read-only assistant · Uses the data your admin account can access</p></div>`;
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
    }
    fab.hidden = false;
    fab.setAttribute('aria-expanded', String(!panel.hidden));
    panel.dataset.connected = 'true';
    const messages = panel.querySelector('#pancham-assistant-messages');
    if (!messages.childElementCount) appendMessage(messages, 'Hi! Ask about dashboard metrics, product details, stock, orders, customers, artists, or series names and records. I’ll check the live database.', 'assistant');
  }

  function appendMessage(container, text, kind) {
    const message = document.createElement('div');
    message.className = `pa-message ${kind}`;
    message.textContent = text;
    container.append(message);
    container.scrollTop = container.scrollHeight;
    return message;
  }

  async function answerQuestion(supabase, question) {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) throw new Error('Your admin session expired. Sign in again.');
    const response = await fetch('/api/admin-assistant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ question })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'The assistant could not fetch that data.');
    return payload.answer || 'The assistant returned no answer.';
  }

  function unmount() {
    const panel = document.getElementById('pancham-assistant-panel');
    const fab = document.getElementById('pancham-assistant-button');
    if (panel) {
      panel.hidden = true;
      panel.querySelector('#pancham-assistant-messages')?.replaceChildren();
      const form = panel.querySelector('.pa-form');
      form?.reset();
    }
    if (fab) fab.hidden = true;
  }

  window.addEventListener('pagehide', () => {
    const panel = document.getElementById('pancham-assistant-panel');
    panel?.querySelector('#pancham-assistant-messages')?.replaceChildren();
    panel?.querySelector('.pa-form')?.reset();
  });

  window.panchamAdminAssistant = { mount, unmount };
})();
