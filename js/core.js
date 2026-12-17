'use strict';
/* Strumenti comuni: selettori, formati, avvisi, suoni, fogli, file. */

const APP_VERSION = '1.0.0';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const toNum = (v) => { const n = Number(String(v ?? '').trim().replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const toInt = (v) => Math.trunc(toNum(v));

let CUR = 'EUR';
const money = (n) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: CUR }).format(Number(n) || 0);
const num = (n) => new Intl.NumberFormat('it-IT').format(Number(n) || 0);
const timeOf = (t) => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

const ICON = {
  img: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.6"/><path d="m21 15-5-5L5 21"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5 10 17l9-10"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17.5v.01"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
  chev: '<svg viewBox="0 0 24 24" class="chev"><path d="m9 6 6 6-6 6"/></svg>',
  save: '<svg viewBox="0 0 24 24"><path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/></svg>',
  cam: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  scan: '<svg viewBox="0 0 24 24"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M10 8v8M13.5 8v8M17 8v8"/></svg>',
  box: '<svg viewBox="0 0 24 24"><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 3v13M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>',
  tag: '<svg viewBox="0 0 24 24"><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9Z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>',
};

/* ---------- avvisi ---------- */
function toast(msg, tone = '', action) {
  const box = $('#toasts');
  const d = document.createElement('div');
  d.className = 'toast ' + tone;
  const s = document.createElement('span'); s.innerHTML = msg; d.append(s);
  if (action) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = action.label;
    b.onclick = () => { d.remove(); action.run(); }; d.append(b);
  }
  while (box.children.length >= 2) box.firstChild.remove();
  box.append(d);
  setTimeout(() => d.remove(), action ? 6500 : tone === 'bad' ? 4500 : 2800);
}

/* ---------- suono e vibrazione ---------- */
let actx;
function feedback(kind) {
  const cfg = (window.S && S.cfg) || {};
  if (cfg.sound !== false) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      const tones = kind === 'err' ? [[220, 0.22]] : kind === 'add' ? [[880, 0.07], [1320, 0.09]] : [[1400, 0.08]];
      let t = actx.currentTime;
      for (const [f, d] of tones) {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = kind === 'err' ? 'sawtooth' : 'square'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(g).connect(actx.destination); o.start(t); o.stop(t + d + 0.02); t += d + 0.03;
      }
    } catch { /* audio non disponibile */ }
  }
  if (cfg.vibe !== false) { try { navigator.vibrate?.(kind === 'err' ? [90, 60, 90] : 40); } catch { /* */ } }
}

/* ---------- fogli a scomparsa ---------- */
const sheetStack = [];
function sheet(html, { full = false, onClose } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet' + (full ? ' full' : '');
  wrap.innerHTML = `<div class="panel" role="dialog" aria-modal="true">${full ? '' : '<div class="grab"></div>'}${html}</div>`;
  $('#sheets').append(wrap);
  document.body.style.overflow = 'hidden';
  const api = {
    el: wrap.querySelector('.panel'),
    close() {
      if (!wrap.isConnected) return;
      wrap.remove();
      const i = sheetStack.indexOf(api); if (i >= 0) sheetStack.splice(i, 1);
      if (!sheetStack.length) document.body.style.overflow = '';
      onClose?.();
    },
  };
  sheetStack.push(api);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) api.close(); });
  $$('[data-close]', wrap).forEach((b) => { b.onclick = () => api.close(); });
  // trascina verso il basso per chiudere
  if (!full) {
    const grab = wrap.querySelector('.grab'); let y0 = null;
    grab.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
    grab.addEventListener('touchend', (e) => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 60) api.close(); y0 = null; });
  }
  return api;
}
const closeAllSheets = () => { while (sheetStack.length) sheetStack[sheetStack.length - 1].close(); };
const xBtn = `<button class="iconbtn" data-close type="button" aria-label="Chiudi">${ICON.x}</button>`;

function confirmSheet(msg, okLabel, run, { danger = true, detail = '' } = {}) {
  const sh = sheet(`<div class="stack"><h2>${msg}</h2>${detail ? `<p class="muted">${detail}</p>` : ''}
    <div class="two"><button class="btn" data-close type="button">Annulla</button><button class="btn ${danger ? 'sale' : 'primary'}" id="cOk" type="button">${esc(okLabel)}</button></div></div>`);
  sh.el.querySelector('#cOk').onclick = () => { sh.close(); run(); };
}

/* ---------- file: condividi o scarica ---------- */
async function deliverFile(name, data, mime, { share = true, title } = {}) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const file = new File([blob], name, { type: mime || blob.type });
  if (share && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: title || name }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return true;
}

/* ---------- librerie caricate solo quando servono ---------- */
const VENDOR = { zxing: 'vendor/zxing.min.js', bwip: 'vendor/bwip-js.min.js', pdf: 'vendor/jspdf.umd.min.js' };
const vendorLoaded = {};
function need(k) {
  if (!vendorLoaded[k]) {
    vendorLoaded[k] = new Promise((ok, ko) => {
      const s = document.createElement('script'); s.src = VENDOR[k]; s.onload = ok;
      s.onerror = () => { vendorLoaded[k] = null; ko(new Error('Libreria non caricata: controlla la connessione')); };
      document.head.append(s);
    });
  }
  return vendorLoaded[k];
}

/* ---------- immagini ---------- */
async function loadImage(src) {
  if (src instanceof Blob) {
    try { return await createImageBitmap(src, { imageOrientation: 'from-image' }); } catch { /* ripiego */ }
    src = URL.createObjectURL(src);
  }
  return await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Immagine non leggibile')); i.src = src; });
}
async function resizeImage(file, max = 1200, q = 0.84) {
  const img = await loadImage(file);
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
}
const blobToDataURL = (b) => new Promise((r, j) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.onerror = j; fr.readAsDataURL(b); });
async function dataURLToBlob(u) { return await (await fetch(u)).blob(); }

/* scelta foto: fotocamera o galleria */
function pickPhoto(camera) {
  return new Promise((resolve) => {
    const i = camera ? $('#photoShot') : $('#photoPick');
    i.value = '';
    i.onchange = () => resolve(i.files[0] || null);
    i.click();
  });
}

/* ---------- CSV ---------- */
function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : (first.includes('\t') && !first.includes(',') ? '\t' : ',');
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
    else f += c;
  }
  row.push(f); if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}
const toCsv = (rows, sep = ';') => '\uFEFF' + rows.map((r) => r.map((v) => { const s = String(v ?? ''); return s.includes(sep) || /["\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(sep)).join('\r\n');
