/**
 * Coop Discounts API v8 — Final Complete Build
 * Based on: 20260519_V1___CD_COM_postman_collection__3_.json + PDF guide
 *
 * ═══════════════════════════════════════════════════════════════
 * CRITICAL ENDPOINT CHANGES IN THIS COLLECTION:
 * ───────────────────────────────────────────────────────────────
 * CATEGORIES:   /api/bcd-website-category  (was /api/website-category)
 * PRODUCTS:     /api/bcp-product-template  (was /api/product-template)
 * PRODUCT DETAIL: /api/bcp-product-template/{id}
 * ORDER CREATE: ?sources=COOPDISCOUNT-WEB  (REQUIRED param)
 * USER IMAGE:   /web/image/res.partner/{pid}/image_1920
 * UPDATE LINE:  PUT method (not GET) — per PDF guide
 *
 * ORDER LINE QTY FLOW (per PDF):
 * 1. Save product_variant_id when adding to cart
 * 2. GET /api/order/{order_id} → find order_lines where product_variant_id matches → extract id = rec_id
 * 3. PUT /api/order-line/{rec_id}/update?by_AJR=1&product_uom_qty={qty}
 * 4. GET /api/order-line-qty/{rec_id} → update UI counter
 * 5. If qty=0 → PUT with qty=0 → remove from cart UI
 *
 * IMAGE PATHS (ALL are paths → must prepend /proxy):
 * - image_1024 field: /web/image/product.template/123/image_1024
 * - banner_image:     /web/image/deal.day.slider/12/banner_image
 * - slider images:    image_ids[].id → /proxy/web/image/slider.image/{id}/image
 * - partner image:    /proxy/web/image/res.partner/{pid}/image_1920
 *
 * SESSION: session_id from cookie after login → send as X-Session-Token header
 * ORDER COMPLETE: invoice_ids[] AND picking_ids[] both non-empty
 * NOTIFICATION: on any API error → notify eicoopit@gmail.com (console log for now)
 * ═══════════════════════════════════════════════════════════════
 */

const API = ((_DB='staging-apr17', SK='cd_session', NOTIFY='eicoopit@gmail.com') => {

  // ── PROXY BASE URL ─────────────────────────────────────────────
  // Auto-detect: when opened from file:// or a different host, use the full
  // proxy server URL. When served by the proxy itself, use a relative path.
  const PROXY_PORT = '3001';
  const PX = (() => {
    if (typeof location === 'undefined') return '/proxy';
    // Override: set in DevTools → localStorage.setItem('cd_proxy_base','http://localhost:3001/proxy')
    // or add <script>window.CD_PROXY_BASE='...'</script> before api.js
    try {
      const override = (typeof window !== 'undefined' && window.CD_PROXY_BASE)
        || (typeof localStorage !== 'undefined' && localStorage.getItem('cd_proxy_base'));
      if (override) return String(override).replace(/\/$/, '');
    } catch (_) {}
    if (location.protocol === 'file:') return `http://localhost:${PROXY_PORT}/proxy`;
    // Site served from proxy (http://localhost:3001/index.html) — same origin
    if (location.port === PROXY_PORT) return '/proxy';
    // Same host, standard web ports → proxy is usually reverse-proxied at /proxy (no :3001 in browser)
    const host = location.hostname;
    const webPort = location.port;
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      if (!webPort || webPort === '80' || webPort === '443') {
        return `${location.origin}/proxy`;
      }
      return `${location.protocol}//${host}:${PROXY_PORT}/proxy`;
    }
    const hn = location.hostname || 'localhost';
    return `http://${hn}:${PROXY_PORT}/proxy`;
  })();
  const DB = _DB;

  // ── SESSION ───────────────────────────────────────────────────
  const sess      = () => { try { return JSON.parse(localStorage.getItem(SK)||'null'); } catch(_){ return null; } };
  const saveSess  = d  => { try { localStorage.setItem(SK, JSON.stringify(d)); } catch(_){} };
  const clearSess = ()  => { localStorage.removeItem(SK); localStorage.removeItem('cd_oid'); };
  const loggedIn  = ()  => !!(sess() && sess().uid);
  const me        = ()  => sess();
  const myPid     = ()  => { const s=sess(); if(!s)return null; return Array.isArray(s.partner_id)?s.partner_id[0]:s.partner_id; };
  const mySessionId = () => sess()?.session_id||'';
  const myUserId  = ()  => sess()?.uid||null;
  const myName    = ()  => sess()?.name||'';

  // ── IMAGE HELPERS ─────────────────────────────────────────────
  // Odoo returns paths like /web/image/... — sometimes full http://host/... URLs
  function imagePathOnly(p) {
    if (!p) return '';
    let s = String(p).trim();
    if (!s || s === 'false' || s === 'False') return '';
    if (s.startsWith('http://') || s.startsWith('https://')) {
      try { const u = new URL(s); s = u.pathname + (u.search || ''); } catch (_) {}
    }
    if (s.startsWith('/proxy')) s = s.replace(/^\/proxy/, '');
    if (!s.startsWith('/')) s = '/' + s;
    return s;
  }
  const img        = p  => { const path = imagePathOnly(p); return path ? PX + path : ''; };
  const prodImg    = id => `${PX}/web/image/product.template/${id}/image_1024`;
  const catImg     = id => `${PX}/web/image/product.public.category/${id}/image_1024`;
  const sliderImg  = id => `${PX}/web/image/slider.image/${id}/image`;
  const partnerImg = pid=> `${PX}/web/image/res.partner/${pid}/image_1920`;
  const bannerImg  = id => `${PX}/web/image/deal.day.slider/${id}/banner_image`;
  const invPdfUrl  = (id,tok) => `${PX}/my/invoices/${id}?access_token=${tok}&report_type=pdf&download=true`;

  // ── ERROR NOTIFICATION ────────────────────────────────────────
  function notifyError(endpoint, error) {
    const msg = `[Coop Discounts] API Error: ${endpoint} - ${error.message||error}`;
    console.error(msg, '→ Should notify:', NOTIFY);
    // Production: send via SMTP/email API here
  }

  // ── HTTP ──────────────────────────────────────────────────────
  function mkUrl(path, p={}) {
    // Build a full URL — PX is already absolute when needed (file:// or cross-origin)
    let fullPath;
    if (path.startsWith('http')) {
      fullPath = path;
    } else {
      fullPath = PX + path;
    }
    // If PX is already absolute (http://...) we can use it directly as the URL base.
    // If relative, use location.origin (only works when served over http/https).
    const u = fullPath.startsWith('http')
      ? new URL(fullPath)
      : new URL(fullPath, location.origin);
    u.searchParams.set('by_AJR','1');
    Object.entries(p).forEach(([k,v]) => { if(v!==undefined&&v!==null&&v!=='') u.searchParams.set(k,String(v)); });
    return u.toString();
  }
  function hdrs() {
    const h = { 'Content-Type':'application/json' };
    const s = mySessionId();
    if(s) h['X-Session-Token'] = s;
    return h;
  }
  /** Map Odoo ACL / access errors to a short message customers can act on. */
  function normalizeApiErrorMessage(msg) {
    if (!msg) return msg;
    const s = String(msg);
    if (/not allowed to access/i.test(s) && /sale\.order|Sales Order/i.test(s)) {
      return 'Your login does not have permission to manage shop orders. The store administrator must assign your user the Portal role (or Sales / Own Documents) in Odoo, then you should sign out and sign in again.';
    }
    if (/AccessError|access rights|security groups/i.test(s)) {
      return 'Permission denied on the server. Please contact Coop Discounts support — your account may need the Portal customer role enabled.';
    }
    return s.length > 280 ? s.substring(0, 280) + '…' : s;
  }

  function isOdooAccessError(err) {
    const m = (err && err.message) ? String(err.message) : String(err || '');
    return /not allowed to access/i.test(m) && /sale\.order|Sales Order/i.test(m);
  }

  /** Pull a human message from Odoo HTML/JSON error bodies. */
  function parseErrorBody(rawBody, status, path) {
    if (!rawBody) return null;
    const pathL = String(path || '').toLowerCase();

    try {
      const body = JSON.parse(rawBody);
      const m = body.message || body.error || body.detail
        || body.result?.message || body.result?.error;
      if (m) return String(m);
      if (body.success === 0 && (body.message || body.error)) return String(body.message || body.error);
    } catch (_) {}

    const html = rawBody.toLowerCase().includes('<html');
    if (!html) return rawBody.length > 500 ? rawBody.substring(0, 500) : rawBody;

    const odooMsg = [
      /UserError[^(]*\(\s*['"]([^'"]+)['"]/,
      /ValidationError[^(]*\(\s*['"]([^'"]+)['"]/,
      /AccessError[^(]*\(\s*['"]([^'"]+)['"]/,
      /<div[^>]*class="[^"]*alert[^"]*alert-danger[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
    ].map(re => rawBody.match(re)).find(m => m && m[1]);
    if (odooMsg) {
      const t = odooMsg[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (t.length > 8) return t;
    }

    const text = rawBody.replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (/not allowed to access/i.test(text)) {
      const slice = text.match(/You are not allowed[\s\S]{0,350}/i);
      return slice ? slice[0] : text.substring(0, 280);
    }
    if (/loyalty|coupon|reward|points|insufficient/i.test(text)) {
      const i = text.search(/loyalty|coupon|reward|not enough|insufficient|points/i);
      if (i >= 0) return text.substring(i, i + 240).trim();
    }

    if (status === 400 || status === 422) {
      if (/order-line/.test(pathL)) {
        return 'Could not add this product to your order. Try removing the item and adding it again from the shop, or start a new cart.';
      }
      if (/loyalty|apply_loyalty|coupon/.test(pathL)) {
        return 'Could not apply this loyalty code. Make sure you are signed in, the code is yours, the cart has products, and you have enough points.';
      }
      if (/\/order/.test(pathL)) {
        return 'Could not update this order on the server. Try refreshing the page or contact support if it continues.';
      }
      if (/contacts|registration|new_registration/.test(pathL)) {
        return 'Invalid data or duplicate entry (e.g. email or phone already registered).';
      }
      return `The server rejected this request (HTTP ${status}).`;
    }
    if (status === 400 && !html) {
      return rawBody.length > 200 ? rawBody.substring(0, 200) : rawBody;
    }
    if (status >= 500) return 'Server error. Please try again later.';
    return `Server returned an error page (HTTP ${status}).`;
  }

  // Helper: extract a useful error message from a non-ok response
  async function extractError(r, path) {
    let msg = `HTTP ${r.status}`;
    let rawBody = '';
    try {
      rawBody = await r.text();
      console.error('API error', path, r.status, rawBody.substring(0, 800));
      const parsed = parseErrorBody(rawBody, r.status, path);
      if (parsed) msg = parsed;
    } catch (_) {}

    msg = normalizeApiErrorMessage(msg);
    const e = new Error(msg);
    e.isAccessError = /not allowed to access/i.test(msg);
    notifyError(path, e);
    throw e;
  }

  async function GET(path, p={}) {
    const url = mkUrl(path, p);
    const r = await fetch(url, { method:'GET', credentials:'include', headers:hdrs() });
    if(!r.ok) return extractError(r, path);
    const d = await r.json();
    if(d.success===0) {
      const msg = normalizeApiErrorMessage(d.message || d.error || 'API error');
      const e = new Error(msg);
      e.isAccessError = /not allowed to access/i.test(msg);
      notifyError(path, e);
      throw e;
    }
    return d;
  }
  async function PUT(path, p={}) {
    const url = mkUrl(path, p);
    const r = await fetch(url, { method:'PUT', credentials:'include', headers:hdrs() });
    if(!r.ok) return extractError(r, path);
    return r.json();
  }
  async function POST(path, body={}) {
    const url = mkUrl(path);
    const r = await fetch(url, { method:'POST', credentials:'include', headers:hdrs(), body:JSON.stringify(body) });
    if(!r.ok) return extractError(r, path);
    const d = await r.json();
    const sidHeader = r.headers.get('X-Set-Session-Token');
    if (sidHeader) d.__session_id = sidHeader;
    return d;
  }
  function getGeo() {
    return new Promise(res => {
      if(!navigator.geolocation) return res({});
      navigator.geolocation.getCurrentPosition(
        p => res({ lat:p.coords.latitude, lng:p.coords.longitude }),
        () => res({}), { timeout:3000 }
      );
    });
  }

  // ── AUTH ──────────────────────────────────────────────────────
  async function login(emailOrPhone, password) {
    const d = await POST('/web/session/authenticate', {
      jsonrpc:'2.0', method:'call', id:1,
      params: { db:DB, login:emailOrPhone, password }
    });
    
    if (d.error) {
      return { ok:false, err: d.error.data?.message || d.error.message || 'Invalid credentials' };
    }
    
    const r = d.result;
    if(!r?.uid) return { ok:false, err:r?.message||'Invalid credentials' };
    
    let sessionId = d.__session_id || r.session_id || '';
    if (!sessionId) {
      const sidM = document.cookie.match(/session_id=([^;]+)/);
      sessionId = sidM ? sidM[1] : '';
    }
    const session = {
      uid: r.uid, name: r.name||'', username: r.username||emailOrPhone,
      partner_id: r.partner_id, user_id: r.uid,
      lang: r.user_context?.lang||'en_US', tz: r.user_context?.tz||'Asia/Dubai',
      session_id: sessionId, login_time: Date.now()
    };
    saveSess(session);
    // After login: update contact with device/geo info
    const pid = Array.isArray(r.partner_id) ? r.partner_id[0] : r.partner_id;
    if(pid) {
      const geo = await getGeo();
      const devId = 'web-' + (navigator.platform||'browser').replace(/[^a-zA-Z0-9]/g,'').substring(0,20);
      GET(`/api/contacts/${pid}/update`, {
        name: r.name||'', email: emailOrPhone.includes('@')?emailOrPhone:'',
        phone: emailOrPhone.includes('@')?'':emailOrPhone,
        deviceid: devId, firebase:'', latitude:geo.lat||'', longitude:geo.lng||''
      }).catch(()=>{});
    }
    return { ok:true, data:session };
  }

  async function logout() {
    try { await GET('/web/session/logout'); } catch(_){}
    clearSess();
  }

  // Register by email or mobile — both use same endpoint
  const register = (name,email,phone,password='',devId='web') =>
    GET('/api/contacts/new_registration', {name,email,phone,password,
      deviceid:devId, firebase:'',latitude:'',longitude:''});

  const updatePassword = (uid, pw) => GET(`/api/user/${uid}/update`, { password:pw });

  // ── STARTUP / SLIDERS ─────────────────────────────────────────
  // Logo:       /api/deal-day-slider/12 → banner_image = path → img(banner_image)
  // Sliders:    /api/deal-day-slider/9  → image_ids[].id → sliderImg(id)
  // Deals etc:  /api/deal-day-slider/{2,1,3,4,5,8} → image_ids[].id
  const getLogo        = () => GET('/api/deal-day-slider/12');
  const getHomeSliders = () => GET('/api/deal-day-slider/9');
  const getDealOfDay   = () => GET('/api/deal-day-slider/2');
  const getBestSeller  = () => GET('/api/deal-day-slider/1');
  const getRecommended = () => GET('/api/deal-day-slider/3');
  const getFeatured    = () => GET('/api/deal-day-slider/4');
  const getFreshPick   = () => GET('/api/deal-day-slider/5');
  const getBrands      = () => GET('/api/deal-day-slider/8');
  const getAllDeals     = () => GET('/api/deal-day-slider');
  const getDealById    = id  => GET(`/api/deal-day-slider/${id}`);

  // ── WEB SETTINGS ──────────────────────────────────────────────
  const initSettings = () => GET('/api/config-settings/create', { user_id:'2' });
  const getSettings  = () => GET('/api/config-settings', { user_id:'2' });

  // ── CATEGORIES ────────────────────────────────────────────────
  // NEW ENDPOINT: /api/bcd-website-category (updated in this collection)
  // image_1024 = PATH → API.img(c.image_1024)
  const getCats    = () => GET('/api/bcd-website-category');
  const getCatById = id  => GET(`/api/bcd-website-category/${id}`);

  // ── PRODUCTS ──────────────────────────────────────────────────
  // NEW ENDPOINT: /api/bcp-product-template (updated in this collection)
  // image_1024 = PATH → API.img(p.image_1024) to display
  // product_variant_id[].id = variant ID for order lines
  const getProds    = (p={}) => GET('/api/bcp-product-template', p);
  const getProdById = id     => GET(`/api/bcp-product-template/${id}`);
  const searchProds = q      => GET('/api/bcp-product-template', {domain:`[('name','ilike','${q.replace(/'/g,"\\'")}')]`});
  const byBarcode   = bc     => GET('/api/bcp-product-template', {domain:`[('barcode','=','${bc}')]`});
  const getVariants = ()     => GET('/api/product');

  // ── ORDERS ────────────────────────────────────────────────────
  // MUST include sources=COOPDISCOUNT-WEB
  // Response: response[0].id, response[0].name
  // Order complete when: invoice_ids[] AND picking_ids[] both non-empty
  async function createOrder() {
    if (!loggedIn()) throw new Error('Please sign in to place an order');
    // Postman: pass partner_id so the quotation is owned by the logged-in customer (portal ACL).
    const params = { sources: 'COOPDISCOUNT-WEB' };
    const pid = myPid();
    if (pid) params.partner_id = pid;
    const d = await GET('/api/order/create_order', params);
    const rec = d.response?.[0] || d.data?.[0] || d.data;
    if(!rec?.id) throw new Error('Order creation failed: ' + JSON.stringify(d));
    return { id:rec.id, name:rec.name };
  }
  async function isOrderComplete(orderId) {
    try {
      const d = await GET(`/api/order/${orderId}`);
      const o = Array.isArray(d.data) ? d.data[0] : d.data;
      if(!o) return false;
      const hasInv  = Array.isArray(o.invoice_ids) ? o.invoice_ids.length>0 : !!o.invoice_ids;
      const hasPick = Array.isArray(o.picking_ids) ? o.picking_ids.length>0 : !!o.picking_ids;
      return hasInv && hasPick;
    } catch(_) { return false; }
  }
  const getOrder  = id     => GET(`/api/order/${id}`);
  const getOrders = (p={}) => GET('/api/order', p);
  const updOrder  = (id,f) => GET(`/api/order/${id}/update`, f);

  // ── CART / ORDER LINES ────────────────────────────────────────
  // addLine: product_id = variant_id (Postman: only order_id + product_id on create)
  // updLine: PUT method per PDF guide
  // qty flow: GET order → match variant_id → extract rec_id → PUT update → GET qty
  function orderLinesFromOrder(o) {
    if (!o) return [];
    const raw = o.order_line || o.order_lines || o.website_order_line || [];
    return Array.isArray(raw) ? raw : [];
  }
  function lineVariantId(line) {
    if (!line) return null;
    const pv = line.product_variant_id;
    if (pv != null) {
      if (Array.isArray(pv)) return typeof pv[0] === 'object' ? pv[0]?.id : pv[0];
      return pv;
    }
    const p = line.product_id;
    if (Array.isArray(p)) {
      const first = p[0];
      return typeof first === 'object' ? first?.id : first;
    }
    return p ?? null;
  }

  async function getRecIdForVariant(orderId, variantId) {
    const want = String(variantId);
    const matchLine = (line) => line && String(lineVariantId(line)) === want;

    try {
      const d = await GET(`/api/order/${orderId}`);
      const o = Array.isArray(d.data) ? d.data[0] : d.data;
      const found = orderLinesFromOrder(o).find(matchLine);
      if (found?.id) return found.id;
    } catch (_) {}

    try {
      const lr = await GET('/api/order-line', { domain: `[('order_id','=',${orderId})]` });
      const list = lr.data || [];
      const found = list.find(matchLine);
      if (found?.id) return found.id;
    } catch (_) {}

    return null;
  }

  /** Create or update a line (avoids HTTP 400 from duplicate create). */
  async function upsertOrderLine(orderId, variantId, qty = 1) {
    const oid = parseInt(orderId, 10);
    const vid = parseInt(variantId, 10);
    if (!oid || !vid) throw new Error('Invalid order or product');
    const q = Math.max(1, qty || 1);

    let recId = await getRecIdForVariant(oid, vid);
    if (recId) {
      await updLine(recId, q);
      return { rec_id: recId };
    }

    try {
      const d = await GET('/api/order-line/create', { order_id: oid, product_id: vid });
      recId = d.data?.rec_id;
      if (!recId) throw new Error(d.data?.message || d.message || 'Line create failed');
      if (q > 1) await updLine(recId, q).catch(() => {});
      return { rec_id: recId };
    } catch (e) {
      recId = await getRecIdForVariant(oid, vid);
      if (recId) {
        await updLine(recId, q);
        return { rec_id: recId };
      }
      throw e;
    }
  }

  async function addLine(oid, variantId, qty = 1) {
    const r = await upsertOrderLine(oid, variantId, qty);
    return { success: 1, data: { rec_id: r.rec_id, message: 'record create successfully' } };
  }
  const updLine  = (recId, qty)            => PUT(`/api/order-line/${recId}/update`, {product_uom_qty:qty});
  const rmLines  = (oid, ids)              => GET(`/api/order/${oid}/remove_card_item`, {line_ids:`[${ids.join(',')}]`});
  const getLines = oid                     => GET('/api/order-line', {domain:`[('order_id','=',${oid})]`});
  const getLine  = lid                     => GET(`/api/order-line/${lid}`);
  const getLineQty = recId                 => GET(`/api/order-line-qty/${recId}`);

  // Full qty update flow per PDF:
  // 1. GET order → find rec_id by variant_id
  // 2. PUT update qty (0 = remove)
  // 3. GET updated qty for UI
  async function updateCartQty(orderId, variantId, newQty) {
    const recId = await getRecIdForVariant(orderId, variantId);
    if(!recId) throw new Error('Order line not found for variant ' + variantId);
    await updLine(recId, newQty);
    if(newQty === 0) return { recId, qty:0, removed:true };
    const qtyR = await getLineQty(recId);
    const qty = qtyR.data?.product_uom_qty || qtyR.data?.qty || newQty;
    return { recId, qty, removed:false };
  }

  // ── DELIVERY ──────────────────────────────────────────────────
  // delivery-method → carrier_id for home/store pickup
  // Home delivery: add customer address via updContact
  // Store pickup: show company address from description field + Google Maps button
  const getDeliveryMethods = () => {
    const uid = myUserId();
    return GET('/api/delivery-method', { user_id: uid || '2' });
  };

  /** Update order delivery: carrier + optional shipping/invoice contact partners. */
  const updDelivery = (oid, cid, extra = {}) => {
    const params = {
      carrier_id: cid,
      origin: extra.origin || 'COOPDISCOUNT-WEB'
    };
    if (extra.partner_shipping_id) params.partner_shipping_id = extra.partner_shipping_id;
    if (extra.partner_invoice_id) params.partner_invoice_id = extra.partner_invoice_id;
    return GET(`/api/order/${oid}/update`, params);
  };
  const getDeliveries = ()  => GET('/api/delivery-order');
  const getDelivery   = id  => GET(`/api/delivery-order/${id}`);

  // ── PAYMENT ───────────────────────────────────────────────────
  const getPayProviders = () => GET('/api/payment-provider', {domain:`[('state','in',['enabled','test'])]`});
  const getPayProvider  = id => GET(`/api/payment-provider/${id}`);
  // createTx: args=[{provId}] → response[0].id = transaction_id  (provider 6 = demo/COD)
  async function createTx(oid, provId) {
    const d = await GET(`/api/order/${oid}/get_or_create_transaction`, {args:`[${provId}]`});
    const txId = d.response?.[0]?.id;
    return { txId, raw:d };
  }
  // markDone: needs BOTH transaction_id AND provider_id
  const markDone = (oid, txId, provId) =>
    GET(`/api/order/${oid}/order_transaction_mark_done`, {transaction_id:txId, provider_id:provId});

  // ── INVOICES ──────────────────────────────────────────────────
  const createInvoice = oid    => GET(`/api/order/${oid}/create_invoice`);
  const getInvoices   = ()     => GET('/api/invoice');
  const getInvoice    = id     => GET(`/api/invoice/${id}`);
  const updInvoice    = (id,f) => GET(`/api/invoice/${id}/update`, f);

  // ── LOYALTY (PDF §11 + Postman "Promotions & Loyalty APIs") ─────
  // Flow: GET /api/loyalty-coupon?domain=[('partner_id','=',pid)] OR by code
  //       → program_id[0].reward_ids[0].id = reward_id
  //       → coupon.id = cart_id on apply
  //       → GET /api/order/{oid}/apply_loyalty_point?reward_id=&cart_id=
  const getLoyaltyCoupons  = pid        => GET('/api/loyalty-coupon', {domain:`[('partner_id','=',${pid})]`});
  const getLoyaltyCouponByCode = code   => GET('/api/loyalty-coupon', {domain:`[('code','=','${(code||'').replace(/'/g,"\\'")}')]`});
  const getLoyaltyCards    = ()         => GET('/api/loyalty-card');
  const getLoyaltyPrograms = ()         => GET('/api/loyalty-program');
  const getLoyaltyReward   = id         => {
    const uid = myUserId();
    const p = uid ? { user_id: uid } : {};
    return GET(`/api/loyalty-reward/${id}`, p);
  };
  const applyLoyalty       = (oid, rid, cid) =>
    GET(`/api/order/${oid}/apply_loyalty_point`, { reward_id: rid, cart_id: cid });

  function _loyaltyPartnerId(record) {
    const p = record?.partner_id;
    if (!p) return null;
    if (Array.isArray(p)) return typeof p[0] === 'object' ? p[0].id : p[0];
    return p;
  }
  function _loyaltyPoints(record) {
    return parseFloat(record?.points ?? record?.points_balance ?? record?.point ?? 0) || 0;
  }
  function _loyaltyIsActive(record) {
    const a = record?.active;
    if (a === false || a === 'False' || a === 'false') return false;
    return true;
  }
  function filterLoyaltyByPartner(items, pid) {
    if (!pid || !items?.length) return items || [];
    return items.filter(item => {
      const id = _loyaltyPartnerId(item);
      return id == null || String(id) === String(pid);
    });
  }
  function resolveLoyaltyRewardId(coupon) {
    if (!coupon) return null;
    const prog = Array.isArray(coupon.program_id) ? coupon.program_id[0] : coupon.program_id;
    if (prog?.reward_ids?.length) {
      const r = prog.reward_ids[0];
      return typeof r === 'object' ? (r.id ?? null) : r;
    }
    if (coupon.reward_id != null) {
      return Array.isArray(coupon.reward_id) ? coupon.reward_id[0] : coupon.reward_id;
    }
    return null;
  }
  function resolveLoyaltyProgramName(coupon) {
    const prog = Array.isArray(coupon?.program_id) ? coupon.program_id[0] : coupon?.program_id;
    return prog?.name || coupon?.display_name || 'Loyalty Program';
  }
  function formatLoyaltyRewardLabel(reward) {
    if (!reward) return '';
    const desc = reward.description || reward.display_name || 'Loyalty reward';
    const disc = parseFloat(reward.discount || 0);
    const mode = Array.isArray(reward.discount_mode) ? reward.discount_mode[0] : reward.discount_mode;
    if (disc > 0 && mode === 'per_point') return `${desc} — ${disc} AED per point`;
    if (disc > 0 && mode === 'percent') return `${desc} — ${(disc * 100).toFixed(0)}% off`;
    if (disc > 0) return `${desc} — discount ${disc}`;
    return desc;
  }

  async function findLoyaltyByCode(code) {
    if (!code) throw new Error('Code is required');
    const norm = code.trim();
    const normLow = norm.toLowerCase();
    let coupon = null;
    const pid = myPid();

    // Partner-scoped list first (works best for portal / website users).
    if (pid) {
      try {
        const r2 = await getLoyaltyCoupons(pid);
        const mine = r2.data || [];
        coupon = mine.find(c => String(c.code || '').toLowerCase() === normLow) || null;
      } catch (_) {}
    }

    if (!coupon) {
      try {
        const r = await getLoyaltyCouponByCode(norm);
        const list = r.data || [];
        coupon = list.find(c => String(c.code || '').toLowerCase() === normLow) || list[0] || null;
        if (coupon && pid) {
          const cp = _loyaltyPartnerId(coupon);
          if (cp != null && String(cp) !== String(pid)) {
            throw new Error('This loyalty code belongs to another account');
          }
        }
      } catch (e) {
        if (e.message && e.message.includes('another account')) throw e;
      }
    }

    if (!coupon) throw new Error('Coupon code not found. Use the code shown in My Account → Loyalty.');
    if (!_loyaltyIsActive(coupon)) throw new Error('This coupon is no longer active');

    const rewardId = resolveLoyaltyRewardId(coupon);
    if (!rewardId) throw new Error('No reward is linked to this coupon');

    let reward = null;
    try {
      const rr = await getLoyaltyReward(rewardId);
      reward = Array.isArray(rr.data) ? rr.data[0] : rr.data;
    } catch (_) {}

    return {
      coupon,
      rewardId,
      reward,
      programName: resolveLoyaltyProgramName(coupon),
      rewardLabel: formatLoyaltyRewardLabel(reward)
    };
  }

  /** Read discount already applied on an order (after apply_loyalty_point). */
  async function getOrderDiscountAmount(orderId) {
    const r = await getOrder(parseInt(orderId));
    const o = Array.isArray(r.data) ? r.data[0] : r.data;
    if (!o) return 0;

    const explicit = parseFloat(o.amount_discount || 0);
    if (explicit > 0) return explicit;

    const lines = o.order_line || o.order_lines || [];
    let fromLines = 0;
    lines.forEach(l => {
      const sub = parseFloat(l.price_subtotal ?? l.price_total ?? 0);
      if (sub < 0) fromLines += Math.abs(sub);
      const name = (Array.isArray(l.product_id) ? l.product_id[1] : l.name || '').toString().toLowerCase();
      if (name.includes('discount') || name.includes('reward') || name.includes('coupon')) {
        if (sub < 0) fromLines += Math.abs(sub);
      }
    });
    if (fromLines > 0) return fromLines;

    return 0;
  }

  function estimateLoyaltyDiscount(coupon, reward) {
    const points = _loyaltyPoints(coupon);
    const perPoint = parseFloat(reward?.discount || 0);
    const mode = Array.isArray(reward?.discount_mode) ? reward.discount_mode[0] : reward?.discount_mode;
    if (points > 0 && perPoint > 0 && (mode === 'per_point' || mode == null)) {
      return +(points * perPoint).toFixed(2);
    }
    return 0;
  }

  /**
   * Full coupon flow for cart/checkout: sync lines → lookup → apply_loyalty_point → read discount.
   * cart_id = loyalty coupon id; reward_id = loyalty-reward id (from program.reward_ids).
   */
  async function applyCouponToOrder(orderId, code) {
    let oid = parseInt(orderId, 10);
    if (!oid) throw new Error('Invalid order');
    if (!loggedIn()) throw new Error('Please sign in to use loyalty codes');

    // Use latest draft order and sync cart lines (loyalty needs products on the quotation).
    if (typeof Cart !== 'undefined') {
      if (Cart.ensureOrder) {
        const fresh = await Cart.ensureOrder();
        if (fresh) oid = parseInt(fresh, 10);
      }
      if (Cart.syncToOrder) await Cart.syncToOrder(oid);
    }

    const found = await findLoyaltyByCode(code);
    const points = _loyaltyPoints(found.coupon);
    if (points <= 0) throw new Error('This loyalty code has no points left to redeem');

    let applyData = null;
    try {
      applyData = await applyLoyalty(oid, found.rewardId, found.coupon.id);
    } catch (e) {
      if (isOdooAccessError(e)) {
        throw new Error('Cannot apply loyalty: your account cannot modify orders. Ask support to enable Portal access in Odoo.');
      }
      throw e;
    }

    let discount = 0;
    let orderTotal = 0;
    let orderSubtotal = 0;
    try {
      discount = await getOrderDiscountAmount(oid);
      const orderR = await getOrder(oid);
      const order = Array.isArray(orderR.data) ? orderR.data[0] : orderR.data;
      orderTotal = parseFloat(order?.amount_total || 0);
      orderSubtotal = parseFloat(order?.amount_untaxed || order?.amount_undiscounted || 0);
      const rewardAmt = parseFloat(order?.reward_amount || 0);
      if (!discount && rewardAmt > 0) discount = rewardAmt;
    } catch (e) {
      if (isOdooAccessError(e)) {
        discount = estimateLoyaltyDiscount(found.coupon, found.reward);
      } else {
        console.warn('applyCoupon: could not read order after apply', e.message);
        discount = estimateLoyaltyDiscount(found.coupon, found.reward);
      }
    }

    if (!discount) discount = estimateLoyaltyDiscount(found.coupon, found.reward);
    if (orderSubtotal > 0 && discount > orderSubtotal) discount = +orderSubtotal.toFixed(2);

    let refreshedCoupon = null;
    try {
      const pid = myPid();
      if (pid) {
        const lr = await getLoyaltyCoupons(pid);
        const mine = lr.data || [];
        const codeLow = String(found.coupon?.code || '').toLowerCase();
        refreshedCoupon = mine.find(c => String(c.code || '').toLowerCase() === codeLow) || null;
      }
    } catch (_) {}

    const pointsBefore = _loyaltyPoints(found.coupon);
    const pointsAfter = refreshedCoupon ? _loyaltyPoints(refreshedCoupon) : pointsBefore;
    const pointsSpent = Math.max(0, +(pointsBefore - pointsAfter).toFixed(2));

    return {
      ...found,
      orderId: oid,
      discount,
      orderTotal,
      orderSubtotal,
      pointsBefore,
      pointsAfter,
      pointsSpent,
      code: code.trim(),
      applyData
    };
  }

  /** Partner-scoped loyalty balance for dashboard / account. */
  async function getLoyaltyBalance() {
    const pid = myPid();
    if (!pid) return { points: 0, coupons: [], cards: [] };

    const [couponR, cardR] = await Promise.allSettled([
      getLoyaltyCoupons(pid),
      getLoyaltyCards()
    ]);
    const coupons = couponR.status === 'fulfilled' ? (couponR.value.data || []) : [];
    let cards = cardR.status === 'fulfilled' ? (cardR.value.data || []) : [];
    cards = filterLoyaltyByPartner(cards, pid);

    let points = 0;
    if (cards.length) {
      cards.forEach(c => { points += _loyaltyPoints(c); });
    } else if (coupons.length) {
      coupons.forEach(c => { points += _loyaltyPoints(c); });
    }

    return { points, coupons, cards };
  }

  // ── CONTACTS & ADDRESS ────────────────────────────────────────
  const getContact  = id  => GET(`/api/contacts/${id}`);
  const getContacts = (p = {}) => GET('/api/contacts', p);

  /** List child contacts (delivery / invoice) for logged-in partner. */
  async function getMyContacts(type, limit = 20, offset = 0) {
    const parentId = myPid();
    if (!parentId) return { data: [] };
    const params = { limit, offset };
    if (type) params.type = type;
    params.parent_id = parentId;
    try {
      const r = await GET('/api/contacts', params);
      const list = r.data || [];
      return { ...r, data: list.filter(c => {
        const p = c.parent_id;
        const pid = Array.isArray(p) ? (typeof p[0] === 'object' ? p[0].id : p[0]) : p;
        return pid == null || String(pid) === String(parentId);
      }) };
    } catch (_) {
      const domain = type
        ? `[('parent_id','=',${parentId}),('type','=','${type}')]`
        : `[('parent_id','=',${parentId})]`;
      const r2 = await GET('/api/contacts', { domain, limit, offset });
      return r2;
    }
  }

  const newContactAddress = (fields) => GET('/api/contacts/new_address', {
    lang: 'en_US', tz: 'Asia/Dubai', tz_offset: '+0400',
    parent_id: fields.parent_id || myPid(),
    ...fields
  });

  const updContact = (pid, f) => GET(`/api/contacts/${pid}/update`, {
    lang: 'en_US', tz: 'Asia/Dubai', tz_offset: '+0400',
    parent_id: f.parent_id || myPid(),
    ...f
  });

  function contactIdFromField(val) {
    if (val == null || val === '') return null;
    if (Array.isArray(val)) return typeof val[0] === 'object' ? val[0].id : val[0];
    return val;
  }

  function formatContactAddress(c) {
    if (!c) return '';
    return [c.street, c.street2, c.city, c.zip].filter(Boolean).join(', ');
  }

  /**
   * Create or update delivery contact, then apply carrier + partner_shipping_id on order.
   */
  async function saveHomeAddressAndApplyCarrier(addressFields, orderId, carrierId, opts = {}) {
    const parentId = myPid();
    if (!parentId) throw new Error('Please sign in to save a delivery address');

    const geo = opts.skipGeo ? {} : await getGeo();
    const base = {
      name: addressFields.name,
      email: addressFields.email || '',
      phone: addressFields.phone || addressFields.mobile || '',
      street: addressFields.street || '',
      street2: addressFields.street2 || '',
      city: addressFields.city || '',
      zip: addressFields.zip || '',
      country_id: addressFields.country_id || '',
      state_id: addressFields.state_id || '',
      latitude: geo.lat || addressFields.latitude || '',
      longitude: geo.lng || addressFields.longitude || '',
      parent_id: parentId
    };

    let shippingContactId = opts.contact_id || null;

    if (shippingContactId) {
      await updContact(shippingContactId, { ...base, type: 'delivery', parent_id: parentId });
    } else {
      const created = await newContactAddress({ ...base, type: 'delivery' });
      const rec = created.data?.[0] || created.response?.[0] || created.data || created;
      shippingContactId = rec?.id || rec?.contact_id || created.id;
      if (!shippingContactId) {
        await updContact(parentId, addressFields);
        shippingContactId = parentId;
      }
    }

    let invoiceContactId = opts.invoice_contact_id || shippingContactId;
    if (opts.createInvoiceContact && invoiceContactId === shippingContactId) {
      try {
        const inv = await newContactAddress({
          ...base, type: 'invoice', name: (addressFields.name || '') + ' (Invoice)'
        });
        const ir = inv.data?.[0] || inv.response?.[0] || inv.data;
        if (ir?.id) invoiceContactId = ir.id;
      } catch (_) {}
    }

    if (orderId && carrierId) {
      await updDelivery(parseInt(orderId, 10), parseInt(carrierId, 10), {
        partner_shipping_id: shippingContactId,
        partner_invoice_id: invoiceContactId
      });
    }

    return {
      ok: true,
      pid: parentId,
      shippingContactId,
      invoiceContactId,
      orderId,
      carrierId
    };
  }

  /** Apply carrier + contact partners to order (checkout delivery step). */
  async function applyOrderDeliveryPartners(orderId, carrierId, shippingId, invoiceId) {
    const extra = {};
    if (shippingId) extra.partner_shipping_id = shippingId;
    if (invoiceId) extra.partner_invoice_id = invoiceId;
    return updDelivery(parseInt(orderId, 10), parseInt(carrierId, 10), extra);
  }

  // ── COUNTRIES & STATES ────────────────────────────────────────
  const getCountries = ()  => GET('/api/country');
  const getCountry   = id  => GET(`/api/country/${id}`);
  const getStates    = ()  => GET('/api/country-state');

  // ── RIDER/DELIVERY APIs ───────────────────────────────────────
  const getRiderDeliveries = (opts = {}) => GET('/api/rider-delivery', {
    limit: opts.limit || 10,
    offset: opts.offset || 0,
    ...(opts.user_id ? { user_id: opts.user_id } : {})
  });
  const acceptRiderDelivery = (id, userId) =>
    GET(`/api/rider-delivery/${id}/update`, { user_id: userId });
  const getRiderOwnDeliveries = (userId, opts = {}) =>
    GET('/api/rider-own-delivery', {
      domain: `[('user_id','=',${userId})]`,
      limit: opts.limit || 10,
      offset: opts.offset || 0
    });
  const markRiderDeliveryDone = (deliveryId, riderUid) =>
    GET(`/api/rider-own-delivery/${deliveryId}/mark_done`, { uid: riderUid });
  /** @deprecated use getRiderOwnDeliveries */
  const myRiderDeliveries = (userId) => getRiderOwnDeliveries(userId);

  // ── MY ACCOUNT ────────────────────────────────────────────────
  // IMPORTANT: scope orders/invoices to the logged-in customer (partner_id).
  // Without the domain filter the backend can return every record the session
  // can read (e.g. for staff accounts) which makes the dashboard counts wrong.
  const myOrders   = () => {
    const p = myPid();
    return p ? GET('/api/order',   { domain:`[('partner_id','=',${p})]` })
             : GET('/api/order');
  };
  const myInvoices = () => {
    const p = myPid();
    return p ? GET('/api/invoice', { domain:`[('partner_id','=',${p})]` })
             : GET('/api/invoice');
  };
  const myLoyalty  = () => { const p=myPid(); return p?getLoyaltyCoupons(p):Promise.resolve({data:[]}); };
  const myCards    = async () => {
    const p = myPid();
    const r = await getLoyaltyCards();
    const all = r.data || [];
    return { ...r, data: p ? filterLoyaltyByPartner(all, p) : all };
  };
  const myProfile  = () => { const p=myPid(); return p?getContact(p):Promise.resolve({data:[]}); };

  return {
    // Image helpers
    img, prodImg, catImg, sliderImg, partnerImg, bannerImg, invPdfUrl,
    // Session
    loggedIn, me, myPid, mySessionId, myUserId, myName, sess, saveSess, clearSess,
    // Auth
    login, logout, register, updatePassword,
    // Startup/Sliders
    getLogo, getHomeSliders, getDealOfDay, getBestSeller, getRecommended,
    getFeatured, getFreshPick, getBrands, getAllDeals, getDealById,
    // Settings
    initSettings, getSettings,
    // Catalog (NEW endpoints)
    getCats, getCatById, getProds, getProdById, searchProds, byBarcode, getVariants,
    // Orders
    createOrder, isOrderComplete, getOrder, getOrders, updOrder,
    // Cart (PUT method for update, full PDF flow)
    addLine, upsertOrderLine, updLine, rmLines, getLines, getLine, getLineQty,
    getRecIdForVariant, updateCartQty,
    // Delivery
    getDeliveryMethods, updDelivery, getDeliveries, getDelivery,
    // Payment
    getPayProviders, getPayProvider, createTx, markDone,
    // Invoices
    createInvoice, getInvoices, getInvoice, updInvoice, invPdfUrl,
    // Loyalty
    getLoyaltyCoupons, getLoyaltyCouponByCode, getLoyaltyCards, getLoyaltyPrograms,
    getLoyaltyReward, applyLoyalty, findLoyaltyByCode, applyCouponToOrder,
    getLoyaltyBalance, getOrderDiscountAmount, resolveLoyaltyRewardId,
    normalizeApiErrorMessage, isOdooAccessError,
    // Contacts
    getContact, getContacts, getMyContacts, newContactAddress, updContact,
    saveHomeAddressAndApplyCarrier, applyOrderDeliveryPartners,
    contactIdFromField, formatContactAddress,
    // Countries & States
    getCountries, getCountry, getStates,
    // Rider/Delivery
    getRiderDeliveries, acceptRiderDelivery, getRiderOwnDeliveries,
    markRiderDeliveryDone, myRiderDeliveries,
    // My Account
    myOrders, myInvoices, myLoyalty, myCards, myProfile,
    // Raw HTTP
    GET, PUT, POST,
    // Config
    NOTIFY_EMAIL: NOTIFY,
    // Proxy base URL — use API.PX instead of hardcoding '/proxy'
    PX,
    // Session accessor for admin panel
    _s: sess
  };
})();
