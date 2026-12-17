'use strict';
/*
 * Archivio sul telefono (IndexedDB) con salvataggio a comando.
 * Ogni operazione cambia subito la copia di lavoro e finisce tra le "modifiche da salvare":
 * nulla viene scritto nell'archivio finché non si preme Salva (o se è attivo il salvataggio automatico).
 * Le modifiche in sospeso sono comunque tenute in una bozza, così non si perdono se il telefono chiude l'app.
 */

// impostazioni che restano solo su questo telefono: mai nei backup
const LOCAL_CFG = ['lastBackup', 'pin', 'lockAfter', 'auth', 'gh', 'pubHash', 'pubAt', 'cfgV', 'ok'];
const DEFAULT_CFG = { store: '', cur: 'EUR', min: 2, prefix: '200', neg: false, sound: true, vibe: true, save: 'auto', theme: '', lastBackup: 0, pin: null, lockAfter: 0 };
const S = {
  db: null,
  cfg: { ...DEFAULT_CFG },
  products: new Map(),
  moves: new Map(),
  imgUrls: new Map(),
  pend: { prod: new Set(), del: new Set(), moves: new Set(), imgs: new Set(), imgDel: new Set(), log: [] },
  idx: null,
};
const TYPES = { sale: 'Vendita', load: 'Carico', return: 'Reso', damage: 'Scarto', adjust: 'Rettifica', count: 'Inventario', undo: 'Annullato', import: 'Import' };
const SIGN = { sale: -1, load: 1, return: 1, damage: -1 };

/* ---------- IndexedDB ---------- */
function idbOpen() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open('magazzino', 1);
    r.onupgradeneeded = () => {
      const db = r.result;
      db.createObjectStore('products', { keyPath: 'id' });
      db.createObjectStore('moves', { keyPath: 'id' }).createIndex('at', 'at');
      db.createObjectStore('images');
      db.createObjectStore('meta');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error || new Error('Archivio non disponibile'));
    r.onblocked = () => ko(new Error('Chiudi le altre schede dell\'app e riapri'));
  });
}
const reqP = (r) => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const txDone = (t) => new Promise((ok, ko) => { t.oncomplete = ok; t.onerror = () => ko(t.error); t.onabort = () => ko(t.error || new Error('Salvataggio interrotto')); });
const idbGetAll = (store) => reqP(S.db.transaction(store).objectStore(store).getAll());
const idbGet = (store, key) => reqP(S.db.transaction(store).objectStore(store).get(key));
async function idbPut(store, val, key) { const t = S.db.transaction(store, 'readwrite'); t.objectStore(store).put(val, key); await txDone(t); }
async function idbDel(store, key) { const t = S.db.transaction(store, 'readwrite'); t.objectStore(store).delete(key); await txDone(t); }

/* ---------- caricamento ---------- */
async function loadAll() {
  S.db = S.db || await idbOpen();
  const [prods, moves, cfg] = await Promise.all([idbGetAll('products'), idbGetAll('moves'), idbGet('meta', 'cfg')]);
  S.cfg = { ...DEFAULT_CFG, ...(cfg || {}) };
  // dalla 1.1.1 il salvataggio automatico è la scelta di partenza (chi lo cambia dopo, resta con la sua scelta)
  if ((S.cfg.cfgV || 0) < 2) { S.cfg.save = 'auto'; S.cfg.cfgV = 2; if (cfg) await idbPut('meta', S.cfg, 'cfg'); }
  CUR = S.cfg.cur || 'EUR';
  S.products = new Map(prods.map((p) => [p.id, normProduct(p)]));
  S.moves = new Map(moves.map((m) => [m.id, m]));
  S.idx = null;
  // immagini
  const t = S.db.transaction('images'); const st = t.objectStore('images');
  const keys = await reqP(st.getAllKeys()); const vals = await reqP(st.getAll());
  for (const u of S.imgUrls.values()) URL.revokeObjectURL(u);
  S.imgUrls = new Map(keys.map((k, i) => [k, URL.createObjectURL(vals[i])]));
}
function normProduct(p) {
  const variants = (Array.isArray(p.variants) && p.variants.length ? p.variants : [{}]).map((v) => ({
    id: v.id || uid(), opts: Array.isArray(v.opts) ? v.opts.map(String) : [], sku: v.sku || '', barcode: v.barcode || '',
    price: toNum(v.price), cost: toNum(v.cost), qty: toInt(v.qty), min: v.min === undefined || v.min === '' ? null : toInt(v.min), loc: v.loc || '', img: v.img || '',
  }));
  return { id: p.id || uid(), title: p.title || 'Senza nome', cat: p.cat || '', vendor: p.vendor || '', notes: p.notes || '', handle: p.handle || '',
    img: p.img || '', options: Array.isArray(p.options) ? p.options.slice(0, 3).map(String) : [], variants, pub: !!p.pub, zone: p.zone || '', created: p.created || Date.now(), upd: p.upd || Date.now() };
}

/* ---------- bozza delle modifiche in sospeso ---------- */
let draftTimer = null, autoTimer = null;
function pendingCount() { return S.pend.log.length; }
function touch(logText) {
  if (logText) S.pend.log.push({ at: Date.now(), t: logText });
  S.idx = null;
  clearTimeout(draftTimer); draftTimer = setTimeout(writeDraft, 250);
  if (S.cfg.save === 'auto') { clearTimeout(autoTimer); autoTimer = setTimeout(() => commit().catch(() => {}), 700); }
  window.dispatchEvent(new Event('store:change'));
}
async function writeDraft() {
  clearTimeout(draftTimer);
  if (!S.db) return;
  const P = S.pend;
  if (!P.log.length && !P.prod.size && !P.del.size && !P.moves.size) { await idbDel('meta', 'draft').catch(() => {}); return; }
  const d = { prod: [...P.prod].map((id) => S.products.get(id)).filter(Boolean), del: [...P.del], moves: [...P.moves].map((id) => S.moves.get(id)).filter(Boolean),
    imgs: [...P.imgs], imgDel: [...P.imgDel], log: P.log };
  await idbPut('meta', d, 'draft').catch(() => {});
}
async function applyDraft() {
  const d = await idbGet('meta', 'draft');
  if (!d || !d.log?.length) return 0;
  for (const p of d.prod || []) { S.products.set(p.id, normProduct(p)); S.pend.prod.add(p.id); }
  for (const id of d.del || []) { S.products.delete(id); S.pend.del.add(id); }
  for (const m of d.moves || []) { S.moves.set(m.id, m); S.pend.moves.add(m.id); }
  (d.imgs || []).forEach((k) => S.pend.imgs.add(k));
  (d.imgDel || []).forEach((k) => S.pend.imgDel.add(k));
  S.pend.log = d.log;
  S.idx = null;
  return d.log.length;
}

/* ---------- salva / annulla ---------- */
let committing = null;
async function commit() {
  if (committing) return committing;
  committing = (async () => {
    clearTimeout(autoTimer);
    const P = S.pend;
    const prod = [...P.prod], del = [...P.del], moves = [...P.moves], imgDel = [...P.imgDel];
    const n = P.log.length;
    if (!n && !prod.length && !del.length && !moves.length) return 0;
    const t = S.db.transaction(['products', 'moves', 'meta', 'images'], 'readwrite');
    for (const id of prod) { const p = S.products.get(id); if (p) t.objectStore('products').put(p); }
    for (const id of del) t.objectStore('products').delete(id);
    for (const id of moves) { const m = S.moves.get(id); if (m) t.objectStore('moves').put(m); }
    for (const k of imgDel) if (!imageInUse(k)) t.objectStore('images').delete(k);
    t.objectStore('meta').delete('draft');
    await txDone(t);
    // svuota solo ciò che è stato salvato (nel frattempo potrebbero esserci nuove modifiche)
    prod.forEach((x) => P.prod.delete(x)); del.forEach((x) => P.del.delete(x)); moves.forEach((x) => P.moves.delete(x));
    imgDel.forEach((x) => { P.imgDel.delete(x); if (!imageInUse(x)) { const u = S.imgUrls.get(x); if (u) URL.revokeObjectURL(u); S.imgUrls.delete(x); } });
    P.imgs.clear();
    P.log.splice(0, n);
    if (P.log.length) await writeDraft();
    S.lastSaved = Date.now();
    window.dispatchEvent(new Event('store:change'));
    window.dispatchEvent(new Event('store:saved'));
    return n;
  })();
  try { return await committing; } finally { committing = null; }
}
async function discard() {
  clearTimeout(autoTimer); clearTimeout(draftTimer);
  const t = S.db.transaction(['meta', 'images'], 'readwrite');
  for (const k of S.pend.imgs) t.objectStore('images').delete(k);
  t.objectStore('meta').delete('draft');
  await txDone(t);
  S.pend = { prod: new Set(), del: new Set(), moves: new Set(), imgs: new Set(), imgDel: new Set(), log: [] };
  await loadAll();
  window.dispatchEvent(new Event('store:change'));
}
async function saveCfg(patch) {
  S.cfg = { ...S.cfg, ...patch };
  CUR = S.cfg.cur || 'EUR';
  await idbPut('meta', S.cfg, 'cfg');
}

/* ---------- immagini ---------- */
async function putImage(blob) {
  const key = 'img_' + uid();
  await idbPut('images', blob, key);
  S.imgUrls.set(key, URL.createObjectURL(blob));
  S.pend.imgs.add(key);
  return key;
}
function dropImage(key) { if (key && S.imgUrls.has(key)) S.pend.imgDel.add(key); }
function imageInUse(key) {
  for (const p of S.products.values()) { if (p.img === key) return true; for (const v of p.variants) if (v.img === key) return true; }
  return false;
}
const imgSrc = (key) => !key ? '' : /^https:\/\//.test(key) ? key : (S.imgUrls.get(key) || '');
function thumbHtml(p, v, cls = '') {
  const src = imgSrc(v?.img) || imgSrc(p?.img);
  return src ? `<img class="thumb ${cls}" src="${esc(src)}" alt="" loading="lazy" decoding="async">` : `<span class="thumb ${cls}">${ICON.img}</span>`;
}

/* ---------- nomi, codici, ricerca ---------- */
const vLabel = (v) => (v?.opts || []).filter(Boolean).join(' / ');
const fullName = (p, v) => p.title + (vLabel(v) ? ' – ' + vLabel(v) : '');
const minOf = (v) => (v.min === null || v.min === undefined ? toInt(S.cfg.min) : v.min);
const lvl = (v) => (v.qty <= 0 ? 'out' : v.qty <= minOf(v) ? 'low' : 'ok');
const totalQty = (p) => p.variants.reduce((s, v) => s + v.qty, 0);
const hasVariants = (p) => p.options.length > 0 && p.variants.some((v) => vLabel(v));

function ean13(d12) { let s = 0; for (let i = 0; i < 12; i++) s += +d12[i] * (i % 2 ? 3 : 1); return d12 + ((10 - (s % 10)) % 10); }
const isEan13 = (c) => /^\d{13}$/.test(c) && ean13(c.slice(0, 12)) === c;

function buildIndex() {
  const m = new Map();
  for (const p of S.products.values()) for (const v of p.variants) {
    if (v.barcode) m.set(v.barcode.toUpperCase(), { p, v });
    if (v.sku && !m.has(v.sku.toUpperCase())) m.set(v.sku.toUpperCase(), { p, v });
  }
  S.idx = m; return m;
}
function findCode(code) {
  const c = String(code || '').trim().toUpperCase(); if (!c) return null;
  const idx = S.idx || buildIndex();
  if (idx.has(c)) return idx.get(c);
  if (/^\d{12}$/.test(c) && idx.has('0' + c)) return idx.get('0' + c); // UPC-A letto come EAN
  if (/^0\d{12}$/.test(c) && idx.has(c.slice(1))) return idx.get(c.slice(1));
  // QR generati da questa app: possono contenere un link con ?c=CODICE
  const mm = c.match(/[?&#]C=([^&]+)/); if (mm && idx.has(decodeURIComponent(mm[1]))) return idx.get(decodeURIComponent(mm[1]));
  return null;
}
function newBarcode(taken = new Set()) {
  const pre = String(S.cfg.prefix || '200').replace(/\D/g, '').slice(0, 5) || '200';
  let max = 0;
  const scan = (bc) => { if (bc && bc.startsWith(pre) && bc.length === 13) max = Math.max(max, Number(bc.slice(pre.length, 12)) || 0); };
  for (const p of S.products.values()) for (const v of p.variants) scan(v.barcode);
  taken.forEach(scan);
  let n = max + 1, code;
  do { code = ean13(pre + String(n).padStart(12 - pre.length, '0')); n++; } while (findCode(code) || taken.has(code));
  return code;
}
function newSku(taken = new Set()) {
  let max = 0;
  const scan = (s) => { const m = /^SKU-(\d+)$/.exec(s || ''); if (m) max = Math.max(max, +m[1]); };
  for (const p of S.products.values()) for (const v of p.variants) scan(v.sku);
  taken.forEach(scan);
  let n = max + 1, s;
  do { s = 'SKU-' + String(n).padStart(5, '0'); n++; } while (findCode(s) || taken.has(s));
  return s;
}
function searchVariants(q, limit = 30) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean); if (!terms.length) return [];
  const out = [];
  for (const p of S.products.values()) {
    const ph = [p.title, p.cat, p.vendor, p.handle].join(' ').toLowerCase();
    for (const v of p.variants) {
      const h = ph + ' ' + [vLabel(v), v.sku, v.barcode, v.loc].join(' ').toLowerCase();
      if (terms.every((t) => h.includes(t))) { out.push({ p, v }); if (out.length >= limit) return out; }
    }
  }
  return out;
}

/* ---------- scritture ---------- */
function setProduct(p, logText) {
  p.upd = Date.now();
  S.products.set(p.id, p);
  S.pend.prod.add(p.id); S.pend.del.delete(p.id);
  touch(logText);
}
function removeProduct(id) {
  const p = S.products.get(id); if (!p) return;
  dropImage(p.img); p.variants.forEach((v) => dropImage(v.img));
  S.products.delete(id);
  S.pend.prod.delete(id); S.pend.del.add(id);
  touch('Eliminato ' + p.title);
}
function addMove(m) { S.moves.set(m.id, m); S.pend.moves.add(m.id); }

function stockOp(pid, vid, type, qty, opts = {}) {
  const p = S.products.get(pid); if (!p) throw new Error('Prodotto non trovato');
  const v = p.variants.find((x) => x.id === vid); if (!v) throw new Error('Variante non trovata');
  qty = Math.trunc(Number(qty));
  const isSet = type === 'adjust' || type === 'count' || type === 'import';
  if (!isSet && !(qty >= 1)) throw new Error('La quantità deve essere almeno 1');
  const change = isSet ? qty - v.qty : SIGN[type] * qty;
  if (!change) return null;
  const after = v.qty + change;
  if (after < 0 && change < 0 && !S.cfg.neg && type !== 'import') throw new Error(`Giacenza insufficiente: “${fullName(p, v)}” ne ha ${v.qty}`);
  const unit = opts.price !== undefined ? opts.price : (type === 'sale' || type === 'return' ? v.price : v.cost);
  const m = { id: uid(), at: Date.now(), type, pid, vid, t: fullName(p, v), ch: change, b: v.qty, a: after, pr: unit || 0, co: v.cost || 0,
    n: opts.note || '', sale: opts.sale || '', pay: opts.pay || '' };
  const np = { ...p, variants: p.variants.map((x) => (x.id === vid ? { ...x, qty: after } : x)) };
  addMove(m);
  setProduct(np, `${TYPES[type]} ${change > 0 ? '+' : ''}${change} · ${fullName(p, v)}`);
  return { p: np, v: np.variants.find((x) => x.id === vid), m };
}
function undoMove(id) {
  const m = S.moves.get(id); if (!m || m.u) throw new Error('Operazione già annullata');
  const p = S.products.get(m.pid); if (!p) throw new Error('Il prodotto non esiste più');
  const v = p.variants.find((x) => x.id === m.vid); if (!v) throw new Error('La variante non esiste più');
  if (v.qty - m.ch < 0 && !S.cfg.neg) throw new Error('Annullando, la giacenza diventerebbe negativa');
  const after = v.qty - m.ch;
  addMove({ ...m, u: 1 });
  addMove({ id: uid(), at: Date.now(), type: 'undo', pid: m.pid, vid: m.vid, t: m.t, ch: -m.ch, b: v.qty, a: after, pr: m.pr, co: m.co, n: 'Annulla ' + (TYPES[m.type] || '').toLowerCase(), ref: m.id });
  const np = { ...p, variants: p.variants.map((x) => (x.id === v.id ? { ...x, qty: after } : x)) };
  setProduct(np, `Annullato: ${TYPES[m.type] || ''} ${m.t}`);
  return { p: np, v: np.variants.find((x) => x.id === v.id) };
}

/* ---------- archivio completo (backup) ---------- */
async function exportArchive() {
  const images = {};
  const t = S.db.transaction('images'); const st = t.objectStore('images');
  const keys = await reqP(st.getAllKeys()); const vals = await reqP(st.getAll());
  const used = new Set(); for (const p of S.products.values()) { if (p.img) used.add(p.img); p.variants.forEach((v) => v.img && used.add(v.img)); }
  for (let i = 0; i < keys.length; i++) if (used.has(keys[i])) images[keys[i]] = await blobToDataURL(vals[i]);
  return { app: 'magazzino', v: 2, at: new Date().toISOString(), cfg: Object.fromEntries(Object.entries(S.cfg).filter(([k]) => !LOCAL_CFG.includes(k))), products: [...S.products.values()], moves: [...S.moves.values()], images };
}
async function importArchive(d, mode = 'replace') {
  if (!d || d.app !== 'magazzino' || !Array.isArray(d.products)) throw new Error('Questo file non è un backup di Magazzino');
  if (S.pend.log.length) await commit();
  const blobs = [];
  for (const [k, u] of Object.entries(d.images || {})) if (/^data:image\//.test(u)) blobs.push([k, await dataURLToBlob(u)]);
  const t = S.db.transaction(['products', 'moves', 'images', 'meta'], 'readwrite');
  if (mode === 'replace') { t.objectStore('products').clear(); t.objectStore('moves').clear(); t.objectStore('images').clear(); }
  for (const [k, b] of blobs) t.objectStore('images').put(b, k);
  for (const p of d.products) t.objectStore('products').put(normProduct(p));
  for (const m of d.moves || []) if (m && m.id) t.objectStore('moves').put(m);
  if (d.cfg && mode === 'replace') t.objectStore('meta').put({ ...S.cfg, ...Object.fromEntries(Object.entries(d.cfg).filter(([k]) => !LOCAL_CFG.includes(k))) }, 'cfg');
  await txDone(t);
  await loadAll();
  window.dispatchEvent(new Event('store:change'));
}
async function wipeAll() {
  const t = S.db.transaction(['products', 'moves', 'images', 'meta'], 'readwrite');
  ['products', 'moves', 'images'].forEach((s) => t.objectStore(s).clear());
  t.objectStore('meta').delete('draft');
  await txDone(t);
  S.pend = { prod: new Set(), del: new Set(), moves: new Set(), imgs: new Set(), imgDel: new Set(), log: [] };
  await loadAll();
  window.dispatchEvent(new Event('store:change'));
}
