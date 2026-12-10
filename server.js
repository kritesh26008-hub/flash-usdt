// Flash USDT — user panel + admin panel server
// Zero npm dependencies: runs on Railway with just `node server.js`
// Routes:
//   /            user panel (landing + buy flow)
//   /admin       admin panel (wallets, rate, orders)
//   /api/settings
//   /api/orders  POST create order, GET ?txId= track
//   /api/admin/* password protected

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET || ADMIN_PASSWORD;
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

fs.mkdirSync(DATA_DIR, { recursive: true });

// ---------- default data ----------
function defaultDb() {
  return {
    settings: {
      // 22 USDT x 9.7068 = 213.55 Flash USDT (rounded to 2 decimals)
      rate: 9.7068,
      minAmount: 22,
      // No default/fake wallets. Payment addresses appear only after
      // the admin adds and activates real wallets in /admin.
      wallets: [],
      // Admin can turn this off in /admin > Settings: the Order summary
      // card is then removed from the user panel completely.
      showOrderSummary: true,
    },
    orders: [],
  };
}

let saveTimer = null;
let db;
try {
  db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  if (!db.settings || !Array.isArray(db.orders)) throw new Error('bad db');
} catch {
  db = defaultDb();
  saveDb();
}

function saveDb() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); } catch (e) { console.error(e); }
  }, 50);
}

// ---------- helpers ----------
function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function readBody(req, limit = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('Request too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}
function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

function makeTxId() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let s = '';
  const bytes = crypto.randomBytes(8);
  for (let i = 0; i < 8; i++) s += chars[bytes[i] % chars.length];
  return 'TXF-' + s;
}

// admin token: base64(payload).hmac , valid 24h
function makeToken() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + 24 * 3600 * 1000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  return payload + '.' + sig;
}
function checkToken(req) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  try {
    if (sig.length !== expected.length) return false;
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.exp > Date.now();
  } catch { return false; }
}
function timingEq(a, b) {
  const ba = Buffer.from(String(a)), bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// simple in-memory rate limit: key -> timestamps[]
const hits = new Map();
function rateLimited(key, max, windowMs = 60000) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now); hits.set(key, arr);
  return arr.length > max;
}

const TRC20_RE = /^T[a1-km-zA-HJ-NP-Z1-9]{33}$/;
const BEP20_RE = /^0x[a-fA-F0-9]{40}$/;
function validWallet(network, addr) {
  if (typeof addr !== 'string') return false;
  addr = addr.trim();
  if (network === 'TRC20') return TRC20_RE.test(addr);
  if (network === 'BEP20') return BEP20_RE.test(addr);
  return false;
}
function publicSettings() {
  return {
    rate: db.settings.rate,
    minAmount: db.settings.minAmount,
    showOrderSummary: db.settings.showOrderSummary !== false,
    wallets: db.settings.wallets.filter((w) => w.active && w.address),
  };
}
function sanitizeOrder(o, withProof) {
  const { paymentProof, ...rest } = o;
  return withProof ? o : rest;
}

// ---------- API ----------
async function handleApi(req, res, url) {
  const ip = req.headers['x-forwarded-for']?.split(',')[0] || req.socket.remoteAddress || 'local';

  if (req.method === 'GET' && url.pathname === '/api/health') return sendJson(res, 200, { ok: true });

  if (req.method === 'GET' && url.pathname === '/api/settings') return sendJson(res, 200, publicSettings());

  // create order
  if (req.method === 'POST' && url.pathname === '/api/orders') {
    if (rateLimited('order:' + ip, 30)) return sendJson(res, 429, { error: 'Too many requests. Try again in a minute.' });
    let body;
    try { body = await readBody(req); } catch (e) { return sendJson(res, 400, { error: e.message }); }

    const amount = Number(body.amountUSDT);
    const min = Number(db.settings.minAmount) || 22;
    if (!amount || amount < min) return sendJson(res, 400, { error: `Minimum order is ${min} USDT` });

    const payNetwork = body.paymentNetwork === 'BEP20' ? 'BEP20' : 'TRC20';
    const destNetwork = body.destinationNetwork === 'BEP20' ? 'BEP20' : payNetwork;
    const destWallet = String(body.destinationWallet || '').trim();
    if (!validWallet(destNetwork, destWallet)) {
      return sendJson(res, 400, { error: destNetwork === 'TRC20' ? 'Enter a valid TRC20 wallet address (starts with T, 34 characters)' : 'Enter a valid BEP20 wallet address (starts with 0x, 42 characters)' });
    }
    // payment wallet must be one of the active admin wallets on that network
    const payWallet = db.settings.wallets.find((w) => w.active && w.network === payNetwork && String(body.paymentAddress || '') === w.address)
      || db.settings.wallets.find((w) => w.active && w.network === payNetwork);
    if (!payWallet) return sendJson(res, 400, { error: `Sorry, payment is not available: admin has not added an active ${payNetwork} wallet yet. Please contact @FastChangerr on Telegram.` });

    let proof = null;
    if (body.paymentProof && typeof body.paymentProof === 'object') {
      const dataUrl = String(body.paymentProof.dataUrl || '');
      if (!/^data:image\/(png|jpe?g|webp);base64,/.test(dataUrl)) return sendJson(res, 400, { error: 'Payment screenshot must be an image' });
      if (dataUrl.length > 4 * 1024 * 1024) return sendJson(res, 400, { error: 'Screenshot is too large. Use an image under 3 MB.' });
      proof = { name: String(body.paymentProof.name || 'payment.png').slice(0, 120), dataUrl };
    }

    const order = {
      id: crypto.randomUUID(),
      txId: makeTxId(),
      amountUSDT: round2(amount),
      flashAmount: round2(amount * Number(db.settings.rate)),
      rate: Number(db.settings.rate),
      paymentNetwork: payNetwork,
      paymentAddress: payWallet.address,
      paymentLabel: payWallet.label || '',
      destinationNetwork: destNetwork,
      destinationWallet: destWallet,
      paymentProof: proof,
      status: 'processing',
      createdAt: new Date().toISOString(),
    };
    db.orders.unshift(order);
    saveDb();
    return sendJson(res, 201, sanitizeOrder(order, false));
  }

  // track order (public, by TX ID)
  if (req.method === 'GET' && url.pathname === '/api/orders/track') {
    const txId = String(url.searchParams.get('txId') || '').trim().toUpperCase();
    const o = db.orders.find((x) => x.txId === txId);
    if (!o) return sendJson(res, 404, { error: 'No order found for this TX ID' });
    return sendJson(res, 200, sanitizeOrder(o, false));
  }

  // ---- admin ----
  if (url.pathname.startsWith('/api/admin/')) {
    if (req.method === 'POST' && url.pathname === '/api/admin/login') {
      if (rateLimited('login:' + ip, 10)) return sendJson(res, 429, { error: 'Too many login attempts. Wait a minute.' });
      let body;
      try { body = await readBody(req, 100 * 1024); } catch { return sendJson(res, 400, { error: 'Invalid request' }); }
      if (!timingEq(body.password || '', ADMIN_PASSWORD)) return sendJson(res, 401, { error: 'Wrong password' });
      return sendJson(res, 200, { token: makeToken() });
    }
    if (!checkToken(req)) return sendJson(res, 401, { error: 'Admin login required' });

    if (req.method === 'GET' && url.pathname === '/api/admin/settings') return sendJson(res, 200, db.settings);
    if (req.method === 'GET' && url.pathname === '/api/admin/orders') return sendJson(res, 200, db.orders);

    if (req.method === 'POST' && url.pathname === '/api/admin/settings') {
      let body;
      try { body = await readBody(req, 200 * 1024); } catch (e) { return sendJson(res, 400, { error: e.message }); }
      const rate = Number(body.rate);
      const minAmount = Number(body.minAmount);
      if (!rate || rate <= 0) return sendJson(res, 400, { error: 'Enter a valid rate' });
      if (!minAmount || minAmount < 1) return sendJson(res, 400, { error: 'Enter a valid minimum amount' });
      if (!Array.isArray(body.wallets)) return sendJson(res, 400, { error: 'Wallets are required' });
      const wallets = body.wallets.map((w, i) => ({
        id: String(w.id || ('w' + Date.now() + '-' + i)),
        network: w.network === 'BEP20' ? 'BEP20' : 'TRC20',
        label: String(w.label || '').slice(0, 60),
        address: String(w.address || '').trim().slice(0, 80),
        active: !!w.active,
      })).filter((w) => w.address);
      const showOrderSummary = typeof body.showOrderSummary === 'boolean' ? body.showOrderSummary : (db.settings.showOrderSummary !== false);
      db.settings = { rate, minAmount, wallets, showOrderSummary };
      saveDb();
      return sendJson(res, 200, db.settings);
    }

    const m = url.pathname.match(/^\/api\/admin\/orders\/([^/]+)$/);
    if (req.method === 'DELETE' && m) {
      const idx = db.orders.findIndex((x) => x.id === m[1] || x.txId === m[1]);
      if (idx < 0) return sendJson(res, 404, { error: 'Order not found' });
      db.orders.splice(idx, 1);
      saveDb();
      return sendJson(res, 200, { ok: true });
    }
    if (req.method === 'PATCH' && m) {
      const o = db.orders.find((x) => x.id === m[1] || x.txId === m[1]);
      if (!o) return sendJson(res, 404, { error: 'Order not found' });
      let body;
      try { body = await readBody(req, 100 * 1024); } catch { return sendJson(res, 400, { error: 'Invalid request' }); }
      if (['processing', 'completed', 'rejected'].includes(body.status)) o.status = body.status;
      saveDb();
      return sendJson(res, 200, sanitizeOrder(o, true));
    }
    return sendJson(res, 404, { error: 'Not found' });
  }

  return sendJson(res, 404, { error: 'Not found' });
}

// ---------- static ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' };
function serveFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (url.pathname === '/' || url.pathname === '/index.html') return serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
    if (url.pathname === '/admin' || url.pathname === '/admin.html' || url.pathname === '/admin/') return serveFile(res, path.join(PUBLIC_DIR, 'admin.html'));
    // static files from public/ only
    const rel = path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
    const file = path.join(PUBLIC_DIR, rel);
    if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end('Forbidden'); return; }
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return serveFile(res, file);
    return serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) sendJson(res, 500, { error: 'Server error' });
  }
});

server.listen(PORT, () => console.log(`Flash USDT running on port ${PORT}  (user: /, admin: /admin)`));
