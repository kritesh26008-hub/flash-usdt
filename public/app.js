// Flash USDT user panel
(function () {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];

  let settings = { rate: 9.7068, minAmount: 22, wallets: [] };
  let payNetwork = 'TRC20';
  let selectedWallet = null;
  let proofData = null; // {name, dataUrl}
  let currentTxId = null;

  const fmt = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtRate = (n) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 4 });

  function toast(msg) {
    const t = $('#toast2'); t.textContent = msg; t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2200);
  }
  function copyText(text, msg) {
    const done = () => toast(msg || 'Copied');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    else fallbackCopy(text, done);
  }
  function fallbackCopy(text, done) {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta);
    ta.select(); try { document.execCommand('copy'); } catch (e) {} ta.remove(); done();
  }
  function flowError(msg) {
    const e = $('#flowErr');
    if (!msg) { e.classList.remove('show'); e.textContent = ''; return; }
    e.textContent = msg; e.classList.add('show'); e.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // ---------- settings ----------
  async function loadSettings() {
    try {
      const r = await fetch('/api/settings');
      if (r.ok) settings = await r.json();
    } catch (e) { /* keep defaults so the page still explains the flow */ }
    $('#metaRate').textContent = `1 USDT = ${fmtRate(settings.rate)} Flash USDT`;
    $('#metaMin').textContent = `${settings.minAmount} USDT`;
    if ($('#tickRate')) $('#tickRate').textContent = `1 = ${fmtRate(settings.rate)}`;
    if ($('#tickMin')) $('#tickMin').textContent = `${settings.minAmount} USDT`;
    $('#heroRate').textContent = `1 USDT = ${fmtRate(settings.rate)} Flash USDT`;
    $('#rateNote').textContent = `1 USDT = ${fmtRate(settings.rate)} Flash USDT`;
    $('#amountHint').textContent = `Minimum order is ${settings.minAmount} USDT`;
    const amt = $('#amountInput'); amt.min = settings.minAmount;
    if (Number(amt.value) < settings.minAmount) amt.value = settings.minAmount;
    const hero = $('#heroAmount'); hero.min = settings.minAmount;
    if (Number(hero.value) < settings.minAmount) hero.value = settings.minAmount;
    // Admin can delete/hide the Order summary card from /admin > Settings.
    // When off, remove it from the page completely so no user can see it.
    if (settings.showOrderSummary === false) {
      const card = $('#sideSummaryCard');
      if (card) card.remove();
    }
    renderRateTable();
    updateCalc();
    renderWallets();
  }

  function renderRateTable() {
    const rows = [22, 50, 100, 250, 500];
    $('#rateTable').innerHTML = rows.map((a) =>
      `<tr><td>${fmt(a)}</td><td>${fmt(a * settings.rate)}</td></tr>`).join('');
  }

  // ---------- calculator (hero + step 1 stay in sync) ----------
  function amountValue() {
    const v = Number($('#amountInput').value || 0);
    return isNaN(v) ? 0 : v;
  }
  function syncSide(v) {
    const sp = $('#sidePay'), sr = $('#sideReceive'), sn = $('#sideNet');
    if (sp) sp.textContent = fmt(v) + ' USDT';
    if (sr) sr.textContent = fmt(v * settings.rate) + ' Flash USDT';
    if (sn) sn.textContent = payNetwork;
    $$('.quick-amounts button').forEach((b) => b.classList.toggle('on', Number(b.dataset.amt) === Number(v)));
  }
  function updateCalc(from) {
    const v = amountValue();
    const receive = v > 0 ? fmt(v * settings.rate) : '0.00';
    $('#calcReceive').textContent = receive;
    $('#heroReceive').textContent = receive;
    $$('[data-coin-amt]').forEach((el) => (el.textContent = fmt(v)));
    $('#payAmount').textContent = fmt(v);
    syncSide(v);
    if (from !== 'hero') $('#heroAmount').value = $('#amountInput').value || '';
    if (from !== 'step') $('#amountInput').value = $('#heroAmount').value || '';
    // re-derive receive if hero changed
    if (from === 'hero') {
      const hv = Number($('#heroAmount').value || 0);
      $('#calcReceive').textContent = hv > 0 ? fmt(hv * settings.rate) : '0.00';
      $('#heroReceive').textContent = $('#calcReceive').textContent;
      $$('[data-coin-amt]').forEach((el) => (el.textContent = fmt(hv)));
      $('#payAmount').textContent = fmt(hv);
      syncSide(hv);
    }
  }
  // quick amount buttons (hero ticket + step 1)
  $$('.quick-amounts button').forEach((b) => b.addEventListener('click', () => {
    $('#amountInput').value = b.dataset.amt;
    $('#heroAmount').value = b.dataset.amt;
    updateCalc('step');
  }));
  $('#amountInput').addEventListener('input', () => updateCalc('step'));
  $('#heroAmount').addEventListener('input', () => updateCalc('hero'));
  $('#heroContinue').addEventListener('click', () => {
    $('#amountInput').value = $('#heroAmount').value;
    updateCalc('step');
    document.getElementById('buy').scrollIntoView({ behavior: 'smooth' });
    setTimeout(() => $('#amountInput').focus({ preventScroll: true }), 500);
  });

  // ---------- steps ----------
  function goStep(n) {
    $$('.panel-step').forEach((p) => p.classList.remove('on'));
    $('#step' + n).classList.add('on');
    $$('#flowSteps .fstep').forEach((s) => {
      const k = Number(s.dataset.step);
      s.classList.toggle('on', k === n);
      s.classList.toggle('done', k < n);
      s.querySelector('.n').textContent = k < n ? 'OK' : String(k);
    });
    flowError('');
    const bar = $('#flowProgress');
    if (bar) bar.style.width = (n * 25) + '%';
    if (n === 2) renderWallets();
  }

  // ---------- payment screen ----------
  function activeWallets(net) { return (settings.wallets || []).filter((w) => w.network === net); }

  function renderWallets() {
    const list = activeWallets(payNetwork);
    $('#payNetLabel').textContent = payNetwork;
    const wrap = $('#walletList');
    if (!list.length) {
      selectedWallet = null;
      wrap.innerHTML = `<div class="err show"><b>Sorry, payment is not available right now.</b><br>Admin has not added an active ${payNetwork} wallet yet, so no payment address is shown. Please do not pay anywhere else. Contact <a href="https://t.me/FastChangerr" target="_blank" rel="noopener" style="color:#ff8589;text-decoration:underline">@FastChangerr</a> on Telegram or try again later.</div>`;
      $('#qrWrap').classList.add('hidden');
      return;
    }
    selectedWallet = list[0];
    wrap.innerHTML = list.map((w, i) => `
      <div class="wallet-card ${i === 0 ? 'sel' : ''}" data-wallet="${w.address}">
        <div class="wallet-top">
          <span class="coin ${w.network === 'TRC20' ? 'usdt' : 'bnb'}" style="width:30px;height:30px;font-size:13px">${w.network === 'TRC20' ? 'T' : 'B'}</span>
          <span style="font-weight:500">${escapeHtml(w.label || (w.network + ' wallet'))}</span>
          <span class="badge-net">${w.network}</span>
        </div>
        <div class="addr">${escapeHtml(w.address)}</div>
        <div class="wallet-actions">
          <button class="btn btn-ghost btn-sm copy-addr" data-addr="${escapeHtml(w.address)}">Copy address</button>
          ${list.length > 1 ? `<button class="btn btn-primary btn-sm pick-wallet" data-i="${i}">Use this wallet</button>` : ''}
        </div>
      </div>`).join('');
    wrap.querySelectorAll('.copy-addr').forEach((b) => b.addEventListener('click', () => copyText(b.dataset.addr, 'Wallet address copied')));
    wrap.querySelectorAll('.pick-wallet').forEach((b) => b.addEventListener('click', () => {
      selectedWallet = list[Number(b.dataset.i)];
      wrap.querySelectorAll('.wallet-card').forEach((c) => c.classList.toggle('sel', c.dataset.wallet === selectedWallet.address));
      drawQr(selectedWallet.address);
    }));
    drawQr(selectedWallet.address);
  }

  function drawQr(text) {
    const box = $('#qrBox'); box.innerHTML = '';
    if (window.QRCode) {
      try { new window.QRCode(box, { text, width: 152, height: 152, correctLevel: window.QRCode.CorrectLevel.M }); $('#qrWrap').classList.remove('hidden'); return; } catch (e) {}
    }
    $('#qrWrap').classList.add('hidden');
  }

  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function setPayNetwork(net) {
    payNetwork = net === 'BEP20' ? 'BEP20' : 'TRC20';
    $$('#payNetChips .chip').forEach((c) => c.classList.toggle('on', c.dataset.net === payNetwork));
    $$('#heroNetTabs .term-tab').forEach((c) => c.classList.toggle('on', c.dataset.net === payNetwork));
    $$('[data-netrow]').forEach((r) => r.classList.toggle('on', r.dataset.netrow === payNetwork));
    $('#destNet').value = payNetwork;
    syncSide(amountValue());
    renderWallets();
    updateDestHint();
  }
  $('#payNetChips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-net]'); if (!btn) return;
    setPayNetwork(btn.dataset.net);
  });
  const heroTabs = $('#heroNetTabs');
  if (heroTabs) heroTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-net]'); if (!btn) return;
    setPayNetwork(btn.dataset.net);
  });
  $$('[data-netrow]').forEach((r) => r.addEventListener('click', () => setPayNetwork(r.dataset.netrow)));

  $('#toStep2').addEventListener('click', () => {
    const v = amountValue();
    if (!v || v < settings.minAmount) return flowError(`Minimum order is ${settings.minAmount} USDT. You entered ${v || 0} USDT.`);
    goStep(2);
  });
  $('#back1').addEventListener('click', () => goStep(1));
  $('#toStep3').addEventListener('click', () => {
    if (!selectedWallet) return flowError(`Sorry, payment failed to continue: admin has not added an active ${payNetwork} wallet yet. Please contact @FastChangerr on Telegram or try again later. Do not pay anywhere else.`);
    goStep(3);
  });
  $('#back2').addEventListener('click', () => goStep(2));

  // ---------- proof upload (compress before sending) ----------
  function compressImage(file, cb) {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 1200;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        cb(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => cb(reader.result);
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }
  function handleProof(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) return flowError('Please upload an image file (PNG, JPG or WEBP).');
    compressImage(file, (dataUrl) => {
      proofData = { name: file.name, dataUrl };
      const prev = $('#proofPreview'); prev.src = dataUrl; prev.classList.remove('hidden');
      $('#dropText').innerHTML = escapeHtml(file.name) + '<br><span style="color:var(--text-3);font-size:13px">Tap to change the screenshot</span>';
      flowError('');
    });
  }
  $('#proofInput').addEventListener('change', (e) => handleProof(e.target.files[0]));
  const dz = $('#dropZone');
  ['dragover', 'dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => {
    e.preventDefault();
    dz.style.borderColor = ev === 'dragover' ? 'var(--accent)' : '';
    if (ev === 'drop') handleProof(e.dataTransfer.files[0]);
  }));

  // ---------- destination wallet ----------
  const TRC20_RE = /^T[a1-km-zA-HJ-NP-Z1-9]{33}$/;
  const BEP20_RE = /^0x[a-fA-F0-9]{40}$/;
  function updateDestHint() {
    const net = $('#destNet').value;
    $('#destHint').textContent = net === 'TRC20'
      ? 'TRC20 address: starts with T, 34 characters. Double-check it before submitting.'
      : 'BEP20 address: starts with 0x, 42 characters. Double-check it before submitting.';
  }
  $('#destNet').addEventListener('change', updateDestHint);

  // ---------- submit ----------
  $('#submitOrder').addEventListener('click', async () => {
    flowError('');
    if (!proofData) return flowError('Upload your payment screenshot first.');
    const destNet = $('#destNet').value;
    const dest = $('#destWallet').value.trim();
    const ok = destNet === 'TRC20' ? TRC20_RE.test(dest) : BEP20_RE.test(dest);
    if (!ok) return flowError(destNet === 'TRC20' ? 'That is not a valid TRC20 address. It should start with T and be 34 characters.' : 'That is not a valid BEP20 address. It should start with 0x and be 42 characters.');
    if (!$('#confirmSend').checked) return flowError('Tick the confirmation box to continue.');
    const v = amountValue();
    if (!v || v < settings.minAmount) return flowError(`Minimum order is ${settings.minAmount} USDT.`);

    const btn = $('#submitOrder'); btn.disabled = true; btn.textContent = 'Submitting';
    try {
      const r = await fetch('/api/orders', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountUSDT: v,
          paymentNetwork: payNetwork,
          paymentAddress: selectedWallet ? selectedWallet.address : '',
          destinationNetwork: destNet,
          destinationWallet: dest,
          paymentProof: proofData,
        }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Could not submit your order.');
      currentTxId = data.txId;
      $('#txIdOut').textContent = data.txId;
      $('#trackInput').value = data.txId;
      setStatusPill($('#orderStatus'), data.status);
      $('#orderSummary').innerHTML = summaryHtml(data);
      goStep(4);
      toast('Order submitted');
    } catch (e) {
      flowError(e.message);
    } finally {
      btn.disabled = false; btn.textContent = 'Submit payment';
    }
  });

  $('#copyTx').addEventListener('click', () => copyText($('#txIdOut').textContent, 'TX ID copied'));
  const copyTgBtn = $('#copyTg');
  if (copyTgBtn) copyTgBtn.addEventListener('click', () => copyText('@FastChangerr', 'Telegram username copied'));
  $('#newOrder').addEventListener('click', () => {
    proofData = null;
    $('#proofPreview').classList.add('hidden');
    $('#proofInput').value = '';
    $('#destWallet').value = '';
    $('#confirmSend').checked = false;
    goStep(1);
  });

  function setStatusPill(el, status) {
    el.className = 'status-pill ' + status;
    el.innerHTML = `<span class="dot" style="background:${status === 'completed' ? 'var(--good)' : status === 'rejected' ? 'var(--bad)' : 'var(--amber)'}"></span> ${statusLabel(status)}`;
  }
  function statusLabel(s) { return s === 'completed' ? 'Completed' : s === 'rejected' ? 'Rejected' : 'Processing'; }
  function summaryHtml(o) {
    return `
      <div class="summary-row"><span class="k">You paid</span><span class="v">${fmt(o.amountUSDT)} USDT (${escapeHtml(o.paymentNetwork)})</span></div>
      <div class="summary-row"><span class="k">Flash USDT amount</span><span class="v">${fmt(o.flashAmount)}</span></div>
      <div class="summary-row"><span class="k">Rate used</span><span class="v">1 USDT = ${fmtRate(o.rate)}</span></div>
      <div class="summary-row"><span class="k">Receiving wallet</span><span class="v">${escapeHtml(o.destinationWallet)}</span></div>
      <div class="summary-row"><span class="k">Date</span><span class="v">${new Date(o.createdAt).toLocaleString()}</span></div>`;
  }

  // ---------- tracking ----------
  async function track() {
    const txId = $('#trackInput').value.trim().toUpperCase();
    const err = $('#trackErr'); err.classList.remove('show');
    $('#trackResult').innerHTML = '';
    if (!txId) { err.textContent = 'Enter your TX ID first.'; err.classList.add('show'); return; }
    try {
      const r = await fetch('/api/orders/track?txId=' + encodeURIComponent(txId));
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Order not found');
      $('#trackResult').innerHTML = `
        <div class="panel" style="margin-top:20px">
          <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:16px">
            <span class="tx-big" style="font-size:18px">${escapeHtml(data.txId)}</span>
            <span class="status-pill ${data.status}" id="trackPill"></span>
          </div>
          ${summaryHtml(data)}
        </div>`;
      setStatusPill(document.getElementById('trackPill'), data.status);
    } catch (e) {
      err.textContent = e.message; err.classList.add('show');
    }
  }
  $('#trackBtn').addEventListener('click', track);
  $('#trackInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') track(); });

  // ---------- misc ----------
  $('#menuBtn').addEventListener('click', () => $('#navLinks').classList.toggle('open'));
  $('#navLinks').addEventListener('click', (e) => { if (e.target.tagName === 'A') $('#navLinks').classList.remove('open'); });
  $('#ticketDate').textContent = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  updateDestHint();
  loadSettings();
})();
