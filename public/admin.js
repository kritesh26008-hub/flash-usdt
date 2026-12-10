// Flash USDT admin panel (/admin)
(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const fmt = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function escapeHtml(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2400); }
  function adminError(msg) { const e = $('#adminErr'); if (!msg) { e.classList.remove('show'); return; } e.textContent = msg; e.classList.add('show'); }

  let token = sessionStorage.getItem('adminToken') || '';
  let settings = { rate: 9.7068, minAmount: 22, wallets: [] };
  let orders = [];

  async function api(path, opts = {}) {
    const r = await fetch(path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(opts.headers || {}) },
    });
    const data = await r.json().catch(() => ({}));
    if (r.status === 401 && token) { logout(); throw new Error('Session ended. Sign in again.'); }
    if (!r.ok) throw new Error(data.error || 'Request failed');
    return data;
  }

  // ---------- login ----------
  async function login() {
    const err = $('#loginErr'); err.classList.remove('show');
    const pw = $('#pw').value;
    if (!pw) { err.textContent = 'Enter the admin password.'; err.classList.add('show'); return; }
    try {
      const r = await fetch('/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || 'Wrong password');
      token = data.token;
      sessionStorage.setItem('adminToken', token);
      await enter();
    } catch (e) { err.textContent = e.message; err.classList.add('show'); }
  }
  function logout() { token = ''; sessionStorage.removeItem('adminToken'); $('#adminApp').classList.add('hidden'); $('#loginWrap').classList.remove('hidden'); }
  $('#loginBtn').addEventListener('click', login);
  $('#pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
  $('#logoutBtn').addEventListener('click', logout);

  // ---------- navigation ----------
  function showView(name) {
    ['overview', 'wallets', 'orders', 'settings'].forEach((v) => $('#view-' + v).classList.toggle('hidden', v !== name));
    $$('.side-nav button').forEach((b) => b.classList.toggle('on', b.dataset.view === name));
  }
  $$('.side-nav button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));
  $$('[data-goto]').forEach((b) => b.addEventListener('click', () => showView(b.dataset.goto)));

  // ---------- load ----------
  async function enter() {
    $('#loginWrap').classList.add('hidden');
    $('#adminApp').classList.remove('hidden');
    await reloadAll();
  }
  async function reloadAll() {
    adminError('');
    try {
      settings = await api('/api/admin/settings');
      orders = await api('/api/admin/orders');
      renderAll();
    } catch (e) { adminError(e.message); }
  }
  function renderAll() {
    $('#overviewDate').textContent = 'Orders and volume from your user panel · ' + new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    $('#stTotal').textContent = orders.length;
    $('#stProc').textContent = orders.filter((o) => o.status === 'processing').length;
    $('#stDone').textContent = orders.filter((o) => o.status === 'completed').length;
    $('#stVol').textContent = fmt(orders.reduce((s, o) => s + Number(o.amountUSDT || 0), 0));
    $('#setRate').value = settings.rate;
    $('#setMin').value = settings.minAmount;
    const sumToggle = $('#setShowSummary');
    if (sumToggle) sumToggle.checked = settings.showOrderSummary !== false;
    updatePreview();
    renderWallets();
    renderOrders();
  }
  function updatePreview() {
    const rate = Number($('#setRate').value || settings.rate || 0);
    const min = Number($('#setMin').value || settings.minAmount || 22);
    $('#prevMin').textContent = fmt(min);
    $('#prevFlash').textContent = fmt(rate * min);
  }
  $('#setRate').addEventListener('input', updatePreview);
  $('#setMin').addEventListener('input', updatePreview);

  // ---------- wallets ----------
  function renderWallets() {
    const wrap = $('#walletRows');
    if (!settings.wallets.length) { wrap.innerHTML = '<div class="empty">No wallets yet. Add one above.</div>'; return; }
    wrap.innerHTML = settings.wallets.map((w, i) => `
      <div class="wallet-card" style="margin-bottom:12px">
        <div class="wallet-top">
          <span class="coin ${w.network === 'TRC20' ? 'usdt' : 'bnb'}" style="width:30px;height:30px;font-size:13px">${w.network === 'TRC20' ? 'T' : 'B'}</span>
          <span style="font-weight:500">${escapeHtml(w.label || 'Wallet')}</span>
          <span class="badge-net">${w.network}</span>
          <span style="margin-left:auto"><label class="switch"><input type="checkbox" class="w-active" data-i="${i}" ${w.active ? 'checked' : ''}> Active</label></span>
        </div>
        <div class="addr">${escapeHtml(w.address)}</div>
        <div class="wallet-actions">
          <button class="btn btn-ghost btn-sm w-copy" data-i="${i}">Copy</button>
          <button class="btn btn-ghost btn-sm w-del" data-i="${i}" style="color:#ff8589">Delete</button>
        </div>
      </div>`).join('');
    wrap.querySelectorAll('.w-active').forEach((c) => c.addEventListener('change', () => { settings.wallets[Number(c.dataset.i)].active = c.checked; }));
    wrap.querySelectorAll('.w-copy').forEach((b) => b.addEventListener('click', () => {
      const a = settings.wallets[Number(b.dataset.i)].address;
      if (navigator.clipboard) navigator.clipboard.writeText(a).then(() => toast('Address copied'));
    }));
    wrap.querySelectorAll('.w-del').forEach((b) => b.addEventListener('click', () => {
      settings.wallets.splice(Number(b.dataset.i), 1);
      renderWallets(); toast('Wallet removed — press Save wallets');
    }));
  }
  $('#wNet').addEventListener('change', () => {
    $('#wAddrHint').textContent = $('#wNet').value === 'TRC20' ? 'TRC20 addresses start with T and are 34 characters.' : 'BEP20 addresses start with 0x and are 42 characters.';
  });
  $('#addWalletBtn').addEventListener('click', () => {
    adminError('');
    const net = $('#wNet').value;
    const addr = $('#wAddr').value.trim();
    const label = $('#wLabel').value.trim() || ('Primary ' + net + ' wallet');
    if (!addr) return adminError('Paste a wallet address first.');
    if (net === 'TRC20' && !/^T/.test(addr)) return adminError('TRC20 address should start with T.');
    if (net === 'BEP20' && !/^0x/.test(addr)) return adminError('BEP20 address should start with 0x.');
    if (settings.wallets.some((w) => w.address === addr)) return adminError('This address is already saved.');
    settings.wallets.push({ id: 'w' + Date.now(), network: net, label, address: addr, active: true });
    $('#wAddr').value = ''; $('#wLabel').value = '';
    renderWallets();
    toast('Wallet added — press Save wallets');
  });

  async function saveSettings() {
    adminError('');
    const sumToggle = $('#setShowSummary');
    if (sumToggle) settings.showOrderSummary = sumToggle.checked;
    try {
      settings = await api('/api/admin/settings', { method: 'POST', body: JSON.stringify(settings) });
      renderAll();
      toast('Saved');
    } catch (e) { adminError(e.message); }
  }
  $('#saveWalletsBtn').addEventListener('click', saveSettings);
  $('#saveSettingsBtn').addEventListener('click', async () => {
    settings.rate = Number($('#setRate').value) || settings.rate;
    settings.minAmount = Number($('#setMin').value) || settings.minAmount;
    await saveSettings();
  });

  // ---------- orders ----------
  function renderOrders() {
    const tb = $('#orderRows');
    $('#ordersEmpty').classList.toggle('hidden', orders.length > 0);
    tb.innerHTML = orders.map((o) => `
      <tr>
        <td class="mono" style="font-family:var(--mono)">${escapeHtml(o.txId)}</td>
        <td style="font-family:var(--font);color:var(--text-2);font-size:13px">${new Date(o.createdAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
        <td>${fmt(o.amountUSDT)} USDT<br><span style="color:var(--text-3);font-size:12px">→ ${fmt(o.flashAmount)} Flash</span></td>
        <td><span class="badge-net">${escapeHtml(o.paymentNetwork)}</span></td>
        <td class="mono" style="font-family:var(--mono);font-size:12px;max-width:180px;word-break:break-all" title="${escapeHtml(o.destinationWallet)}">${escapeHtml(o.destinationWallet.slice(0, 18))}…<br><span style="color:var(--text-3)">${escapeHtml(o.destinationNetwork)}</span></td>
        <td>${o.paymentProof ? `<img class="thumb" src="${o.paymentProof.dataUrl}" data-proof="${o.id}" alt="Payment screenshot">` : '<span style="color:var(--text-3);font-size:13px">No screenshot</span>'}</td>
        <td>
          <select class="input order-status" data-id="${o.id}" style="height:36px;width:140px;font-size:13px">
            <option value="processing" ${o.status === 'processing' ? 'selected' : ''}>Processing</option>
            <option value="completed" ${o.status === 'completed' ? 'selected' : ''}>Completed</option>
            <option value="rejected" ${o.status === 'rejected' ? 'selected' : ''}>Rejected</option>
          </select>
        </td>
        <td><button class="btn btn-ghost btn-sm order-del" data-id="${o.id}" data-tx="${escapeHtml(o.txId)}" style="color:#ff8589">Delete</button></td>
      </tr>`).join('');
    tb.querySelectorAll('.thumb').forEach((img) => img.addEventListener('click', () => openProof(img.dataset.proof)));
    tb.querySelectorAll('.order-del').forEach((btn) => btn.addEventListener('click', async () => {
      if (!confirm('Delete order ' + btn.dataset.tx + '? The user will no longer be able to track it.')) return;
      try {
        await api('/api/admin/orders/' + encodeURIComponent(btn.dataset.id), { method: 'DELETE' });
        toast('Order deleted');
        await reloadAll();
      } catch (e) { adminError(e.message); }
    }));
    tb.querySelectorAll('.order-status').forEach((sel) => sel.addEventListener('change', async () => {
      try {
        await api('/api/admin/orders/' + encodeURIComponent(sel.dataset.id), { method: 'PATCH', body: JSON.stringify({ status: sel.value }) });
        toast('Order updated to ' + sel.value);
        await reloadAll();
      } catch (e) { adminError(e.message); }
    }));
  }
  function openProof(id) {
    const o = orders.find((x) => x.id === id);
    if (!o || !o.paymentProof) return;
    $('#proofTitle').textContent = o.txId + ' · payment screenshot';
    $('#proofMeta').textContent = fmt(o.amountUSDT) + ' USDT · ' + o.paymentNetwork + ' · sent to ' + o.paymentAddress;
    $('#proofImg').src = o.paymentProof.dataUrl;
    $('#proofSummary').innerHTML = `
      <div class="summary-row"><span class="k">Destination wallet</span><span class="v">${escapeHtml(o.destinationWallet)}</span></div>
      <div class="summary-row"><span class="k">Flash USDT to send</span><span class="v">${fmt(o.flashAmount)}</span></div>
      <div class="summary-row"><span class="k">Status</span><span class="v">${escapeHtml(o.status)}</span></div>`;
    $('#proofModal').classList.add('open');
  }
  $('#proofClose').addEventListener('click', () => $('#proofModal').classList.remove('open'));
  $('#proofModal').addEventListener('click', (e) => { if (e.target.id === 'proofModal') e.currentTarget.classList.remove('open'); });

  // boot: if a token exists, try to enter
  if (token) enter().catch(() => logout());
})();
